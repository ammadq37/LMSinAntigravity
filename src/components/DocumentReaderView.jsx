import { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  NotebookPen,
  Quote,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { api, formatBytes } from '../api.js'
import SideNotesDrawer from './SideNotesDrawer.jsx'

function highlightHtmlMatches(html, query) {
  if (!query.trim()) return html
  const escaped = query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const regex = new RegExp(`(${escaped})`, 'gi')
  // Only replace text nodes outside HTML tags
  return html
    .split(/(<[^>]+>)/g)
    .map((segment) => (segment.startsWith('<') ? segment : segment.replace(regex, '<mark class="search-hit">$1</mark>')))
    .join('')
}

export default function DocumentReaderView({
  courses,
  selectedCourseId,
  initialDocumentId = null,
  initialOpenUpload = false,
  onClearInitial,
  onOpenQuiz,
  onRefreshGlobal,
  onNotify,
}) {
  const [documents, setDocuments] = useState([])
  const [activeDoc, setActiveDoc] = useState(null)
  const [showUpload, setShowUpload] = useState(initialOpenUpload)
  const [showSideNotes, setShowSideNotes] = useState(true)
  const [readerTab, setReaderTab] = useState('study')
  const [docSearch, setDocSearch] = useState('')
  const [selectedPassage, setSelectedPassage] = useState('')
  const [pendingNoteInsert, setPendingNoteInsert] = useState(null)
  const [generatingQuiz, setGeneratingQuiz] = useState(false)

  // Upload form
  const [uploadCourseId, setUploadCourseId] = useState(selectedCourseId || courses[0]?.id || '')
  const [uploadTitle, setUploadTitle] = useState('')
  const [docFile, setDocFile] = useState(null)
  const [uploading, setUploading] = useState(false)

  const loadDocuments = async () => {
    const data = await api.getDocuments(selectedCourseId || undefined)
    setDocuments(data)
    return data
  }

  useEffect(() => {
    if (!uploadCourseId && (selectedCourseId || courses[0]?.id)) {
      setUploadCourseId(selectedCourseId || courses[0]?.id)
    }
  }, [selectedCourseId, courses, uploadCourseId])

  useEffect(() => {
    loadDocuments().then(() => {
      if (initialDocumentId) {
        api.getDocument(initialDocumentId).then((full) => {
          setActiveDoc(full)
          setReaderTab('study')
        }).catch(() => {})
        onClearInitial?.()
      }
    }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCourseId, initialDocumentId])

  useEffect(() => {
    if (initialOpenUpload) {
      setShowUpload(true)
      onClearInitial?.()
    }
  }, [initialOpenUpload, onClearInitial])

  const openDocument = async (docId) => {
    try {
      const full = await api.getDocument(docId)
      setActiveDoc(full)
      setReaderTab('study')
      setDocSearch('')
      setSelectedPassage('')
    } catch (err) {
      onNotify?.(err.message)
    }
  }

  const handleUploadSubmit = async (e) => {
    e.preventDefault()
    if (!docFile || !uploadCourseId) return
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('document', docFile)
      fd.append('courseId', uploadCourseId)
      fd.append('title', uploadTitle)

      const created = await api.uploadDocument(fd)
      setDocuments((prev) => [created, ...prev])
      setActiveDoc(created)
      setShowUpload(false)
      setDocFile(null)
      setUploadTitle('')
      onRefreshGlobal?.()
      onNotify?.(`Processed "${created.title}" (${created.wordCount} words, ${created.keywords.length} key concepts)`)
    } catch (err) {
      onNotify?.(err.message)
    } finally {
      setUploading(false)
    }
  }

  const handleToggleComplete = async () => {
    if (!activeDoc) return
    const updated = await api.updateDocument(activeDoc.id, {
      completed: !activeDoc.completed,
      readProgress: !activeDoc.completed ? 1 : 0.5,
    })
    setActiveDoc(updated)
    setDocuments((prev) => prev.map((d) => (d.id === updated.id ? { ...d, completed: updated.completed, readProgress: updated.readProgress } : d)))
    onRefreshGlobal?.()
    onNotify?.(updated.completed ? 'Marked reading complete' : 'Marked reading in progress')
  }

  const handleGenerateQuiz = async () => {
    if (!activeDoc) return
    setGeneratingQuiz(true)
    try {
      const quiz = await api.generateQuiz({
        courseId: activeDoc.courseId,
        sourceType: 'document',
        sourceId: activeDoc.id,
        title: `Quiz: ${activeDoc.title}`,
        count: 6,
      })
      onRefreshGlobal?.()
      onNotify?.(`Generated ${quiz.questions.length}-question mastery quiz`)
      onOpenQuiz?.(quiz.id)
    } catch (err) {
      onNotify?.(err.message)
    } finally {
      setGeneratingQuiz(false)
    }
  }

  const handleDeleteDoc = async (doc) => {
    if (!window.confirm(`Delete document "${doc.title}"?`)) return
    await api.deleteDocument(doc.id)
    setDocuments((prev) => prev.filter((d) => d.id !== doc.id))
    if (activeDoc?.id === doc.id) setActiveDoc(null)
    onRefreshGlobal?.()
    onNotify?.(`Deleted "${doc.title}"`)
  }

  const handleTextSelection = () => {
    const sel = window.getSelection()?.toString()?.trim()
    if (sel && sel.length >= 12) {
      setSelectedPassage(sel.slice(0, 500))
    }
  }

  const sendQuoteToNotes = () => {
    if (!selectedPassage || !activeDoc) return
    setShowSideNotes(true)
    setPendingNoteInsert(`> "${selectedPassage}"\n> — *${activeDoc.title}*`)
    setSelectedPassage('')
    window.getSelection()?.removeAllRanges?.()
    onNotify?.('Quoted passage into Study Notes')
  }

  const highlightedHtml = useMemo(
    () => highlightHtmlMatches(activeDoc?.renderedHtml || '', docSearch),
    [activeDoc?.renderedHtml, docSearch]
  )

  const courseNameMap = Object.fromEntries(courses.map((c) => [c.id, c.title]))

  // Active Document Reader
  if (activeDoc) {
    return (
      <section>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setActiveDoc(null)}>
              <ArrowLeft size={14} /> All Documents
            </button>
            <div>
              <h1 style={{ fontSize: 23, lineHeight: 1.2 }}>{activeDoc.title}</h1>
              <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 2 }}>
                {courseNameMap[activeDoc.courseId] || 'Course'} · {activeDoc.fileType.toUpperCase()} · {activeDoc.wordCount.toLocaleString()} words · {activeDoc.readingMinutes} min read
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div className="tab-bar">
              <button
                type="button"
                className={`tab-btn ${readerTab === 'study' ? 'active' : ''}`}
                onClick={() => setReaderTab('study')}
              >
                Study View
              </button>
              <button
                type="button"
                className={`tab-btn ${readerTab === 'raw' ? 'active' : ''}`}
                onClick={() => setReaderTab('raw')}
              >
                Original File
              </button>
            </div>

            <button
              type="button"
              className={`btn btn-sm ${activeDoc.completed ? 'btn-primary' : 'btn-secondary'}`}
              onClick={handleToggleComplete}
            >
              <CheckCircle2 size={14} /> {activeDoc.completed ? 'Read' : 'Mark Read'}
            </button>

            <button
              id="btn-generate-quiz-from-doc"
              type="button"
              className="btn btn-sm btn-warm"
              onClick={handleGenerateQuiz}
              disabled={generatingQuiz}
            >
              <Sparkles size={14} /> {generatingQuiz ? 'Generating…' : 'Generate Quiz'}
            </button>

            <button
              type="button"
              className={`btn btn-sm ${showSideNotes ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setShowSideNotes((v) => !v)}
            >
              <NotebookPen size={14} /> {showSideNotes ? 'Hide Notes' : 'Side Notes'}
            </button>
          </div>
        </div>

        <div className={`study-layout ${showSideNotes ? 'with-side-notes' : ''}`}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {/* Summary & Extracted Concepts Strip */}
            {(activeDoc.summary || activeDoc.keywords?.length > 0) && (
              <div className="surface-card" style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <strong style={{ fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--accent-primary)' }}>
                    Extracted Study Digest
                  </strong>
                  <div style={{ position: 'relative' }}>
                    <Search
                      size={14}
                      style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--ink-muted)' }}
                    />
                    <input
                      className="input"
                      style={{ padding: '5px 10px 5px 30px', fontSize: 13, width: 220 }}
                      placeholder="Find in document…"
                      value={docSearch}
                      onChange={(e) => setDocSearch(e.target.value)}
                    />
                  </div>
                </div>
                {activeDoc.summary && (
                  <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)', lineHeight: 1.6 }}>{activeDoc.summary}</p>
                )}
                {activeDoc.keywords?.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {activeDoc.keywords.map((kw) => (
                      <button
                        key={kw}
                        type="button"
                        className="badge badge-sage"
                        style={{ border: 'none', cursor: 'pointer' }}
                        onClick={() => setDocSearch(kw)}
                        title={`Highlight "${kw}" in document`}
                      >
                        {kw}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {readerTab === 'study' ? (
              <div className={activeDoc.outline?.length > 0 ? 'doc-reader-grid' : ''}>
                {activeDoc.outline?.length > 0 && (
                  <nav className="surface-card doc-outline-sticky" aria-label="Document table of contents">
                    <div className="nav-section-label" style={{ padding: 0 }}>
                      Outline
                    </div>
                    <ul className="outline-list">
                      {activeDoc.outline.map((item) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            className={`outline-link level-${Math.min(3, item.level)}`}
                            onClick={() => {
                              document.getElementById(item.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                            }}
                          >
                            {item.title}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </nav>
                )}

                <article className="surface-card doc-prose-container" onMouseUp={handleTextSelection}>
                  {selectedPassage && (
                    <div className="selection-bar">
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        <Quote size={13} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                        &ldquo;{selectedPassage.slice(0, 90)}
                        {selectedPassage.length > 90 ? '…' : ''}&rdquo;
                      </span>
                      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                        <button type="button" className="btn btn-sm btn-primary" onClick={sendQuoteToNotes}>
                          Quote into Notes
                        </button>
                        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSelectedPassage('')}>
                          <X size={13} />
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="doc-prose" dangerouslySetInnerHTML={{ __html: highlightedHtml }} />
                </article>
              </div>
            ) : (
              <div className="surface-card" style={{ padding: 18 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <span style={{ fontSize: 13.5, color: 'var(--ink-secondary)' }}>
                    Original file: <strong>{activeDoc.originalName}</strong> ({formatBytes(activeDoc.fileSize)})
                  </span>
                  <a className="btn btn-sm btn-secondary" href={activeDoc.rawUrl} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>
                    <ExternalLink size={13} /> Open Raw File
                  </a>
                </div>
                {activeDoc.fileType === 'pdf' ? (
                  <iframe
                    title={activeDoc.title}
                    src={activeDoc.rawUrl}
                    style={{ width: '100%', height: 680, border: '1px solid var(--border-hairline)', borderRadius: 8 }}
                  />
                ) : (
                  <pre
                    style={{
                      whiteSpace: 'pre-wrap',
                      fontFamily: 'var(--font-mono)',
                      fontSize: 13,
                      lineHeight: 1.6,
                      background: 'var(--bg-canvas)',
                      padding: 18,
                      borderRadius: 10,
                      maxHeight: 620,
                      overflow: 'auto',
                    }}
                  >
                    {activeDoc.extractedText}
                  </pre>
                )}
              </div>
            )}
          </div>

          {showSideNotes && (
            <SideNotesDrawer
              courseId={activeDoc.courseId}
              documentId={activeDoc.id}
              contextTitle={activeDoc.title}
              pendingInsert={pendingNoteInsert}
              onConsumePendingInsert={() => setPendingNoteInsert(null)}
              onNotify={onNotify}
            />
          )}
        </div>
      </section>
    )
  }

  // Document Library Grid
  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Document Reader</h1>
          <p className="page-subtitle">
            Upload PDFs, Word (.docx), Markdown (.md), or plain text files. Athenaeum parses full text, extracts section outlines and key concepts, and turns any reading into a study quiz.
          </p>
        </div>
        <div className="header-actions">
          <button id="btn-open-doc-upload" type="button" className="btn btn-primary" onClick={() => setShowUpload(true)}>
            <Upload size={15} /> Upload Document
          </button>
        </div>
      </header>

      {documents.length === 0 ? (
        <div className="surface-card empty-state">
          <FileText size={36} style={{ color: 'var(--accent-primary)' }} />
          <h3>No documents processed yet</h3>
          <p>Drop in a PDF, DOCX, Markdown, or TXT reading to extract an interactive outline, summary, and quiz questions.</p>
          <button type="button" className="btn btn-primary" onClick={() => setShowUpload(true)}>
            <Upload size={15} /> Upload First Document
          </button>
        </div>
      ) : (
        <div className="media-grid">
          {documents.map((doc) => (
            <article key={doc.id} className="surface-card-interactive" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span className="badge badge-warm mono">{doc.fileType.toUpperCase()}</span>
                <span className="badge">{courseNameMap[doc.courseId] || 'Course'}</span>
              </div>

              <h2 style={{ fontSize: 19, cursor: 'pointer', lineHeight: 1.3 }} onClick={() => openDocument(doc.id)}>
                {doc.title}
              </h2>

              {doc.summary && (
                <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)', lineHeight: 1.55, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                  {doc.summary}
                </p>
              )}

              {doc.keywords?.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {doc.keywords.slice(0, 4).map((kw) => (
                    <span key={kw} className="badge badge-sage" style={{ fontSize: 11 }}>
                      {kw}
                    </span>
                  ))}
                </div>
              )}

              <div style={{ display: 'flex', gap: 12, fontSize: 12.5, color: 'var(--ink-muted)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <BookOpen size={13} /> {doc.wordCount.toLocaleString()} words
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Clock size={13} /> {doc.readingMinutes} min
                </span>
                {doc.completed && <span style={{ color: 'var(--status-success)', fontWeight: 600 }}>Read</span>}
              </div>

              <div style={{ marginTop: 'auto', paddingTop: 10, borderTop: '1px solid var(--border-hairline)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => openDocument(doc.id)}>
                  Read &amp; Annotate
                </button>
                <button
                  type="button"
                  className="btn btn-icon btn-danger-ghost"
                  onClick={() => handleDeleteDoc(doc)}
                  title="Delete document"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {showUpload && (
        <div className="modal-backdrop" onClick={() => setShowUpload(false)} role="dialog" aria-modal="true">
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Upload &amp; Process Document</h2>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setShowUpload(false)}>
                <X size={18} />
              </button>
            </div>

            <form className="form-stack" onSubmit={handleUploadSubmit}>
              <div className="field-group">
                <label className="field-label" htmlFor="doc-course-select">
                  Course
                </label>
                <select
                  id="doc-course-select"
                  className="select"
                  required
                  value={uploadCourseId}
                  onChange={(e) => setUploadCourseId(e.target.value)}
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field-group">
                <span className="field-label">Document File (.pdf, .docx, .md, .txt)</span>
                <label className="dropzone">
                  <FileText size={24} style={{ color: 'var(--accent-primary)' }} />
                  <strong>{docFile ? docFile.name : 'Choose a document to extract & index'}</strong>
                  <span className="field-hint">
                    {docFile ? formatBytes(docFile.size) : 'Extracts full text, section outline, key concepts, and study summary'}
                  </span>
                  <input
                    id="doc-file-input"
                    type="file"
                    accept=".pdf,.docx,.md,.markdown,.txt"
                    hidden
                    required
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      setDocFile(f || null)
                      if (f && !uploadTitle) {
                        setUploadTitle(f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '))
                      }
                    }}
                  />
                </label>
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="doc-title-input">
                  Document Title
                </label>
                <input
                  id="doc-title-input"
                  className="input"
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  placeholder="Auto-filled from file name"
                />
              </div>

              <div className="form-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setShowUpload(false)}>
                  Cancel
                </button>
                <button id="btn-submit-doc" type="submit" className="btn btn-primary" disabled={!docFile || uploading}>
                  {uploading ? 'Processing Document…' : 'Upload & Process'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  )
}
