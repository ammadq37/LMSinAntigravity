import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { createApp } from '../app.js'
import { parseSubtitleContent, probeVideoMetadata } from '../services/videoProcessor.js'

describe('Athenaeum LMS API & Processing Pipeline', () => {
  let server
  let baseUrl
  let tmpDir
  let courseId
  let videoId
  let docId
  let noteId
  let quizId

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lms-test-'))
    const { app } = await createApp({
      dbPath: path.join(tmpDir, 'test.db'),
      uploadDir: path.join(tmpDir, 'uploads'),
    })
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address()
        baseUrl = `http://127.0.0.1:${addr.port}`
        resolve()
      })
    })
  })

  after(async () => {
    await new Promise((resolve) => server.close(resolve))
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('parses WebVTT and SRT subtitles cleanly', () => {
    const vtt = `WEBVTT\n\n00:00:01.000 --> 00:00:05.500\nWelcome to neural networks.\n\n00:00:06.000 --> 00:00:11.000\nBackpropagation computes gradients via the chain rule.\n`
    const cues = parseSubtitleContent(vtt)
    assert.equal(cues.length, 2)
    assert.equal(cues[0].start, 1)
    assert.equal(cues[1].text, 'Backpropagation computes gradients via the chain rule.')
  })

  it('creates a course and retrieves overview stats', async () => {
    const res = await fetch(`${baseUrl}/api/courses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Neural Networks Lab',
        category: 'AI',
        description: 'Hands-on optimization and deep learning.',
      }),
    })
    assert.equal(res.status, 201)
    const course = await res.json()
    courseId = course.id
    assert.equal(course.title, 'Neural Networks Lab')

    const ov = await (await fetch(`${baseUrl}/api/overview`)).json()
    assert.equal(ov.counts.courses, 1)
  })

  it('uploads and processes a real MP4 video with subtitles and supports HTTP 206 streaming', async () => {
    const sampleMp4 = path.resolve(process.cwd(), 'public', 'samples', 'gradient-descent-lecture.mp4')
    assert.ok(fs.existsSync(sampleMp4), 'Sample MP4 should exist')

    const probed = await probeVideoMetadata(sampleMp4)
    assert.ok(probed.durationSeconds > 20, `Expected >20s duration, got ${probed.durationSeconds}`)
    assert.equal(probed.width, 1280)
    assert.equal(probed.height, 720)

    const fd = new FormData()
    fd.append('courseId', courseId)
    fd.append('title', 'Gradient Descent Lecture')
    fd.append('video', new Blob([fs.readFileSync(sampleMp4)], { type: 'video/mp4' }), 'lecture.mp4')
    fd.append(
      'subtitle',
      new Blob(
        [
          `WEBVTT\n\n00:00:00.000 --> 00:00:06.000\nGradient Descent minimizes the objective loss function iteratively.\n\n00:00:06.000 --> 00:00:12.000\nMomentum accelerates convergence across ravines.\n`,
        ],
        { type: 'text/vtt' }
      ),
      'lecture.vtt'
    )

    const res = await fetch(`${baseUrl}/api/videos/upload`, { method: 'POST', body: fd })
    assert.equal(res.status, 201)
    const video = await res.json()
    videoId = video.id
    assert.equal(video.transcript.length, 2)
    assert.ok(video.chapters.length >= 1)
    assert.ok(video.durationSeconds > 20)

    // Verify HTTP 206 Partial Content Range streaming
    const streamRes = await fetch(`${baseUrl}/api/videos/${videoId}/stream`, {
      headers: { Range: 'bytes=0-1023' },
    })
    assert.equal(streamRes.status, 206)
    assert.equal(streamRes.headers.get('content-range')?.startsWith('bytes 0-1023/'), true)
  })

  it('uploads and processes a Markdown document with outline, keywords, and summary', async () => {
    const mdContent = `# Transformer Architectures\n\n## Self-Attention Mechanism\n\nSelf-Attention is a mechanism that relates different positions of a single sequence to compute contextual representations. Positional Encoding injects sequence order information into token embeddings.\n\n## Multi-Head Attention\n\nMulti-Head Attention enables the model to jointly attend to information from different representation subspaces at different positions.\n`
    const fd = new FormData()
    fd.append('courseId', courseId)
    fd.append('title', 'Transformer Notes')
    fd.append('document', new Blob([mdContent], { type: 'text/markdown' }), 'transformers.md')

    const res = await fetch(`${baseUrl}/api/documents/upload`, { method: 'POST', body: fd })
    assert.equal(res.status, 201)
    const doc = await res.json()
    docId = doc.id
    assert.ok(doc.wordCount >= 40)
    assert.ok(doc.outline.length >= 2)
    assert.ok(doc.keywords.length >= 3)
    assert.ok(doc.summary.length > 20)
  })

  it('creates, updates, searches, and exports Markdown notes', async () => {
    const createRes = await fetch(`${baseUrl}/api/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        courseId,
        videoId,
        documentId: docId,
        title: 'Attention & Gradients',
        content: 'At [00:06], note how Self-Attention scales with sequence length.',
        tags: ['transformers', 'lecture'],
      }),
    })
    assert.equal(createRes.status, 201)
    const note = await createRes.json()
    noteId = note.id

    const exportRes = await fetch(`${baseUrl}/api/notes/${noteId}/export`)
    assert.equal(exportRes.status, 200)
    const exportedText = await exportRes.text()
    assert.ok(exportedText.includes('# Attention & Gradients'))
    assert.ok(exportedText.includes('[00:06]'))
  })

  it('auto-generates a quiz from a processed document and grades an attempt', async () => {
    const genRes = await fetch(`${baseUrl}/api/quizzes/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        courseId,
        sourceType: 'document',
        sourceId: docId,
        count: 4,
      }),
    })
    assert.equal(genRes.status, 201)
    const quiz = await genRes.json()
    quizId = quiz.id
    assert.ok(quiz.questions.length >= 2)

    const answers = {}
    for (const q of quiz.questions) {
      answers[q.id] = q.correctAnswer
    }

    const attemptRes = await fetch(`${baseUrl}/api/quizzes/${quizId}/attempts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answers, durationSeconds: 32 }),
    })
    assert.equal(attemptRes.status, 201)
    const attempt = await attemptRes.json()
    assert.equal(attempt.percentage, 100)
    assert.equal(attempt.passed, true)

    // Global search across transcripts, documents, notes, quizzes
    const searchRes = await (await fetch(`${baseUrl}/api/search?q=Self-Attention`)).json()
    assert.ok(searchRes.documents.length >= 1)
    assert.ok(searchRes.notes.length >= 1)
  })

  it('works cleanly with the portable sql.js SQLite fallback for Node 18/20', async () => {
    const fallbackDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lms-sqljs-'))
    const { app } = await createApp({
      dbPath: path.join(fallbackDir, 'fallback.db'),
      uploadDir: path.join(fallbackDir, 'uploads'),
      forceSqlJs: true,
    })
    const fbServer = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s))
    })
    try {
      const fbUrl = `http://127.0.0.1:${fbServer.address().port}`
      const createRes = await fetch(`${fbUrl}/api/courses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Portable DB Course', category: 'CS' }),
      })
      assert.equal(createRes.status, 201)
      const list = await (await fetch(`${fbUrl}/api/courses`)).json()
      assert.equal(list.length, 1)
      assert.equal(list[0].title, 'Portable DB Course')
    } finally {
      await new Promise((resolve) => fbServer.close(resolve))
      fs.rmSync(fallbackDir, { recursive: true, force: true })
    }
  })
})
