async function request(url, options = {}) {
  const res = await fetch(url, options)
  const contentType = res.headers.get('content-type') || ''
  const isJson = contentType.includes('application/json')
  if (!isJson) {
    if (!res.ok) {
      throw new Error(`API request failed (${res.status}). Make sure the backend server is running.`)
    }
    throw new Error(
      'Backend API is not reachable (received HTML instead of JSON). Run "npm run dev" so both the API and frontend run together.'
    )
  }
  const data = await res.json()
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`)
  }
  return data
}

export const api = {
  getOverview: () => request('/api/overview'),
  search: (q) => request(`/api/search?q=${encodeURIComponent(q)}`),

  // Courses
  getCourses: () => request('/api/courses'),
  createCourse: (body) =>
    request('/api/courses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  deleteCourse: (id) => request(`/api/courses/${id}`, { method: 'DELETE' }),

  // Videos
  getVideos: (courseId) => request(courseId ? `/api/videos?courseId=${encodeURIComponent(courseId)}` : '/api/videos'),
  getVideo: (id) => request(`/api/videos/${id}`),
  uploadVideo: (formData) => request('/api/videos/upload', { method: 'POST', body: formData }),
  uploadSubtitles: (videoId, formData) =>
    request(`/api/videos/${videoId}/subtitles`, { method: 'POST', body: formData }),
  saveVideoThumbnail: (videoId, payload) =>
    request(`/api/videos/${videoId}/thumbnail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  captureVideoFrame: (videoId, dataUrl) =>
    request(`/api/videos/${videoId}/capture`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrl }),
    }),
  updateVideo: (id, payload) =>
    request(`/api/videos/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  deleteVideo: (id) => request(`/api/videos/${id}`, { method: 'DELETE' }),

  // Documents
  getDocuments: (courseId) =>
    request(courseId ? `/api/documents?courseId=${encodeURIComponent(courseId)}` : '/api/documents'),
  getDocument: (id) => request(`/api/documents/${id}`),
  uploadDocument: (formData) => request('/api/documents/upload', { method: 'POST', body: formData }),
  updateDocument: (id, payload) =>
    request(`/api/documents/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  deleteDocument: (id) => request(`/api/documents/${id}`, { method: 'DELETE' }),

  // Notes
  getNotes: (params = {}) => {
    const qs = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => {
      if (v) qs.set(k, v)
    })
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return request(`/api/notes${suffix}`)
  },
  createNote: (payload) =>
    request('/api/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  updateNote: (id, payload) =>
    request(`/api/notes/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  deleteNote: (id) => request(`/api/notes/${id}`, { method: 'DELETE' }),

  // Quizzes
  getQuizzes: (courseId) =>
    request(courseId ? `/api/quizzes?courseId=${encodeURIComponent(courseId)}` : '/api/quizzes'),
  getQuiz: (id) => request(`/api/quizzes/${id}`),
  createQuiz: (payload) =>
    request('/api/quizzes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  generateQuiz: (payload) =>
    request('/api/quizzes/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  updateQuiz: (id, payload) =>
    request(`/api/quizzes/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  submitQuizAttempt: (quizId, payload) =>
    request(`/api/quizzes/${quizId}/attempts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  deleteQuiz: (id) => request(`/api/quizzes/${id}`, { method: 'DELETE' }),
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
