import fs from 'node:fs'
import fsPromises from 'node:fs/promises'

/**
 * Parse WebVTT (.vtt) or SubRip (.srt) caption files into structured cues.
 */
export function parseSubtitleContent(content = '') {
  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim()
  if (!normalized) return []

  const blocks = normalized.split(/\n{2,}/)
  const cues = []

  const timeToSeconds = (raw) => {
    const cleaned = raw.trim().replace(',', '.')
    const parts = cleaned.split(':').map(Number)
    if (parts.some((n) => Number.isNaN(n))) return null
    if (parts.length === 3) {
      return parts[0] * 3600 + parts[1] * 60 + parts[2]
    }
    if (parts.length === 2) {
      return parts[0] * 60 + parts[1]
    }
    return null
  }

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)

    if (lines.length === 0 || lines[0].startsWith('WEBVTT') || lines[0].startsWith('NOTE')) {
      continue
    }

    const timingIdx = lines.findIndex((line) => line.includes('-->'))
    if (timingIdx === -1) continue

    const [startRaw, endAndSettings] = lines[timingIdx].split('-->')
    const endRaw = (endAndSettings || '').trim().split(/\s+/)[0]
    const start = timeToSeconds(startRaw)
    const end = timeToSeconds(endRaw)
    if (start === null || end === null) continue

    const text = lines
      .slice(timingIdx + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .trim()

    if (text) {
      cues.push({
        id: `cue-${cues.length}`,
        start: Number(start.toFixed(2)),
        end: Number(end.toFixed(2)),
        text,
      })
    }
  }

  return cues
}

/**
 * Pure-JS MP4 container box inspection to extract duration and dimensions
 * without requiring native ffmpeg/ffprobe binaries.
 */
export async function probeVideoMetadata(filePath) {
  const result = {
    durationSeconds: 0,
    width: 0,
    height: 0,
  }

  try {
    const stat = await fsPromises.stat(filePath)
    const maxRead = Math.min(stat.size, 4 * 1024 * 1024)
    const fd = await fsPromises.open(filePath, 'r')
    try {
      const buffer = Buffer.alloc(maxRead)
      await fd.read(buffer, 0, maxRead, 0)

      // Search for 'mvhd' box to extract timescale & duration
      const mvhdIdx = buffer.indexOf(Buffer.from('mvhd'))
      if (mvhdIdx !== -1 && mvhdIdx + 28 < buffer.length) {
        const version = buffer.readUInt8(mvhdIdx + 4)
        if (version === 0 && mvhdIdx + 24 < buffer.length) {
          const timescale = buffer.readUInt32BE(mvhdIdx + 16)
          const duration = buffer.readUInt32BE(mvhdIdx + 20)
          if (timescale > 0) {
            result.durationSeconds = Number((duration / timescale).toFixed(2))
          }
        } else if (version === 1 && mvhdIdx + 36 < buffer.length) {
          const timescale = buffer.readUInt32BE(mvhdIdx + 24)
          const durationHi = buffer.readUInt32BE(mvhdIdx + 28)
          const durationLo = buffer.readUInt32BE(mvhdIdx + 32)
          const duration = durationHi * 2 ** 32 + durationLo
          if (timescale > 0) {
            result.durationSeconds = Number((duration / timescale).toFixed(2))
          }
        }
      }

      // Search for 'tkhd' boxes for video width/height (16.16 fixed point)
      let searchPos = 0
      while (searchPos < buffer.length) {
        const tkhdIdx = buffer.indexOf(Buffer.from('tkhd'), searchPos)
        if (tkhdIdx === -1) break
        const version = buffer.readUInt8(tkhdIdx + 4)
        const dimOffset = version === 1 ? tkhdIdx + 92 : tkhdIdx + 80
        if (dimOffset + 8 <= buffer.length) {
          const width = buffer.readUInt32BE(dimOffset) >>> 16
          const height = buffer.readUInt32BE(dimOffset + 4) >>> 16
          if (width > 0 && height > 0 && width <= 8192 && height <= 8192) {
            result.width = width
            result.height = height
            break
          }
        }
        searchPos = tkhdIdx + 4
      }
    } finally {
      await fd.close()
    }
  } catch {
    // Non-MP4 formats (e.g., WebM/OGG) will be enriched automatically by the HTML5 player on first load
  }

  return result
}

/**
 * Derive study chapters automatically from transcript cues when no manual chapters exist.
 */
export function buildChaptersFromTranscript(cues = [], maxChapters = 6) {
  if (!Array.isArray(cues) || cues.length === 0) return []
  const step = Math.max(1, Math.ceil(cues.length / maxChapters))
  const chapters = []

  for (let i = 0; i < cues.length; i += step) {
    const cue = cues[i]
    const cleanSnippet = cue.text.replace(/\s+/g, ' ').trim()
    const title = cleanSnippet.length > 52 ? `${cleanSnippet.slice(0, 49)}...` : cleanSnippet
    chapters.push({
      id: `ch-${chapters.length}`,
      time: cue.start,
      title,
    })
  }
  return chapters
}

/**
 * Stream a video file with full HTTP 206 Partial Content Range support.
 */
export function streamVideoFile(req, res, filePath, mimeType = 'video/mp4') {
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Video file not found on disk' })
  }

  const stat = fs.statSync(filePath)
  const fileSize = stat.size
  const range = req.headers.range

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-')
    const start = Number.parseInt(parts[0], 10)
    const end = parts[1] ? Number.parseInt(parts[1], 10) : Math.min(start + 2 * 1024 * 1024 - 1, fileSize - 1)

    if (Number.isNaN(start) || start >= fileSize || end >= fileSize || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` })
      return res.end()
    }

    const chunkSize = end - start + 1
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': mimeType,
    })
    return fs.createReadStream(filePath, { start, end }).pipe(res)
  }

  res.writeHead(200, {
    'Content-Length': fileSize,
    'Accept-Ranges': 'bytes',
    'Content-Type': mimeType,
  })
  return fs.createReadStream(filePath).pipe(res)
}
