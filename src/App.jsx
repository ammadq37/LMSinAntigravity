import { useCallback, useEffect, useState } from 'react'
import {
  BookOpen,
  FileText,
  Film,
  GraduationCap,
  HelpCircle,
  Menu,
  NotebookPen,
  Search,
  X,
} from 'lucide-react'
import { api, getStorageMode } from './api.js'
import DocumentReaderView from './components/DocumentReaderView.jsx'
import GlobalSearchModal from './components/GlobalSearchModal.jsx'
import LibraryView from './components/LibraryView.jsx'
import NotesWorkspaceView from './components/NotesWorkspaceView.jsx'
import QuizCenterView from './components/QuizCenterView.jsx'
import VideoStudioView from './components/VideoStudioView.jsx'

export default function App() {
  const [activeTab, setActiveTab] = useState('library')
  const [courses, setCourses] = useState([])
  const [overview, setOverview] = useState(null)
  const [selectedCourseId, setSelectedCourseId] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [toast, setToast] = useState('')
  const [apiError, setApiError] = useState('')

  // Deep-link payloads between modules
  const [deepLink, setDeepLink] = useState({
    videoId: null,
    seekSeconds: null,
    documentId: null,
    noteId: null,
    quizId: null,
    openUpload: false,
  })

  const notify = useCallback((message) => {
    setToast(message)
  }, [])

  useEffect(() => {
    if (!toast) return undefined
    const t = setTimeout(() => setToast(''), 3200)
    return () => clearTimeout(t)
  }, [toast])

  const refreshAll = useCallback(async () => {
    const [courseList, overviewData] = await Promise.all([api.getCourses(), api.getOverview()])
    setCourses(Array.isArray(courseList) ? courseList : [])
    setOverview(overviewData && typeof overviewData === 'object' ? overviewData : null)
    setApiError('')
  }, [])

  useEffect(() => {
    refreshAll().catch((err) => {
      const msg = err?.message || 'Could not connect to the LMS backend API.'
      setApiError(msg)
      notify(msg)
    })
  }, [refreshAll, notify])

  // Global Cmd+K / Ctrl+K shortcut for search
  useEffect(() => {
    const handler = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearchOpen((open) => !open)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  const clearDeepLink = useCallback(() => {
    setDeepLink({
      videoId: null,
      seekSeconds: null,
      documentId: null,
      noteId: null,
      quizId: null,
      openUpload: false,
    })
  }, [])

  const navigate = (tab, opts = {}) => {
    setActiveTab(tab)
    setMobileNavOpen(false)
    if (opts.courseId !== undefined) setSelectedCourseId(opts.courseId)
    setDeepLink({
      videoId: opts.videoId || null,
      seekSeconds: typeof opts.seekSeconds === 'number' ? opts.seekSeconds : null,
      documentId: opts.documentId || null,
      noteId: opts.noteId || null,
      quizId: opts.quizId || null,
      openUpload: Boolean(opts.openUpload),
    })
  }

  const handleGlobalSearchSelect = (type, item) => {
    if (type === 'courses') {
      setSelectedCourseId(item.id)
      navigate('videos', { courseId: item.id })
    } else if (type === 'videos') {
      navigate('videos', { videoId: item.id, courseId: item.courseId })
    } else if (type === 'documents') {
      navigate('documents', { documentId: item.id, courseId: item.courseId })
    } else if (type === 'notes') {
      navigate('notes', { noteId: item.id, courseId: item.courseId })
    } else if (type === 'quizzes') {
      navigate('quizzes', { quizId: item.id, courseId: item.courseId })
    }
  }

  const counts = overview?.counts || {}
  const navItems = [
    { id: 'library', label: 'Library', icon: BookOpen, count: counts.courses },
    { id: 'videos', label: 'Videos', icon: Film, count: counts.videos },
    { id: 'documents', label: 'Documents', icon: FileText, count: counts.documents },
    { id: 'notes', label: 'Notes', icon: NotebookPen, count: counts.notes },
    { id: 'quizzes', label: 'Quizzes', icon: HelpCircle, count: counts.quizzes },
  ]

  return (
    <>
      <div className="mobile-topbar">
        <div className="brand-lockup" style={{ padding: 0 }}>
          <div className="brand-mark">
            <GraduationCap size={18} />
          </div>
          <span className="brand-title">Athenaeum</span>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          onClick={() => setMobileNavOpen((v) => !v)}
          aria-label="Toggle navigation menu"
        >
          {mobileNavOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>

      <div className="app-shell">
        <aside className={`sidebar ${mobileNavOpen ? 'open' : ''}`} aria-label="Primary navigation">
          <div className="brand-lockup">
            <div className="brand-mark">
              <GraduationCap size={19} />
            </div>
            <div>
              <div className="brand-title">Athenaeum</div>
              <div className="brand-sub">Learning Studio</div>
            </div>
          </div>

          <button
            id="btn-global-search"
            type="button"
            className="search-trigger"
            onClick={() => setSearchOpen(true)}
          >
            <span className="search-trigger-left">
              <Search size={14} />
              Search library…
            </span>
            <span className="kbd-hint">⌘K</span>
          </button>

          <nav className="nav-section">
            <div className="nav-section-label">Workspace</div>
            {navItems.map(({ id, label, icon: Icon, count }) => (
              <button
                key={id}
                id={`nav-${id}`}
                type="button"
                className={`nav-item ${activeTab === id ? 'active' : ''}`}
                onClick={() => navigate(id)}
              >
                <span className="nav-item-left">
                  <Icon size={17} strokeWidth={1.75} />
                  <span className="nav-item-title">{label}</span>
                </span>
                {count !== undefined && <span className="nav-count">{count}</span>}
              </button>
            ))}
          </nav>

          <div className="nav-section">
            <div className="nav-section-label">Course Filter</div>
            <button
              type="button"
              className={`nav-item ${selectedCourseId === '' ? 'active' : ''}`}
              onClick={() => setSelectedCourseId('')}
            >
              <span className="nav-item-left">
                <span className="course-dot" style={{ background: 'var(--ink-muted)' }} />
                <span className="nav-item-title">All Courses</span>
              </span>
            </button>
            {courses.map((course) => (
              <button
                key={course.id}
                type="button"
                className={`nav-item ${selectedCourseId === course.id ? 'active' : ''}`}
                onClick={() => {
                  setSelectedCourseId(course.id)
                  setMobileNavOpen(false)
                }}
              >
                <span className="nav-item-left">
                  <span className="course-dot" style={{ background: course.colorAccent || 'var(--accent-primary)' }} />
                  <span className="nav-item-title">{course.title}</span>
                </span>
              </button>
            ))}
          </div>

          <div className="sidebar-footer">
            <div style={{ fontSize: 12, color: 'var(--ink-muted)', padding: '0 8px', lineHeight: 1.5 }}>
              {getStorageMode() === 'browser'
                ? 'Browser IndexedDB & local storage active. Videos, documents, notes, and quizzes run offline in your browser.'
                : 'Local SQLite & media storage active. All uploaded videos, documents, notes, and quiz scores persist automatically.'}
            </div>
          </div>
        </aside>

        <main className="main-workspace">
          {apiError && (
            <div
              role="alert"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '12px 16px',
                marginBottom: 20,
                borderRadius: 10,
                background: 'var(--status-danger-soft)',
                border: '1px solid rgba(196, 67, 50, 0.28)',
                color: 'var(--status-danger)',
                fontSize: 13.5,
              }}
            >
              <span>{apiError}</span>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => refreshAll().catch((err) => setApiError(err.message))}
              >
                Retry Connection
              </button>
            </div>
          )}

          {activeTab === 'library' && (
            <LibraryView
              courses={courses}
              overview={overview}
              onRefresh={refreshAll}
              onOpenCourse={(courseId, targetTab) => navigate(targetTab, { courseId })}
              onNavigate={navigate}
              onNotify={notify}
            />
          )}

          {activeTab === 'videos' && (
            <VideoStudioView
              courses={courses}
              selectedCourseId={selectedCourseId}
              initialVideoId={deepLink.videoId}
              initialSeekSeconds={deepLink.seekSeconds}
              initialOpenUpload={deepLink.openUpload}
              onClearInitial={clearDeepLink}
              onOpenQuiz={(quizId) => navigate('quizzes', { quizId })}
              onRefreshGlobal={refreshAll}
              onNotify={notify}
            />
          )}

          {activeTab === 'documents' && (
            <DocumentReaderView
              courses={courses}
              selectedCourseId={selectedCourseId}
              initialDocumentId={deepLink.documentId}
              initialOpenUpload={deepLink.openUpload}
              onClearInitial={clearDeepLink}
              onOpenQuiz={(quizId) => navigate('quizzes', { quizId })}
              onRefreshGlobal={refreshAll}
              onNotify={notify}
            />
          )}

          {activeTab === 'notes' && (
            <NotesWorkspaceView
              courses={courses}
              selectedCourseId={selectedCourseId}
              initialNoteId={deepLink.noteId}
              onClearInitial={clearDeepLink}
              onJumpToVideo={(videoId, seekSeconds) => navigate('videos', { videoId, seekSeconds })}
              onOpenQuiz={(quizId) => navigate('quizzes', { quizId })}
              onRefreshGlobal={refreshAll}
              onNotify={notify}
            />
          )}

          {activeTab === 'quizzes' && (
            <QuizCenterView
              courses={courses}
              selectedCourseId={selectedCourseId}
              initialQuizId={deepLink.quizId}
              onClearInitial={clearDeepLink}
              onRefreshGlobal={refreshAll}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} onSelectResult={handleGlobalSearchSelect} />

      {toast && (
        <div className="toast-banner" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </>
  )
}
