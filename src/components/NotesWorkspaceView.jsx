import { useEffect, useRef, useState } from 'react'
import {
  Bold,
  Check,
  Code,
  Columns2,
  Download,
  Eye,
  FileText,
  Film,
  Heading2,
  Italic,
  List,
  NotebookPen,
  PenLine,
  Pin,
  Plus,
  Quote,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { api, downloadNoteAsMarkdown } from '../api.js'
import MarkdownRenderer from './MarkdownRenderer.jsx'

export default function NotesWorkspaceView({
  courses,
  selectedCourseId,
  initialNoteId = null,
  onClearInitial,
  onJumpToVideo,
  onOpenQuiz,
  onRefreshGlobal,
  onNotify,
}) {
  const [notes, setNotes] = useState([])
  const [activeNote, setActiveNote] = useState(null)
  const [search, setSearch] = useState('')
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [tagsText, setTagsText] = useState('')
  const [editorMode, setEditorMode] = useState('split')
  const [saveState, setSaveState] = useState('saved')
  const [generatingQuiz, setGeneratingQuiz] = useState(false)

  const saveTimerRef = useRef(null)
  const textareaRef = useRef(null)

  const loadNotes = async (q = search) => {
    const data = await api.getNotes({
      courseId: selectedCourseId || undefined,
      q: q.trim() || undefined,
    })
    setNotes(data)
    return data
  }

  useEffect(() => {
    loadNotes().then((list) => {
      if (initialNoteId) {
        const match = list.find((n) => n.id === initialNoteId)
        if (match) selectNote(match)
        onClearInitial?.()
      } else if (!activeNote && list.length > 0) {
        selectNote(list[0])
      } else if (activeNote && !list.some((n) => n.id === activeNote.id)) {
        if (list.length > 0) selectNote(list[0])
        else setActiveNote(null)
      }
    }).catch(() => {})
    return () => clearTimeout(saveTimerRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCourseId, initialNoteId])

  useEffect(() => {
    const t = setTimeout(() => {
      loadNotes(search).catch(() => {})
    }, 180)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  const selectNote = (note) => {
    clearTimeout(saveTimerRef.current)
    setActiveNote(note)
    setTitle(note.title)
    setContent(note.content)
    setTagsText((note.tags || []).join(', '))
    setSaveState('saved')
  }

  const persist = async (noteId, nextTitle, nextContent, nextTagsText) => {
    setSaveState('saving')
    try {
      const tags = nextTagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
      const updated = await api.updateNote(noteId, {
        title: nextTitle || 'Untitled Study Note',
        content: nextContent,
        tags,
      })
      setActiveNote(updated)
      setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)))
      setSaveState('saved')
    } catch (err) {
      setSaveState('error')
      onNotify?.(err.message)
    }
  }

  const scheduleSave = (nextTitle, nextContent, nextTagsText) => {
    if (!activeNote) return
    setSaveState('editing')
    clearTimeout(saveTimerRef.current)
    const id = activeNote.id
    saveTimerRef.current = setTimeout(() => {
      persist(id, nextTitle, nextContent, nextTagsText)
    }, 550)
  }

  const handleCreateNote = async () => {
    const targetCourseId = selectedCourseId || courses[0]?.id
    if (!targetCourseId) {
      onNotify?.('Create a course first before adding notes')
      return
    }
    const created = await api.createNote({
      courseId: targetCourseId,
      title: 'New Study Note',
      content: '## Key Takeaways\n\n- ',
      tags: ['study'],
    })
    setNotes((prev) => [created, ...prev])
    selectNote(created)
    onRefreshGlobal?.()
    onNotify?.('Created new study note')
  }

  const handleTogglePin = async () => {
    if (!activeNote) return
    const updated = await api.updateNote(activeNote.id, { pinned: !activeNote.pinned })
    setActiveNote(updated)
    setNotes((prev) =>
      prev
        .map((n) => (n.id === updated.id ? updated : n))
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt))
    )
    onNotify?.(updated.pinned ? 'Pinned note to top' : 'Unpinned note')
  }

  const handleDeleteNote = async () => {
    if (!activeNote) return
    if (!window.confirm(`Delete note "${activeNote.title}"?`)) return
    await api.deleteNote(activeNote.id)
    const remaining = notes.filter((n) => n.id !== activeNote.id)
    setNotes(remaining)
    if (remaining.length > 0) selectNote(remaining[0])
    else setActiveNote(null)
    onRefreshGlobal?.()
    onNotify?.('Deleted study note')
  }

  const insertFormat = (prefix, suffix = '') => {
    const el = textareaRef.current
    if (!el) return
    const start = el.selectionStart
    const end = el.selectionEnd
    const selected = content.slice(start, end)
    const next = `${content.slice(0, start)}${prefix}${selected}${suffix}${content.slice(end)}`
    setContent(next)
    scheduleSave(title, next, tagsText)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(start + prefix.length, start + prefix.length + selected.length)
    })
  }

  const handleGenerateQuizFromNote = async () => {
    if (!activeNote) return
    setGeneratingQuiz(true)
    try {
      await persist(activeNote.id, title, content, tagsText)
      const quiz = await api.generateQuiz({
        courseId: activeNote.courseId,
        sourceType: 'note',
        sourceId: activeNote.id,
        title: `Quiz: ${title}`,
        count: 5,
      })
      onRefreshGlobal?.()
      onNotify?.(`Generated ${quiz.questions.length}-question quiz from note`)
      onOpenQuiz?.(quiz.id)
    } catch (err) {
      onNotify?.(err.message)
    } finally {
      setGeneratingQuiz(false)
    }
  }

  const courseNameMap = Object.fromEntries(courses.map((c) => [c.id, c.title]))

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Notes Studio</h1>
          <p className="page-subtitle">
            Structured Markdown notes linked to your videos and readings. Click any timestamp badge to jump straight back to that moment in the lecture.
          </p>
        </div>
        <div className="header-actions">
          <button id="btn-new-note" type="button" className="btn btn-primary" onClick={handleCreateNote}>
            <Plus size={16} /> New Note
          </button>
        </div>
      </header>

      <div className="notes-split">
        {/* Notes Sidebar List */}
        <div className="notes-list-pane">
          <div style={{ position: 'relative' }}>
            <Search
              size={15}
              style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--ink-muted)' }}
            />
            <input
              id="notes-search-input"
              className="input"
              style={{ paddingLeft: 34 }}
              placeholder="Filter notes by title, text, or tag…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          {notes.length === 0 ? (
            <div className="surface-card empty-state" style={{ padding: 28 }}>
              <NotebookPen size={28} style={{ color: 'var(--ink-muted)' }} />
              <p style={{ fontSize: 13.5 }}>No notes found. Start a new study note.</p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, overflowY: 'auto', maxHeight: 'calc(100vh - 240px)' }}>
              {notes.map((note) => (
                <button
                  key={note.id}
                  type="button"
                  className={`note-list-item ${activeNote?.id === note.id ? 'active' : ''}`}
                  onClick={() => selectNote(note)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <strong style={{ fontSize: 14, color: 'var(--ink-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {note.title}
                    </strong>
                    {note.pinned && <Pin size={13} style={{ color: 'var(--accent-warm)', flexShrink: 0 }} />}
                  </div>

                  <p
                    style={{
                      fontSize: 12.5,
                      color: 'var(--ink-secondary)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                    }}
                  >
                    {note.content
                      .replace(/^#{1,6}\s+/gm, '')
                      .replace(/^\s*[-*]\s+/gm, '')
                      .replace(/(\*\*|\*|`|>|\[|\]|\([^)]+\))/g, '')
                      .replace(/\s+/g, ' ')
                      .trim() || 'Empty note'}
                  </p>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
                    <span className="badge" style={{ fontSize: 11 }}>
                      {courseNameMap[note.courseId] || 'Course'}
                    </span>
                    {note.videoId && (
                      <span className="badge badge-warm" style={{ fontSize: 10.5 }}>
                        <Film size={10} /> Video
                      </span>
                    )}
                    {note.documentId && (
                      <span className="badge badge-sage" style={{ fontSize: 10.5 }}>
                        <FileText size={10} /> Doc
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Note Editor + Preview */}
        {activeNote ? (
          <div className="surface-card note-editor-pane">
            <div className="editor-toolbar">
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <button type="button" className="btn btn-icon btn-ghost" onClick={() => insertFormat('## ')} title="Heading">
                  <Heading2 size={15} />
                </button>
                <button type="button" className="btn btn-icon btn-ghost" onClick={() => insertFormat('**', '**')} title="Bold">
                  <Bold size={15} />
                </button>
                <button type="button" className="btn btn-icon btn-ghost" onClick={() => insertFormat('*', '*')} title="Italic">
                  <Italic size={15} />
                </button>
                <button type="button" className="btn btn-icon btn-ghost" onClick={() => insertFormat('- ')} title="Bullet List">
                  <List size={15} />
                </button>
                <button type="button" className="btn btn-icon btn-ghost" onClick={() => insertFormat('> ')} title="Quote">
                  <Quote size={15} />
                </button>
                <button type="button" className="btn btn-icon btn-ghost" onClick={() => insertFormat('`', '`')} title="Code">
                  <Code size={15} />
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span className="badge" style={{ fontSize: 11.5 }}>
                  {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? (
                    <>
                      <Check size={12} /> Saved
                    </>
                  ) : (
                    'Editing'
                  )}
                </span>

                <div className="tab-bar">
                  <button type="button" className={`tab-btn ${editorMode === 'write' ? 'active' : ''}`} onClick={() => setEditorMode('write')}>
                    <PenLine size={12} /> Write
                  </button>
                  <button type="button" className={`tab-btn ${editorMode === 'split' ? 'active' : ''}`} onClick={() => setEditorMode('split')}>
                    <Columns2 size={12} /> Split
                  </button>
                  <button type="button" className={`tab-btn ${editorMode === 'preview' ? 'active' : ''}`} onClick={() => setEditorMode('preview')}>
                    <Eye size={12} /> Preview
                  </button>
                </div>

                <button
                  type="button"
                  className={`btn btn-icon ${activeNote.pinned ? 'btn-warm' : 'btn-ghost'}`}
                  onClick={handleTogglePin}
                  title={activeNote.pinned ? 'Unpin note' : 'Pin note'}
                >
                  <Pin size={14} />
                </button>

                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={handleGenerateQuizFromNote}
                  disabled={generatingQuiz || content.trim().length < 50}
                  title="Generate a study quiz from this note"
                >
                  <Sparkles size={13} /> {generatingQuiz ? 'Generating…' : 'Quiz'}
                </button>

                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={() => downloadNoteAsMarkdown({ ...activeNote, title, content })}
                  title="Download Markdown file"
                >
                  <Download size={13} /> .md
                </button>

                <button type="button" className="btn btn-icon btn-danger-ghost" onClick={handleDeleteNote} title="Delete note">
                  <Trash2 size={15} />
                </button>
              </div>
            </div>

            <div style={{ padding: '16px 22px 12px', borderBottom: '1px solid var(--border-hairline)', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input
                id="note-title-input"
                className="input serif"
                style={{ fontSize: 22, fontWeight: 600, border: 'none', padding: '2px 0', boxShadow: 'none' }}
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value)
                  scheduleSave(e.target.value, content, tagsText)
                }}
                placeholder="Note title…"
              />

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <input
                  className="input"
                  style={{ maxWidth: 320, padding: '6px 10px', fontSize: 12.5 }}
                  value={tagsText}
                  onChange={(e) => {
                    setTagsText(e.target.value)
                    scheduleSave(title, content, e.target.value)
                  }}
                  placeholder="Tags (comma-separated, e.g. exam, chapter-2)"
                />
                {activeNote.videoId && (
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={() => onJumpToVideo?.(activeNote.videoId, activeNote.timestampSeconds || 0)}
                  >
                    <Film size={13} /> Open Linked Video
                  </button>
                )}
              </div>
            </div>

            <div
              style={{
                flex: 1,
                display: 'grid',
                gridTemplateColumns: editorMode === 'split' ? '1fr 1fr' : '1fr',
                minHeight: 420,
              }}
            >
              {(editorMode === 'write' || editorMode === 'split') && (
                <textarea
                  ref={textareaRef}
                  id="note-content-textarea"
                  className="textarea"
                  style={{
                    border: 'none',
                    borderRight: editorMode === 'split' ? '1px solid var(--border-hairline)' : 'none',
                    borderRadius: 0,
                    padding: '20px 22px',
                    minHeight: 420,
                    fontSize: 14.5,
                    boxShadow: 'none',
                  }}
                  value={content}
                  onChange={(e) => {
                    setContent(e.target.value)
                    scheduleSave(title, e.target.value, tagsText)
                  }}
                  placeholder="Write your study notes in Markdown… Include [00:12] video timestamps or blockquotes."
                />
              )}

              {(editorMode === 'preview' || editorMode === 'split') && (
                <MarkdownRenderer
                  content={content}
                  onSeekTimestamp={(seconds) => {
                    if (activeNote.videoId) {
                      onJumpToVideo?.(activeNote.videoId, seconds)
                    } else {
                      onNotify?.(`Timestamp ${seconds}s — link this note to a video to jump directly`)
                    }
                  }}
                />
              )}
            </div>
          </div>
        ) : (
          <div className="surface-card empty-state">
            <NotebookPen size={36} style={{ color: 'var(--accent-primary)' }} />
            <h3>Select or create a study note</h3>
            <button type="button" className="btn btn-primary" onClick={handleCreateNote}>
              <Plus size={15} /> Create Note
            </button>
          </div>
        )}
      </div>
    </section>
  )
}
