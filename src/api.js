import { localEngine } from './localEngine.js'

let backendModePromise = null
let detectedMode = 'detecting'

export function getStorageMode() {
  return detectedMode
}

async function isServerBackendAvailable() {
  if (!backendModePromise) {
    backendModePromise = (async () => {
      try {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 1400)
        const res = await fetch('/api/health', { signal: controller.signal })
        clearTimeout(timer)
        const ct = res.headers.get('content-type') || ''
        if (res.ok && ct.includes('application/json')) {
          const data = await res.json()
          if (data?.status === 'ok') {
            detectedMode = 'server'
            return true
          }
        }
      } catch {
        // No Express backend available (e.g. GitHub Pages static deployment)
      }
      detectedMode = 'browser'
      return false
    })()
  }
  return backendModePromise
}

async function request(url, options = {}) {
  const res = await fetch(url, options)
  const contentType = res.headers.get('content-type') || ''
  if (!contentType.includes('application/json')) {
    throw new Error(`API returned non-JSON response (${res.status})`)
  }
  const data = await res.json()
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`)
  }
  return data
}

async function callWithFallback(serverFn, localFn) {
  const hasServer = await isServerBackendAvailable()
  if (hasServer) return serverFn()
  return localFn()
}

export const api = {
  getOverview: () => callWithFallback(() => request('/api/overview'), () => localEngine.getOverview()),
  search: (q) => callWithFallback(() => request(`/api/search?q=${encodeURIComponent(q)}`), () => localEngine.search(q)),

  // Courses
  getCourses: () => callWithFallback(() => request('/api/courses'), () => localEngine.getCourses()),
  createCourse: (body) =>
    callWithFallback(
      () =>
        request('/api/courses', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
      () => localEngine.createCourse(body)
    ),
  deleteCourse: (id) =>
    callWithFallback(() => request(`/api/courses/${id}`, { method: 'DELETE' }), () => localEngine.deleteCourse(id)),

  // Videos
  getVideos: (courseId) =>
    callWithFallback(
      () => request(courseId ? `/api/videos?courseId=${encodeURIComponent(courseId)}` : '/api/videos'),
      () => localEngine.getVideos(courseId)
    ),
  getVideo: (id) => callWithFallback(() => request(`/api/videos/${id}`), () => localEngine.getVideo(id)),
  uploadVideo: (formData) =>
    callWithFallback(
      () => request('/api/videos/upload', { method: 'POST', body: formData }),
      () => localEngine.uploadVideo(formData)
    ),
  uploadSubtitles: (videoId, formData) =>
    callWithFallback(
      () => request(`/api/videos/${videoId}/subtitles`, { method: 'POST', body: formData }),
      () => localEngine.uploadSubtitles(videoId, formData)
    ),
  saveVideoThumbnail: (videoId, payload) =>
    callWithFallback(
      () =>
        request(`/api/videos/${videoId}/thumbnail`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
      () => localEngine.saveVideoThumbnail(videoId, payload)
    ),
  captureVideoFrame: (videoId, dataUrl) =>
    callWithFallback(
      () =>
        request(`/api/videos/${videoId}/capture`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dataUrl }),
        }),
      () => localEngine.captureVideoFrame(videoId, dataUrl)
    ),
  updateVideo: (id, payload) =>
    callWithFallback(
      () =>
        request(`/api/videos/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
      () => localEngine.updateVideo(id, payload)
    ),
  deleteVideo: (id) =>
    callWithFallback(() => request(`/api/videos/${id}`, { method: 'DELETE' }), () => localEngine.deleteVideo(id)),

  // Documents
  getDocuments: (courseId) =>
    callWithFallback(
      () => request(courseId ? `/api/documents?courseId=${encodeURIComponent(courseId)}` : '/api/documents'),
      () => localEngine.getDocuments(courseId)
    ),
  getDocument: (id) => callWithFallback(() => request(`/api/documents/${id}`), () => localEngine.getDocument(id)),
  uploadDocument: (formData) =>
    callWithFallback(
      () => request('/api/documents/upload', { method: 'POST', body: formData }),
      () => localEngine.uploadDocument(formData)
    ),
  updateDocument: (id, payload) =>
    callWithFallback(
      () =>
        request(`/api/documents/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
      () => localEngine.updateDocument(id, payload)
    ),
  deleteDocument: (id) =>
    callWithFallback(() => request(`/api/documents/${id}`, { method: 'DELETE' }), () => localEngine.deleteDocument(id)),

  // Notes
  getNotes: (params = {}) =>
    callWithFallback(
      () => {
        const qs = new URLSearchParams()
        Object.entries(params).forEach(([k, v]) => {
          if (v) qs.set(k, v)
        })
        const suffix = qs.toString() ? `?${qs.toString()}` : ''
        return request(`/api/notes${suffix}`)
      },
      () => localEngine.getNotes(params)
    ),
  createNote: (payload) =>
    callWithFallback(
      () =>
        request('/api/notes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
      () => localEngine.createNote(payload)
    ),
  updateNote: (id, payload) =>
    callWithFallback(
      () =>
        request(`/api/notes/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
      () => localEngine.updateNote(id, payload)
    ),
  deleteNote: (id) =>
    callWithFallback(() => request(`/api/notes/${id}`, { method: 'DELETE' }), () => localEngine.deleteNote(id)),

  // Quizzes
  getQuizzes: (courseId) =>
    callWithFallback(
      () => request(courseId ? `/api/quizzes?courseId=${encodeURIComponent(courseId)}` : '/api/quizzes'),
      () => localEngine.getQuizzes(courseId)
    ),
  getQuiz: (id) => callWithFallback(() => request(`/api/quizzes/${id}`), () => localEngine.getQuiz(id)),
  createQuiz: (payload) =>
    callWithFallback(
      () =>
        request('/api/quizzes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
      () => localEngine.createQuiz(payload)
    ),
  generateQuiz: (payload) =>
    callWithFallback(
      () =>
        request('/api/quizzes/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
      () => localEngine.generateQuiz(payload)
    ),
  updateQuiz: (id, payload) =>
    callWithFallback(
      () =>
        request(`/api/quizzes/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
      () => localEngine.updateQuiz(id, payload)
    ),
  submitQuizAttempt: (quizId, payload) =>
    callWithFallback(
      () =>
        request(`/api/quizzes/${quizId}/attempts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
      () => localEngine.submitQuizAttempt(quizId, payload)
    ),
  deleteQuiz: (id) =>
    callWithFallback(() => request(`/api/quizzes/${id}`, { method: 'DELETE' }), () => localEngine.deleteQuiz(id)),
}

export function downloadNoteAsMarkdown(note) {
  if (!note) return
  const tags = Array.isArray(note.tags) ? note.tags : []
  const slug = (note.title || 'note').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50) || 'note'
  const md = `# ${note.title}\n\n${tags.length ? `Tags: ${tags.map((t) => `#${t}`).join(' ')}\n\n` : ''}${note.content || ''}\n`
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${slug}.md`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export function formatTime(seconds = 0) {
  const s = Math.max(0, Math.floor(seconds || 0))
  const hrs = Math.floor(s / 3600)
  const mins = Math.floor((s % 3600) / 60)
  const secs = s % 60
  const pad = (n) => String(n).padStart(2, '0')
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`
}

export function parseTimestampToSeconds(label) {
  const parts = label.split(':').map(Number)
  if (parts.some((n) => Number.isNaN(n))) return 0
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  return 0
}

export function formatBytes(bytes = 0) {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`
}
