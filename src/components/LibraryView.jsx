import { useState } from 'react'
import { ArrowRight, BookOpen, FileText, Film, HelpCircle, NotebookPen, Plus, Trash2, X } from 'lucide-react'
import { api } from '../api.js'

const ACCENT_OPTIONS = [
  { label: 'Botanical Sage', value: '#1E5645' },
  { label: 'Terracotta', value: '#9E4F28' },
  { label: 'Deep Indigo', value: '#2F486E' },
  { label: 'Olive Ochre', value: '#6A6530' },
]

export default function LibraryView({ courses, overview, onRefresh, onOpenCourse, onNavigate, onNotify }) {
  const [showCreate, setShowCreate] = useState(false)
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('Computer Science')
  const [description, setDescription] = useState('')
  const [colorAccent, setColorAccent] = useState('#1E5645')
  const [submitting, setSubmitting] = useState(false)

  const handleCreate = async (e) => {
    e.preventDefault()
    if (!title.trim()) return
    setSubmitting(true)
    try {
      const created = await api.createCourse({ title, category, description, colorAccent })
      setTitle('')
      setDescription('')
      setShowCreate(false)
      await onRefresh()
      onNotify?.(`Created course "${created.title}"`)
    } catch (err) {
      onNotify?.(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = async (course) => {
    if (!window.confirm(`Delete "${course.title}" and all of its videos, documents, notes, and quizzes?`)) return
    try {
      await api.deleteCourse(course.id)
      await onRefresh()
      onNotify?.(`Removed "${course.title}"`)
    } catch (err) {
      onNotify?.(err.message)
    }
  }

  const counts = overview?.counts || {}
  const plural = (n, singular, pluralForm) => `${n} ${n === 1 ? singular : pluralForm || `${singular}s`}`

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Learning Library</h1>
          <p className="page-subtitle">
            Process lecture videos, parse PDF and Word readings, write timestamped Markdown notes, and verify mastery with adaptive quizzes.
          </p>
        </div>
        <div className="header-actions">
          <button id="btn-upload-video-quick" type="button" className="btn btn-secondary" onClick={() => onNavigate('videos', { openUpload: true })}>
            <Film size={15} /> Upload Video
          </button>
          <button id="btn-upload-doc-quick" type="button" className="btn btn-secondary" onClick={() => onNavigate('documents', { openUpload: true })}>
            <FileText size={15} /> Upload Document
          </button>
          <button id="btn-new-course" type="button" className="btn btn-primary" onClick={() => setShowCreate(true)}>
            <Plus size={16} /> New Course
          </button>
        </div>
      </header>

      <div className="metrics-strip">
        <div className="metric-item">
          <div className="metric-label">Processed Media</div>
          <div className="metric-value">{(counts.videos || 0) + (counts.documents || 0)}</div>
          <div className="metric-meta">
            {plural(counts.videos || 0, 'video')} · {plural(counts.documents || 0, 'document')}
          </div>
        </div>
        <div className="metric-item">
          <div className="metric-label">Study Notes</div>
          <div className="metric-value">{counts.notes || 0}</div>
          <div className="metric-meta">Markdown &amp; timestamp linked</div>
        </div>
        <div className="metric-item">
          <div className="metric-label">Quizzes Ready</div>
          <div className="metric-value">{counts.quizzes || 0}</div>
          <div className="metric-meta">{plural(counts.attempts || 0, 'completed attempt')}</div>
        </div>
        <div className="metric-item">
          <div className="metric-label">Average Mastery</div>
          <div className="metric-value">
            {counts.averageQuizScore !== null && counts.averageQuizScore !== undefined ? `${counts.averageQuizScore}%` : '—'}
          </div>
          <div className="metric-meta">
            {counts.attempts ? 'Across graded quizzes' : 'Take a quiz to track mastery'}
          </div>
        </div>
      </div>

      {courses.length === 0 ? (
        <div className="surface-card empty-state">
          <BookOpen size={36} style={{ color: 'var(--accent-primary)' }} />
          <h3>Your library is ready</h3>
          <p>Create your first course to organize videos, documents, notes, and mastery quizzes.</p>
          <button type="button" className="btn btn-primary" onClick={() => setShowCreate(true)}>
            <Plus size={15} /> Create First Course
          </button>
        </div>
      ) : (
        <div className="courses-grid">
          {courses.map((course) => (
            <article key={course.id} className="surface-card-interactive course-card">
              <div className="course-cover">
                {course.coverUrl ? (
                  <img src={course.coverUrl} alt={`${course.title} editorial cover`} />
                ) : (
                  <div className="course-cover-fallback" style={{ borderTop: `4px solid ${course.colorAccent}` }}>
                    <span className="serif" style={{ fontSize: 22, color: course.colorAccent }}>
                      {course.title}
                    </span>
                  </div>
                )}
                <span className="course-category-tag">{course.category}</span>
              </div>

              <div className="course-body">
                <div>
                  <h2 className="course-title">{course.title}</h2>
                  {course.description && <p className="course-desc" style={{ marginTop: 6 }}>{course.description}</p>}
                </div>

                <div className="course-meta-row">
                  <span className="course-meta-item">
                    <Film size={14} /> {plural(course.stats.videos, 'video')}
                  </span>
                  <span className="course-meta-item">
                    <FileText size={14} /> {plural(course.stats.documents, 'doc')}
                  </span>
                  <span className="course-meta-item">
                    <NotebookPen size={14} /> {plural(course.stats.notes, 'note')}
                  </span>
                  <span className="course-meta-item">
                    <HelpCircle size={14} /> {plural(course.stats.quizzes, 'quiz', 'quizzes')}
                  </span>
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--ink-muted)', marginBottom: 5 }}>
                    <span>Course Progress</span>
                    <span className="mono">{course.stats.progressPercent}%</span>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{ width: `${course.stats.progressPercent}%`, background: course.colorAccent || 'var(--accent-primary)' }}
                    />
                  </div>
                </div>

                <div className="course-footer">
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => onOpenCourse(course.id, 'videos')}
                    >
                      Open Workspace <ArrowRight size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={() => onOpenCourse(course.id, 'quizzes')}
                    >
                      Quizzes
                    </button>
                  </div>
                  <button
                    type="button"
                    className="btn btn-icon btn-danger-ghost"
                    onClick={() => handleDelete(course)}
                    aria-label={`Delete ${course.title}`}
                    title="Delete course"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {showCreate && (
        <div className="modal-backdrop" onClick={() => setShowCreate(false)} role="dialog" aria-modal="true">
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Create New Course</h2>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setShowCreate(false)}>
                <X size={18} />
              </button>
            </div>
            <form className="form-stack" onSubmit={handleCreate}>
              <div className="field-group">
                <label className="field-label" htmlFor="course-title-input">
                  Course Title
                </label>
                <input
                  id="course-title-input"
                  className="input"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Modern Operating Systems"
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="course-category-input">
                  Subject Category
                </label>
                <input
                  id="course-category-input"
                  className="input"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="e.g., Systems Engineering, Biology, Economics"
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="course-desc-input">
                  Description
                </label>
                <textarea
                  id="course-desc-input"
                  className="textarea"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Key themes, syllabus focus, or learning goals…"
                />
              </div>

              <div className="field-group">
                <span className="field-label">Accent Color</span>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  {ACCENT_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`btn btn-sm ${colorAccent === opt.value ? 'btn-secondary' : 'btn-ghost'}`}
                      style={{
                        borderColor: colorAccent === opt.value ? opt.value : 'var(--border-hairline)',
                      }}
                      onClick={() => setColorAccent(opt.value)}
                    >
                      <span className="course-dot" style={{ background: opt.value }} />
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="form-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setShowCreate(false)}>
                  Cancel
                </button>
                <button id="btn-submit-course" type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? 'Creating…' : 'Create Course'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  )
}
