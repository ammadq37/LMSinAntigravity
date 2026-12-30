import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import cors from 'cors'
import express from 'express'
import multer from 'multer'
import { createDatabase, safeJsonParse } from './db.js'
import { processDocumentFile } from './services/documentProcessor.js'
import { generateQuizQuestions, gradeQuizAttempt } from './services/quizGenerator.js'
import {
  buildChaptersFromTranscript,
  parseSubtitleContent,
  probeVideoMetadata,
  streamVideoFile,
} from './services/videoProcessor.js'

function formatVideoRow(row) {
  if (!row) return null
  return {
    id: row.id,
    courseId: row.course_id,
    title: row.title,
    description: row.description,
    originalName: row.original_name,
    mimeType: row.mime_type,
    fileSize: row.file_size,
    durationSeconds: row.duration_seconds,
    width: row.width,
    height: row.height,
    thumbnailUrl: row.thumbnail_url,
    streamUrl: `/api/videos/${row.id}/stream`,
    transcript: safeJsonParse(row.transcript_json, []),
    chapters: safeJsonParse(row.chapters_json, []),
    watchedSeconds: row.watched_seconds,
    completed: Boolean(row.completed),
    processingStatus: row.processing_status,
    createdAt: row.created_at,
  }
}

function formatDocumentRow(row, includeFull = true) {
  if (!row) return null
  const base = {
    id: row.id,
    courseId: row.course_id,
    title: row.title,
    originalName: row.original_name,
    fileType: row.file_type,
    mimeType: row.mime_type,
    fileSize: row.file_size,
    pageCount: row.page_count,
    wordCount: row.word_count,
    readingMinutes: row.reading_minutes,
    outline: safeJsonParse(row.outline_json, []),
    keywords: safeJsonParse(row.keywords_json, []),
    summary: row.summary,
    readProgress: row.read_progress,
    completed: Boolean(row.completed),
    processingStatus: row.processing_status,
    rawUrl: `/api/documents/${row.id}/raw`,
    createdAt: row.created_at,
  }
  if (includeFull) {
    base.extractedText = row.extracted_text
    base.renderedHtml = row.rendered_html
  }
  return base
}

function formatNoteRow(row) {
  if (!row) return null
  return {
    id: row.id,
    courseId: row.course_id,
    videoId: row.video_id,
    documentId: row.document_id,
    title: row.title,
    content: row.content,
    tags: safeJsonParse(row.tags_json, []),
    pinned: Boolean(row.pinned),
    timestampSeconds: row.timestamp_seconds,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function createApp({ dbPath, uploadDir, forceSqlJs = false } = {}) {
  const resolvedUploadDir = uploadDir || path.resolve(process.cwd(), 'uploads')
  const videosDir = path.join(resolvedUploadDir, 'videos')
  const docsDir = path.join(resolvedUploadDir, 'documents')
  const thumbsDir = path.join(resolvedUploadDir, 'thumbnails')
  const capturesDir = path.join(resolvedUploadDir, 'captures')

  for (const dir of [resolvedUploadDir, videosDir, docsDir, thumbsDir, capturesDir]) {
    fs.mkdirSync(dir, { recursive: true })
  }

  const db = await createDatabase(dbPath, { forceSqlJs })
  const app = express()

  app.use(cors())
  app.use(express.json({ limit: '15mb' }))
  app.use('/uploads', express.static(resolvedUploadDir))

  const videoStorage = multer.diskStorage({
    destination: (_req, file, cb) => {
      cb(null, file.fieldname === 'subtitle' ? docsDir : videosDir)
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname) || '.bin'
      cb(null, `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`)
    },
  })

  const docStorage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, docsDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname) || '.txt'
      cb(null, `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`)
    },
  })

  const uploadVideo = multer({
    storage: videoStorage,
    limits: { fileSize: 500 * 1024 * 1024 },
  })

  const uploadDoc = multer({
    storage: docStorage,
    limits: { fileSize: 50 * 1024 * 1024 },
  })

  // Health & Overview
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() })
  })

  app.get('/api/overview', (_req, res) => {
    const counts = {
      courses: db.prepare('SELECT COUNT(*) AS c FROM courses').get().c,
      videos: db.prepare('SELECT COUNT(*) AS c FROM videos').get().c,
      videosCompleted: db.prepare('SELECT COUNT(*) AS c FROM videos WHERE completed = 1').get().c,
      documents: db.prepare('SELECT COUNT(*) AS c FROM documents').get().c,
      documentsCompleted: db.prepare('SELECT COUNT(*) AS c FROM documents WHERE completed = 1').get().c,
      notes: db.prepare('SELECT COUNT(*) AS c FROM notes').get().c,
      quizzes: db.prepare('SELECT COUNT(*) AS c FROM quizzes').get().c,
      attempts: db.prepare('SELECT COUNT(*) AS c FROM quiz_attempts').get().c,
    }
    const avgRow = db.prepare('SELECT AVG(percentage) AS avgScore FROM quiz_attempts').get()
    counts.averageQuizScore = avgRow?.avgScore ? Number(avgRow.avgScore.toFixed(1)) : null

    const recentNotes = db
      .prepare('SELECT * FROM notes ORDER BY updated_at DESC LIMIT 4')
      .all()
      .map(formatNoteRow)

    const recentAttempts = db
      .prepare(`
        SELECT qa.*, q.title AS quiz_title, q.course_id
        FROM quiz_attempts qa
        JOIN quizzes q ON q.id = qa.quiz_id
        ORDER BY qa.completed_at DESC
        LIMIT 5
      `)
      .all()

    res.json({ counts, recentNotes, recentAttempts })
  })

  // Unified Global Search
  app.get('/api/search', (req, res) => {
    const q = String(req.query.q || '').trim()
    if (!q) {
      return res.json({ courses: [], videos: [], documents: [], notes: [], quizzes: [] })
    }
    const like = `%${q}%`

    const courses = db
      .prepare('SELECT id, title, description, category FROM courses WHERE title LIKE ? OR description LIKE ? LIMIT 6')
      .all(like, like)

    const videos = db
      .prepare(
        'SELECT id, course_id AS courseId, title, description, duration_seconds AS durationSeconds FROM videos WHERE title LIKE ? OR description LIKE ? OR transcript_json LIKE ? LIMIT 6'
      )
      .all(like, like, like)

    const documents = db
      .prepare(
        'SELECT id, course_id AS courseId, title, file_type AS fileType, summary FROM documents WHERE title LIKE ? OR extracted_text LIKE ? OR keywords_json LIKE ? LIMIT 6'
      )
      .all(like, like, like)

    const notes = db
      .prepare(
        'SELECT id, course_id AS courseId, title, content, updated_at AS updatedAt FROM notes WHERE title LIKE ? OR content LIKE ? OR tags_json LIKE ? LIMIT 6'
      )
      .all(like, like, like)

    const quizzes = db
      .prepare('SELECT id, course_id AS courseId, title, description FROM quizzes WHERE title LIKE ? OR description LIKE ? LIMIT 6')
      .all(like, like)

    res.json({ courses, videos, documents, notes, quizzes })
  })

  // ---------------- COURSES ----------------
  app.get('/api/courses', (_req, res) => {
    const rows = db.prepare('SELECT * FROM courses ORDER BY created_at DESC').all()
    const courses = rows.map((c) => {
      const videoStats = db
        .prepare('SELECT COUNT(*) AS total, SUM(completed) AS done FROM videos WHERE course_id = ?')
        .get(c.id)
      const docStats = db
        .prepare('SELECT COUNT(*) AS total, SUM(completed) AS done FROM documents WHERE course_id = ?')
        .get(c.id)
      const noteCount = db.prepare('SELECT COUNT(*) AS total FROM notes WHERE course_id = ?').get(c.id).total
      const quizCount = db.prepare('SELECT COUNT(*) AS total FROM quizzes WHERE course_id = ?').get(c.id).total
      const bestQuiz = db
        .prepare(`
          SELECT MAX(qa.percentage) AS best
          FROM quiz_attempts qa
          JOIN quizzes q ON q.id = qa.quiz_id
          WHERE q.course_id = ?
        `)
        .get(c.id)

      const totalItems = (videoStats.total || 0) + (docStats.total || 0)
      const doneItems = (videoStats.done || 0) + (docStats.done || 0)

      return {
        id: c.id,
        title: c.title,
        description: c.description,
        category: c.category,
        coverUrl: c.cover_url,
        colorAccent: c.color_accent,
        createdAt: c.created_at,
        updatedAt: c.updated_at,
        stats: {
          videos: videoStats.total || 0,
          videosCompleted: videoStats.done || 0,
          documents: docStats.total || 0,
          documentsCompleted: docStats.done || 0,
          notes: noteCount,
          quizzes: quizCount,
          bestQuizScore: bestQuiz?.best ?? null,
          progressPercent: totalItems > 0 ? Math.round((doneItems / totalItems) * 100) : 0,
        },
      }
    })
    res.json(courses)
  })

  app.post('/api/courses', (req, res) => {
    const title = String(req.body.title || '').trim()
    if (!title) return res.status(400).json({ error: 'Course title is required' })

    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    const description = String(req.body.description || '').trim()
    const category = String(req.body.category || 'General').trim()
    const colorAccent = String(req.body.colorAccent || '#1E5645').trim()
    const coverUrl = String(req.body.coverUrl || '').trim()

    db.prepare(`
      INSERT INTO courses (id, title, description, category, cover_url, color_accent, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, title, description, category, coverUrl, colorAccent, now, now)

    res.status(201).json({
      id,
      title,
      description,
      category,
      coverUrl,
      colorAccent,
      createdAt: now,
      updatedAt: now,
      stats: {
        videos: 0,
        videosCompleted: 0,
        documents: 0,
        documentsCompleted: 0,
        notes: 0,
        quizzes: 0,
        bestQuizScore: null,
        progressPercent: 0,
      },
    })
  })

  app.patch('/api/courses/:id', (req, res) => {
    const existing = db.prepare('SELECT * FROM courses WHERE id = ?').get(req.params.id)
    if (!existing) return res.status(404).json({ error: 'Course not found' })

    const title = req.body.title !== undefined ? String(req.body.title).trim() : existing.title
    const description = req.body.description !== undefined ? String(req.body.description).trim() : existing.description
    const category = req.body.category !== undefined ? String(req.body.category).trim() : existing.category
    const now = new Date().toISOString()

    db.prepare('UPDATE courses SET title = ?, description = ?, category = ?, updated_at = ? WHERE id = ?').run(
      title || existing.title,
      description,
      category,
      now,
      existing.id
    )

    res.json({ id: existing.id, title: title || existing.title, description, category, updatedAt: now })
  })

  app.delete('/api/courses/:id', (req, res) => {
    const existing = db.prepare('SELECT id FROM courses WHERE id = ?').get(req.params.id)
    if (!existing) return res.status(404).json({ error: 'Course not found' })

    db.prepare('DELETE FROM courses WHERE id = ?').run(req.params.id)
    res.json({ deleted: true, id: req.params.id })
  })

  // ---------------- VIDEOS ----------------
  app.get('/api/videos', (req, res) => {
    const courseId = req.query.courseId
    const rows = courseId
      ? db.prepare('SELECT * FROM videos WHERE course_id = ? ORDER BY created_at DESC').all(courseId)
      : db.prepare('SELECT * FROM videos ORDER BY created_at DESC').all()
    res.json(rows.map(formatVideoRow))
  })

  app.post(
    '/api/videos/upload',
    uploadVideo.fields([
      { name: 'video', maxCount: 1 },
      { name: 'subtitle', maxCount: 1 },
    ]),
    async (req, res) => {
      try {
        const videoFile = req.files?.video?.[0]
        if (!videoFile) {
          return res.status(400).json({ error: 'Please attach a video file' })
        }

        const courseId = String(req.body.courseId || '').trim()
        const course = db.prepare('SELECT id FROM courses WHERE id = ?').get(courseId)
        if (!course) {
          fs.unlinkSync(videoFile.path)
          return res.status(400).json({ error: 'Valid courseId is required' })
        }

        const id = crypto.randomUUID()
        const now = new Date().toISOString()
        const title =
          String(req.body.title || '').trim() ||
          path.basename(videoFile.originalname, path.extname(videoFile.originalname)).replace(/[-_]+/g, ' ')
        const description = String(req.body.description || '').trim()

        const probed = await probeVideoMetadata(videoFile.path)
        let transcript = []
        let chapters = []

        const subtitleFile = req.files?.subtitle?.[0]
        if (subtitleFile) {
          const subText = fs.readFileSync(subtitleFile.path, 'utf8')
          transcript = parseSubtitleContent(subText)
          chapters = buildChaptersFromTranscript(transcript)
          fs.unlinkSync(subtitleFile.path)
        }

        db.prepare(`
          INSERT INTO videos (
            id, course_id, title, description, file_path, original_name, mime_type, file_size,
            duration_seconds, width, height, thumbnail_url, transcript_json, chapters_json,
            watched_seconds, completed, processing_status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          id,
          courseId,
          title,
          description,
          videoFile.path,
          videoFile.originalname,
          videoFile.mimetype || 'video/mp4',
          videoFile.size,
          probed.durationSeconds,
          probed.width,
          probed.height,
          '',
          JSON.stringify(transcript),
          JSON.stringify(chapters),
          0,
          0,
          'ready',
          now
        )

        const created = db.prepare('SELECT * FROM videos WHERE id = ?').get(id)
        res.status(201).json(formatVideoRow(created))
      } catch (err) {
        res.status(500).json({ error: `Video processing failed: ${err.message}` })
      }
    }
  )

  app.get('/api/videos/:id', (req, res) => {
    const row = db.prepare('SELECT * FROM videos WHERE id = ?').get(req.params.id)
    if (!row) return res.status(404).json({ error: 'Video not found' })
    res.json(formatVideoRow(row))
  })

  app.get('/api/videos/:id/stream', (req, res) => {
    const row = db.prepare('SELECT file_path, mime_type FROM videos WHERE id = ?').get(req.params.id)
    if (!row) return res.status(404).json({ error: 'Video not found' })
    return streamVideoFile(req, res, row.file_path, row.mime_type || 'video/mp4')
  })

  app.post('/api/videos/:id/subtitles', uploadDoc.single('subtitle'), (req, res) => {
    const row = db.prepare('SELECT * FROM videos WHERE id = ?').get(req.params.id)
    if (!row) return res.status(404).json({ error: 'Video not found' })

    let content = ''
    if (req.file) {
      content = fs.readFileSync(req.file.path, 'utf8')
      fs.unlinkSync(req.file.path)
    } else if (req.body.content) {
      content = String(req.body.content)
    }

    const cues = parseSubtitleContent(content)
    if (cues.length === 0) {
      return res.status(400).json({ error: 'No valid WebVTT or SRT cues were found in the uploaded transcript' })
    }

    const existingChapters = safeJsonParse(row.chapters_json, [])
    const chapters = existingChapters.length > 0 ? existingChapters : buildChaptersFromTranscript(cues)

    db.prepare('UPDATE videos SET transcript_json = ?, chapters_json = ? WHERE id = ?').run(
      JSON.stringify(cues),
      JSON.stringify(chapters),
      row.id
    )

    const updated = db.prepare('SELECT * FROM videos WHERE id = ?').get(row.id)
    res.json(formatVideoRow(updated))
  })

  app.post('/api/videos/:id/thumbnail', (req, res) => {
    const row = db.prepare('SELECT * FROM videos WHERE id = ?').get(req.params.id)
    if (!row) return res.status(404).json({ error: 'Video not found' })

    let thumbnailUrl = row.thumbnail_url
    const { dataUrl, durationSeconds, width, height } = req.body || {}

    if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
      const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/)
      if (match) {
        const ext = match[1] === 'jpeg' ? 'jpg' : match[1]
        const filename = `thumb-${row.id}.${ext}`
        fs.writeFileSync(path.join(thumbsDir, filename), Buffer.from(match[2], 'base64'))
        thumbnailUrl = `/uploads/thumbnails/${filename}`
      }
    }

    db.prepare(`
      UPDATE videos
      SET thumbnail_url = ?, duration_seconds = ?, width = ?, height = ?
      WHERE id = ?
    `).run(
      thumbnailUrl,
      typeof durationSeconds === 'number' && durationSeconds > 0 ? durationSeconds : row.duration_seconds,
      typeof width === 'number' && width > 0 ? width : row.width,
      typeof height === 'number' && height > 0 ? height : row.height,
      row.id
    )

    const updated = db.prepare('SELECT * FROM videos WHERE id = ?').get(row.id)
    res.json(formatVideoRow(updated))
  })

  app.post('/api/videos/:id/capture', (req, res) => {
    const row = db.prepare('SELECT id FROM videos WHERE id = ?').get(req.params.id)
    if (!row) return res.status(404).json({ error: 'Video not found' })

    const { dataUrl } = req.body || {}
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      return res.status(400).json({ error: 'Valid base64 image dataUrl is required' })
    }
    const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/)
    if (!match) return res.status(400).json({ error: 'Unsupported image format' })

    const ext = match[1] === 'jpeg' ? 'jpg' : match[1]
    const filename = `frame-${Date.now()}-${crypto.randomUUID().slice(0, 6)}.${ext}`
    fs.writeFileSync(path.join(capturesDir, filename), Buffer.from(match[2], 'base64'))

    res.status(201).json({ url: `/uploads/captures/${filename}` })
  })

  app.patch('/api/videos/:id', (req, res) => {
    const row = db.prepare('SELECT * FROM videos WHERE id = ?').get(req.params.id)
    if (!row) return res.status(404).json({ error: 'Video not found' })

    const title = req.body.title !== undefined ? String(req.body.title).trim() : row.title
    const description = req.body.description !== undefined ? String(req.body.description).trim() : row.description
    const watchedSeconds =
      typeof req.body.watchedSeconds === 'number' ? req.body.watchedSeconds : row.watched_seconds
    const duration = row.duration_seconds || req.body.durationSeconds || 0
    const autoCompleted = duration > 0 && watchedSeconds / duration >= 0.9 ? 1 : row.completed
    const completed = req.body.completed !== undefined ? (req.body.completed ? 1 : 0) : autoCompleted
    const chaptersJson = Array.isArray(req.body.chapters) ? JSON.stringify(req.body.chapters) : row.chapters_json

    db.prepare(`
      UPDATE videos
      SET title = ?, description = ?, watched_seconds = ?, completed = ?, chapters_json = ?
      WHERE id = ?
    `).run(title || row.title, description, watchedSeconds, completed, chaptersJson, row.id)

    const updated = db.prepare('SELECT * FROM videos WHERE id = ?').get(row.id)
    res.json(formatVideoRow(updated))
  })

  app.delete('/api/videos/:id', (req, res) => {
    const row = db.prepare('SELECT * FROM videos WHERE id = ?').get(req.params.id)
    if (!row) return res.status(404).json({ error: 'Video not found' })

    if (row.file_path && row.file_path.startsWith(resolvedUploadDir) && fs.existsSync(row.file_path)) {
      fs.unlinkSync(row.file_path)
    }
    db.prepare('DELETE FROM videos WHERE id = ?').run(row.id)
    res.json({ deleted: true, id: row.id })
  })

  // ---------------- DOCUMENTS ----------------
  app.get('/api/documents', (req, res) => {
    const courseId = req.query.courseId
    const rows = courseId
      ? db.prepare('SELECT * FROM documents WHERE course_id = ? ORDER BY created_at DESC').all(courseId)
      : db.prepare('SELECT * FROM documents ORDER BY created_at DESC').all()
    res.json(rows.map((r) => formatDocumentRow(r, false)))
  })

  app.post('/api/documents/upload', uploadDoc.single('document'), async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: 'Please attach a document file (.pdf, .docx, .md, or .txt)' })
    }

    const courseId = String(req.body.courseId || '').trim()
    const course = db.prepare('SELECT id FROM courses WHERE id = ?').get(courseId)
    if (!course) {
      fs.unlinkSync(req.file.path)
      return res.status(400).json({ error: 'Valid courseId is required' })
    }

    try {
      const processed = await processDocumentFile(req.file.path, req.file.originalname)
      const id = crypto.randomUUID()
      const now = new Date().toISOString()
      const title =
        String(req.body.title || '').trim() ||
        path.basename(req.file.originalname, path.extname(req.file.originalname)).replace(/[-_]+/g, ' ')

      db.prepare(`
        INSERT INTO documents (
          id, course_id, title, file_path, original_name, file_type, mime_type, file_size,
          page_count, word_count, reading_minutes, extracted_text, rendered_html,
          outline_json, keywords_json, summary, read_progress, completed, processing_status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        courseId,
        title,
        req.file.path,
        req.file.originalname,
        processed.fileType,
        req.file.mimetype || 'application/octet-stream',
        req.file.size,
        processed.pageCount,
        processed.wordCount,
        processed.readingMinutes,
        processed.extractedText,
        processed.renderedHtml,
        JSON.stringify(processed.outline),
        JSON.stringify(processed.keywords),
        processed.summary,
        0,
        0,
        'ready',
        now
      )

      const created = db.prepare('SELECT * FROM documents WHERE id = ?').get(id)
      res.status(201).json(formatDocumentRow(created, true))
    } catch (err) {
      if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path)
      res.status(500).json({ error: `Document processing failed: ${err.message}` })
    }
  })

  app.get('/api/documents/:id', (req, res) => {
    const row = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id)
    if (!row) return res.status(404).json({ error: 'Document not found' })
    res.json(formatDocumentRow(row, true))
  })

  app.get('/api/documents/:id/raw', (req, res) => {
    const row = db.prepare('SELECT file_path, original_name, mime_type FROM documents WHERE id = ?').get(req.params.id)
    if (!row || !fs.existsSync(row.file_path)) {
      return res.status(404).json({ error: 'Document file not found' })
    }
    res.setHeader('Content-Type', row.mime_type || 'application/octet-stream')
    res.setHeader('Content-Disposition', `inline; filename="${row.original_name}"`)
    return fs.createReadStream(row.file_path).pipe(res)
  })

  app.patch('/api/documents/:id', (req, res) => {
    const row = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id)
    if (!row) return res.status(404).json({ error: 'Document not found' })

    const title = req.body.title !== undefined ? String(req.body.title).trim() : row.title
    const readProgress = typeof req.body.readProgress === 'number' ? req.body.readProgress : row.read_progress
    const completed =
      req.body.completed !== undefined ? (req.body.completed ? 1 : 0) : readProgress >= 0.9 ? 1 : row.completed

    db.prepare('UPDATE documents SET title = ?, read_progress = ?, completed = ? WHERE id = ?').run(
      title || row.title,
      readProgress,
      completed,
      row.id
    )

    const updated = db.prepare('SELECT * FROM documents WHERE id = ?').get(row.id)
    res.json(formatDocumentRow(updated, true))
  })

  app.delete('/api/documents/:id', (req, res) => {
    const row = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id)
    if (!row) return res.status(404).json({ error: 'Document not found' })

    if (row.file_path && row.file_path.startsWith(resolvedUploadDir) && fs.existsSync(row.file_path)) {
      fs.unlinkSync(row.file_path)
    }
    db.prepare('DELETE FROM documents WHERE id = ?').run(row.id)
    res.json({ deleted: true, id: row.id })
  })

  // ---------------- NOTES ----------------
  app.get('/api/notes', (req, res) => {
    const { courseId, videoId, documentId, q } = req.query
    const clauses = []
    const params = []

    if (courseId) {
      clauses.push('course_id = ?')
      params.push(courseId)
    }
    if (videoId) {
      clauses.push('video_id = ?')
      params.push(videoId)
    }
    if (documentId) {
      clauses.push('document_id = ?')
      params.push(documentId)
    }
    if (q) {
      clauses.push('(title LIKE ? OR content LIKE ? OR tags_json LIKE ?)')
      const like = `%${q}%`
      params.push(like, like, like)
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
    const rows = db
      .prepare(`SELECT * FROM notes ${where} ORDER BY pinned DESC, updated_at DESC`)
      .all(...params)
    res.json(rows.map(formatNoteRow))
  })

  app.post('/api/notes', (req, res) => {
    const courseId = String(req.body.courseId || '').trim()
    const course = db.prepare('SELECT id FROM courses WHERE id = ?').get(courseId)
    if (!course) return res.status(400).json({ error: 'Valid courseId is required' })

    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    const title = String(req.body.title || 'Untitled Study Note').trim()
    const content = String(req.body.content || '')
    const tags = Array.isArray(req.body.tags) ? req.body.tags : []
    const pinned = req.body.pinned ? 1 : 0
    const videoId = req.body.videoId || null
    const documentId = req.body.documentId || null
    const timestampSeconds = typeof req.body.timestampSeconds === 'number' ? req.body.timestampSeconds : null

    db.prepare(`
      INSERT INTO notes (id, course_id, video_id, document_id, title, content, tags_json, pinned, timestamp_seconds, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, courseId, videoId, documentId, title, content, JSON.stringify(tags), pinned, timestampSeconds, now, now)

    const created = db.prepare('SELECT * FROM notes WHERE id = ?').get(id)
    res.status(201).json(formatNoteRow(created))
  })

  app.patch('/api/notes/:id', (req, res) => {
    const row = db.prepare('SELECT * FROM notes WHERE id = ?').get(req.params.id)
    if (!row) return res.status(404).json({ error: 'Note not found' })

    const title = req.body.title !== undefined ? String(req.body.title).trim() : row.title
    const content = req.body.content !== undefined ? String(req.body.content) : row.content
    const tagsJson = Array.isArray(req.body.tags) ? JSON.stringify(req.body.tags) : row.tags_json
    const pinned = req.body.pinned !== undefined ? (req.body.pinned ? 1 : 0) : row.pinned
    const videoId = req.body.videoId !== undefined ? req.body.videoId : row.video_id
    const documentId = req.body.documentId !== undefined ? req.body.documentId : row.document_id
    const timestampSeconds =
      req.body.timestampSeconds !== undefined ? req.body.timestampSeconds : row.timestamp_seconds
    const now = new Date().toISOString()

    db.prepare(`
      UPDATE notes
      SET title = ?, content = ?, tags_json = ?, pinned = ?, video_id = ?, document_id = ?, timestamp_seconds = ?, updated_at = ?
      WHERE id = ?
    `).run(title || row.title, content, tagsJson, pinned, videoId, documentId, timestampSeconds, now, row.id)

    const updated = db.prepare('SELECT * FROM notes WHERE id = ?').get(row.id)
    res.json(formatNoteRow(updated))
  })

  app.get('/api/notes/:id/export', (req, res) => {
    const row = db.prepare('SELECT * FROM notes WHERE id = ?').get(req.params.id)
    if (!row) return res.status(404).json({ error: 'Note not found' })

    const tags = safeJsonParse(row.tags_json, [])
    const slug = row.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50) || 'note'
    const md = `# ${row.title}\n\n${tags.length ? `Tags: ${tags.map((t) => `#${t}`).join(' ')}\n\n` : ''}${row.content}\n`

    res.setHeader('Content-Type', 'text/markdown; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="${slug}.md"`)
    res.send(md)
  })

  app.delete('/api/notes/:id', (req, res) => {
    const row = db.prepare('SELECT id FROM notes WHERE id = ?').get(req.params.id)
    if (!row) return res.status(404).json({ error: 'Note not found' })
    db.prepare('DELETE FROM notes WHERE id = ?').run(row.id)
    res.json({ deleted: true, id: row.id })
  })

  // ---------------- QUIZZES ----------------
  app.get('/api/quizzes', (req, res) => {
    const courseId = req.query.courseId
    const rows = courseId
      ? db.prepare('SELECT * FROM quizzes WHERE course_id = ? ORDER BY updated_at DESC').all(courseId)
      : db.prepare('SELECT * FROM quizzes ORDER BY updated_at DESC').all()

    const quizzes = rows.map((q) => {
      const qCount = db.prepare('SELECT COUNT(*) AS c FROM quiz_questions WHERE quiz_id = ?').get(q.id).c
      const attemptStats = db
        .prepare('SELECT COUNT(*) AS c, MAX(percentage) AS best, MAX(completed_at) AS lastAt FROM quiz_attempts WHERE quiz_id = ?')
        .get(q.id)
      return {
        id: q.id,
        courseId: q.course_id,
        sourceType: q.source_type,
        sourceId: q.source_id,
        title: q.title,
        description: q.description,
        timeLimitMinutes: q.time_limit_minutes,
        passingScore: q.passing_score,
        questionCount: qCount,
        attemptCount: attemptStats.c || 0,
        bestScore: attemptStats.best ?? null,
        lastAttemptAt: attemptStats.lastAt ?? null,
        createdAt: q.created_at,
        updatedAt: q.updated_at,
      }
    })
    res.json(quizzes)
  })

  app.post('/api/quizzes', (req, res) => {
    const courseId = String(req.body.courseId || '').trim()
    const course = db.prepare('SELECT id FROM courses WHERE id = ?').get(courseId)
    if (!course) return res.status(400).json({ error: 'Valid courseId is required' })

    const title = String(req.body.title || '').trim()
    if (!title) return res.status(400).json({ error: 'Quiz title is required' })

    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    const description = String(req.body.description || '').trim()
    const timeLimitMinutes = Number(req.body.timeLimitMinutes || 0)
    const passingScore = Number(req.body.passingScore || 70)

    db.prepare(`
      INSERT INTO quizzes (id, course_id, source_type, source_id, title, description, time_limit_minutes, passing_score, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, courseId, 'manual', null, title, description, timeLimitMinutes, passingScore, now, now)

    const questions = Array.isArray(req.body.questions) ? req.body.questions : []
    const insertQ = db.prepare(`
      INSERT INTO quiz_questions (id, quiz_id, question_type, prompt, options_json, correct_answer, explanation, difficulty, order_index)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)

    questions.forEach((q, idx) => {
      if (!q.prompt || !q.correctAnswer) return
      insertQ.run(
        crypto.randomUUID(),
        id,
        q.questionType || 'mcq',
        String(q.prompt).trim(),
        JSON.stringify(Array.isArray(q.options) ? q.options : []),
        String(q.correctAnswer).trim(),
        String(q.explanation || '').trim(),
        q.difficulty || 'medium',
        idx
      )
    })

    res.status(201).json(getFullQuiz(db, id))
  })

  app.post('/api/quizzes/generate', (req, res) => {
    const { courseId, sourceType = 'document', sourceId, title, count = 6, types } = req.body || {}
    const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId)
    if (!course) return res.status(400).json({ error: 'Valid courseId is required' })

    let sourceText = ''
    let sourceTitle = course.title
    let keywords = []

    if (sourceType === 'document' && sourceId) {
      const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(sourceId)
      if (!doc) return res.status(404).json({ error: 'Source document not found' })
      sourceText = doc.extracted_text
      sourceTitle = doc.title
      keywords = safeJsonParse(doc.keywords_json, [])
    } else if (sourceType === 'video' && sourceId) {
      const vid = db.prepare('SELECT * FROM videos WHERE id = ?').get(sourceId)
      if (!vid) return res.status(404).json({ error: 'Source video not found' })
      const transcript = safeJsonParse(vid.transcript_json, [])
      sourceText = `${vid.description}\n${transcript.map((c) => c.text).join(' ')}`.trim()
      sourceTitle = vid.title
    } else if (sourceType === 'note' && sourceId) {
      const note = db.prepare('SELECT * FROM notes WHERE id = ?').get(sourceId)
      if (!note) return res.status(404).json({ error: 'Source note not found' })
      sourceText = note.content
      sourceTitle = note.title
    } else {
      const docs = db.prepare('SELECT extracted_text, keywords_json FROM documents WHERE course_id = ?').all(courseId)
      const notes = db.prepare('SELECT content FROM notes WHERE course_id = ?').all(courseId)
      const vids = db.prepare('SELECT transcript_json FROM videos WHERE course_id = ?').all(courseId)
      sourceText = [
        ...docs.map((d) => d.extracted_text),
        ...notes.map((n) => n.content),
        ...vids.map((v) => safeJsonParse(v.transcript_json, []).map((c) => c.text).join(' ')),
      ]
        .filter(Boolean)
        .join('\n\n')
      keywords = docs.flatMap((d) => safeJsonParse(d.keywords_json, []))
    }

    if (!sourceText || sourceText.trim().length < 40) {
      return res
        .status(400)
        .json({ error: 'Not enough text in the selected source to generate quiz questions. Upload a document, transcript, or write a detailed note first.' })
    }

    const generated = generateQuizQuestions({
      text: sourceText,
      title: sourceTitle,
      keywords,
      count: Math.min(15, Math.max(2, Number(count) || 6)),
      types: Array.isArray(types) && types.length > 0 ? types : ['mcq', 'true_false', 'short_answer'],
    })

    if (generated.length === 0) {
      return res.status(400).json({ error: 'Could not extract enough distinct concepts to generate questions.' })
    }

    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    const quizTitle = String(title || '').trim() || `Quiz: ${sourceTitle}`

    db.prepare(`
      INSERT INTO quizzes (id, course_id, source_type, source_id, title, description, time_limit_minutes, passing_score, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      courseId,
      sourceType,
      sourceId || null,
      quizTitle,
      `Auto-generated from ${sourceTitle} (${generated.length} questions).`,
      Math.max(5, generated.length * 2),
      70,
      now,
      now
    )

    const insertQ = db.prepare(`
      INSERT INTO quiz_questions (id, quiz_id, question_type, prompt, options_json, correct_answer, explanation, difficulty, order_index)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)

    generated.forEach((q, idx) => {
      insertQ.run(
        crypto.randomUUID(),
        id,
        q.questionType,
        q.prompt,
        JSON.stringify(q.options),
        q.correctAnswer,
        q.explanation,
        q.difficulty,
        idx
      )
    })

    res.status(201).json(getFullQuiz(db, id))
  })

  app.get('/api/quizzes/:id', (req, res) => {
    const full = getFullQuiz(db, req.params.id)
    if (!full) return res.status(404).json({ error: 'Quiz not found' })
    res.json(full)
  })

  app.patch('/api/quizzes/:id', (req, res) => {
    const existing = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(req.params.id)
    if (!existing) return res.status(404).json({ error: 'Quiz not found' })

    const now = new Date().toISOString()
    const title = req.body.title !== undefined ? String(req.body.title).trim() : existing.title
    const description = req.body.description !== undefined ? String(req.body.description).trim() : existing.description
    const timeLimitMinutes =
      req.body.timeLimitMinutes !== undefined ? Number(req.body.timeLimitMinutes) : existing.time_limit_minutes
    const passingScore = req.body.passingScore !== undefined ? Number(req.body.passingScore) : existing.passing_score

    db.prepare(`
      UPDATE quizzes SET title = ?, description = ?, time_limit_minutes = ?, passing_score = ?, updated_at = ? WHERE id = ?
    `).run(title || existing.title, description, timeLimitMinutes, passingScore, now, existing.id)

    if (Array.isArray(req.body.questions)) {
      db.prepare('DELETE FROM quiz_questions WHERE quiz_id = ?').run(existing.id)
      const insertQ = db.prepare(`
        INSERT INTO quiz_questions (id, quiz_id, question_type, prompt, options_json, correct_answer, explanation, difficulty, order_index)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      req.body.questions.forEach((q, idx) => {
        if (!q.prompt || !q.correctAnswer) return
        insertQ.run(
          q.id || crypto.randomUUID(),
          existing.id,
          q.questionType || 'mcq',
          String(q.prompt).trim(),
          JSON.stringify(Array.isArray(q.options) ? q.options : []),
          String(q.correctAnswer).trim(),
          String(q.explanation || '').trim(),
          q.difficulty || 'medium',
          idx
        )
      })
    }

    res.json(getFullQuiz(db, existing.id))
  })

  app.post('/api/quizzes/:id/attempts', (req, res) => {
    const quiz = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(req.params.id)
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' })

    const questions = db
      .prepare('SELECT * FROM quiz_questions WHERE quiz_id = ? ORDER BY order_index ASC')
      .all(quiz.id)

    const graded = gradeQuizAttempt(questions, req.body.answers || {})
    const passed = graded.percentage >= quiz.passing_score ? 1 : 0
    const durationSeconds = Number(req.body.durationSeconds || 0)
    const id = crypto.randomUUID()
    const completedAt = new Date().toISOString()

    db.prepare(`
      INSERT INTO quiz_attempts (id, quiz_id, score, max_score, percentage, passed, answers_json, duration_seconds, completed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      quiz.id,
      graded.score,
      graded.maxScore,
      graded.percentage,
      passed,
      JSON.stringify(graded.results),
      durationSeconds,
      completedAt
    )

    res.status(201).json({
      id,
      quizId: quiz.id,
      score: graded.score,
      maxScore: graded.maxScore,
      percentage: graded.percentage,
      passed: Boolean(passed),
      passingScore: quiz.passing_score,
      durationSeconds,
      completedAt,
      results: graded.results,
    })
  })

  app.delete('/api/quizzes/:id', (req, res) => {
    const existing = db.prepare('SELECT id FROM quizzes WHERE id = ?').get(req.params.id)
    if (!existing) return res.status(404).json({ error: 'Quiz not found' })
    db.prepare('DELETE FROM quizzes WHERE id = ?').run(existing.id)
    res.json({ deleted: true, id: existing.id })
  })

  // Serve production Vite build when present, otherwise show helpful dev instructions
  const distDir = path.resolve(process.cwd(), 'dist')
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir))
    app.get(/^(?!\/api|\/uploads).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'))
    })
  } else {
    app.get('/', (_req, res) => {
      res.status(200).type('html').send(`<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><title>Athenaeum LMS API</title></head>
  <body style="font-family: system-ui, sans-serif; max-width: 560px; margin: 64px auto; padding: 0 20px; line-height: 1.6; color: #1a1917; background: #faf8f4;">
    <h1>Athenaeum LMS API is running</h1>
    <p>The frontend bundle (<code>dist/</code>) has not been built yet.</p>
    <ul>
      <li>For development, run <code>npm run dev</code> and open <a href="http://localhost:5173">http://localhost:5173</a>.</li>
      <li>For single-port production mode, run <code>npm run build</code> and then <code>npm start</code>.</li>
    </ul>
  </body>
</html>`)
    })
  }

  return { app, db, uploadDir: resolvedUploadDir }
}

function getFullQuiz(db, quizId) {
  const quiz = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(quizId)
  if (!quiz) return null
  const questions = db
    .prepare('SELECT * FROM quiz_questions WHERE quiz_id = ? ORDER BY order_index ASC')
    .all(quizId)
    .map((q) => ({
      id: q.id,
      quizId: q.quiz_id,
      questionType: q.question_type,
      prompt: q.prompt,
      options: safeJsonParse(q.options_json, []),
      correctAnswer: q.correct_answer,
      explanation: q.explanation,
      difficulty: q.difficulty,
      orderIndex: q.order_index,
    }))

  const attempts = db
    .prepare('SELECT * FROM quiz_attempts WHERE quiz_id = ? ORDER BY completed_at DESC LIMIT 10')
    .all(quizId)
    .map((a) => ({
      id: a.id,
      quizId: a.quiz_id,
      score: a.score,
      maxScore: a.max_score,
      percentage: a.percentage,
      passed: Boolean(a.passed),
      results: safeJsonParse(a.answers_json, []),
      durationSeconds: a.duration_seconds,
      completedAt: a.completed_at,
    }))

  return {
    id: quiz.id,
    courseId: quiz.course_id,
    sourceType: quiz.source_type,
    sourceId: quiz.source_id,
    title: quiz.title,
    description: quiz.description,
    timeLimitMinutes: quiz.time_limit_minutes,
    passingScore: quiz.passing_score,
    createdAt: quiz.created_at,
    updatedAt: quiz.updated_at,
    questions,
    attempts,
  }
}
