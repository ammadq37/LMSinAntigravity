import { useEffect, useRef, useState } from 'react'
import { Camera, Check, Clock, Download, Eye, PenLine, Plus, Sparkles } from 'lucide-react'
import { api, downloadNoteAsMarkdown, formatTime } from '../api.js'
import MarkdownRenderer from './MarkdownRenderer.jsx'

export default function SideNotesDrawer({
  courseId,
  videoId = null,
  documentId = null,
  contextTitle = '',
  getCurrentTimestamp,
  onCaptureFrame,
  onSeekTimestamp,
  pendingInsert,
  onConsumePendingInsert,
  onGenerateQuizFromNote,
  onNotify,
}) {
  const [notes, setNotes] = useState([])
  const [activeNote, setActiveNote] = useState(null)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [mode, setMode] = useState('write')
  const [saveState, setSaveState] = useState('saved')
  const [capturing, setCapturing] = useState(false)
  const saveTimerRef = useRef(null)

  const loadNotes = async () => {
    if (!courseId) return
    const params = { courseId }
    if (videoId) params.videoId = videoId
    if (documentId) params.documentId = documentId
    const data = await api.getNotes(params)
    setNotes(data)
    if (data.length > 0) {
      setActiveNote(data[0])
      setTitle(data[0].title)
      setContent(data[0].content)
    } else {
      setActiveNote(null)
      setTitle(contextTitle ? `Notes: ${contextTitle}` : 'Study Notes')
      setContent('')
    }
  }

  useEffect(() => {
    loadNotes().catch(() => {})
    return () => clearTimeout(saveTimerRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId, videoId, documentId])

  useEffect(() => {
    if (!pendingInsert) return
    appendToNote(pendingInsert)
    onConsumePendingInsert?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingInsert])

  const persistNote = async (nextTitle, nextContent, existing = activeNote) => {
    if (!courseId) return null
    setSaveState('saving')
    try {
      if (existing) {
        const updated = await api.updateNote(existing.id, {
          title: nextTitle || 'Untitled Study Note',
          content: nextContent,
        })
        setActiveNote(updated)
        setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)))
        setSaveState('saved')
        return updated
      }
      const created = await api.createNote({
        courseId,
        videoId,
        documentId,
        title: nextTitle || (contextTitle ? `Notes: ${contextTitle}` : 'Study Notes'),
        content: nextContent,
        tags: videoId ? ['video-notes'] : documentId ? ['reading-notes'] : [],
        timestampSeconds: videoId && getCurrentTimestamp ? Math.floor(getCurrentTimestamp()) : null,
      })
      setActiveNote(created)
      setNotes((prev) => [created, ...prev])
      setSaveState('saved')
      return created
    } catch (err) {
      setSaveState('error')
      onNotify?.(err.message)
      return null
    }
  }

  const scheduleSave = (nextTitle, nextContent) => {
    setSaveState('dirty')
    clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(() => {
      persistNote(nextTitle, nextContent)
    }, 650)
  }

  const handleTitleChange = (val) => {
    setTitle(val)
    scheduleSave(val, content)
  }

  const handleContentChange = (val) => {
    setContent(val)
    scheduleSave(title, val)
  }

  const appendToNote = (snippet) => {
    const nextContent = content ? `${content.trimEnd()}\n\n${snippet}\n` : `${snippet}\n`
    setContent(nextContent)
    setMode('write')
    persistNote(title, nextContent)
  }

  const handleInsertTimestamp = () => {
    if (!getCurrentTimestamp) return
    const sec = getCurrentTimestamp()
    const tag = `[${formatTime(sec)}]`
    appendToNote(`- ${tag} `)
    onNotify?.(`Inserted timestamp ${tag}`)
  }

  const handleCapture = async () => {
    if (!onCaptureFrame || capturing) return
    setCapturing(true)
    try {
      const result = await onCaptureFrame()
      if (result?.url) {
        const ts = result.timestampLabel ? ` at ${result.timestampLabel}` : ''
        const pin = result.timestampLabel ? `[${result.timestampLabel}] ` : ''
        appendToNote(`${pin}![Captured frame${ts}](${result.url})`)
        onNotify?.('Captured video frame into note')
      }
    } catch (err) {
      onNotify?.(err.message || 'Could not capture video frame')
    } finally {
      setCapturing(false)
    }
  }

  const handleCreateNew = async () => {
    const created = await api.createNote({
      courseId,
      videoId,
      documentId,
      title: `${contextTitle ? `${contextTitle} — ` : ''}Note #${notes.length + 1}`,
      content: '',
      tags: videoId ? ['video-notes'] : documentId ? ['reading-notes'] : [],
    })
    setNotes((prev) => [created, ...prev])
    setActiveNote(created)
    setTitle(created.title)
    setContent('')
    setMode('write')
  }

  return (
    <aside className="surface-card side-notes-drawer" aria-label="Study Notes Drawer">
      <div className="editor-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <strong style={{ fontSize: 13.5 }}>Study Notes</strong>
          <span className="badge" style={{ fontSize: 11 }}>
            {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? (
              <>
                <Check size={11} /> Saved
              </>
            ) : (
              'Editing'
            )}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className={`btn btn-sm ${mode === 'write' ? 'btn-secondary' : 'btn-ghost'}`}
            onClick={() => setMode('write')}
            title="Write Markdown"
          >
            <PenLine size={13} /> Write
          </button>
          <button
            type="button"
            className={`btn btn-sm ${mode === 'preview' ? 'btn-secondary' : 'btn-ghost'}`}
            onClick={() => setMode('preview')}
            title="Preview with clickable timestamps"
          >
            <Eye size={13} /> Preview
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={handleCreateNew} title="New linked note">
            <Plus size={14} />
          </button>
        </div>
      </div>

      {notes.length > 1 && (
        <div style={{ padding: '8px 14px', borderBottom: '1px solid var(--border-hairline)', background: 'var(--bg-surface)' }}>
          <select
            className="select"
            style={{ padding: '6px 10px', fontSize: 12.5 }}
            value={activeNote?.id || ''}
            onChange={(e) => {
              const found = notes.find((n) => n.id === e.target.value)
              if (found) {
                setActiveNote(found)
                setTitle(found.title)
                setContent(found.content)
              }
            }}
          >
            {notes.map((n) => (
              <option key={n.id} value={n.id}>
                {n.title}
              </option>
            ))}
          </select>
        </div>
      )}

      <div style={{ padding: '12px 14px 8px', borderBottom: '1px solid var(--border-hairline)', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <input
          className="input"
          style={{ padding: '8px 10px', fontWeight: 600, fontSize: 14 }}
          value={title}
          onChange={(e) => handleTitleChange(e.target.value)}
          placeholder="Note title..."
          aria-label="Study note title"
        />

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {videoId && (
            <>
              <button type="button" className="btn btn-sm btn-secondary" onClick={handleInsertTimestamp}>
                <Clock size={13} /> Pin Timestamp
              </button>
              <button type="button" className="btn btn-sm btn-secondary" onClick={handleCapture} disabled={capturing}>
                <Camera size={13} /> {capturing ? 'Capturing…' : 'Capture Frame'}
              </button>
            </>
          )}
          {activeNote && onGenerateQuizFromNote && content.trim().length >= 50 && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => onGenerateQuizFromNote(activeNote)}
            >
              <Sparkles size={13} /> Quiz from Note
            </button>
          )}
          {activeNote && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => downloadNoteAsMarkdown({ ...activeNote, title, content })}
              title="Export note as Markdown"
            >
              <Download size={13} /> .md
            </button>
          )}
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 260, overflowY: 'auto' }}>
        {mode === 'write' ? (
          <textarea
            className="textarea"
            style={{
              border: 'none',
              borderRadius: 0,
              minHeight: 340,
              height: '100%',
              padding: '14px 16px',
              fontSize: 14,
              fontFamily: 'var(--font-sans)',
              boxShadow: 'none',
            }}
            value={content}
            onChange={(e) => handleContentChange(e.target.value)}
            placeholder={
              videoId
                ? 'Take timestamped notes in Markdown… Use "Pin Timestamp" to add clickable [00:12] jumps or "Capture Frame" to snapshot slides.'
                : 'Take reading notes in Markdown… Highlight any passage in the document to quote it directly here.'
            }
            aria-label="Study note Markdown content"
          />
        ) : (
          <MarkdownRenderer content={content} onSeekTimestamp={onSeekTimestamp} />
        )}
      </div>
    </aside>
  )
}
