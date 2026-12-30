import { useEffect, useState } from 'react'
import { BookOpen, FileText, Film, HelpCircle, NotebookPen, Search, X } from 'lucide-react'
import { api } from '../api.js'

export default function GlobalSearchModal({ open, onClose, onSelectResult }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState({ courses: [], videos: [], documents: [], notes: [], quizzes: [] })
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    const timer = setTimeout(async () => {
      if (!query.trim()) {
        setResults({ courses: [], videos: [], documents: [], notes: [], quizzes: [] })
        return
      }
      setLoading(true)
      try {
        const data = await api.search(query.trim())
        setResults(data)
      } finally {
        setLoading(false)
      }
    }, 180)
    return () => clearTimeout(timer)
  }, [query, open])

  if (!open) return null

  const totalCount =
    results.courses.length +
    results.videos.length +
    results.documents.length +
    results.notes.length +
    results.quizzes.length

  const sections = [
    { key: 'courses', label: 'Courses', icon: BookOpen, items: results.courses },
    { key: 'videos', label: 'Videos & Transcripts', icon: Film, items: results.videos },
    { key: 'documents', label: 'Documents', icon: FileText, items: results.documents },
    { key: 'notes', label: 'Study Notes', icon: NotebookPen, items: results.notes },
    { key: 'quizzes', label: 'Quizzes', icon: HelpCircle, items: results.quizzes },
  ]

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Global search">
      <div className="modal-panel" style={{ maxWidth: 640, padding: 0, overflow: 'hidden' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px', borderBottom: '1px solid var(--border-hairline)' }}>
          <Search size={18} style={{ color: 'var(--ink-muted)' }} />
          <input
            autoFocus
            className="input"
            style={{ border: 'none', boxShadow: 'none', padding: '4px 0', fontSize: 15 }}
            placeholder="Search courses, video transcripts, document text, notes, and quizzes…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close search">
            <X size={18} />
          </button>
        </div>

        <div style={{ maxHeight: 460, overflowY: 'auto', padding: 14 }}>
          {!query.trim() ? (
            <div style={{ padding: '28px 16px', textAlign: 'center', color: 'var(--ink-muted)', fontSize: 13.5 }}>
              Type a keyword like <strong>gradient</strong>, <strong>Raft</strong>, or <strong>quorum</strong> to search across every video transcript, extracted PDF/document, note, and quiz.
            </div>
          ) : loading ? (
            <div style={{ padding: '28px 16px', textAlign: 'center', color: 'var(--ink-muted)' }}>Searching library…</div>
          ) : totalCount === 0 ? (
            <div style={{ padding: '28px 16px', textAlign: 'center', color: 'var(--ink-muted)' }}>
              No matches found for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {sections
                .filter((s) => s.items.length > 0)
                .map(({ key, label, icon: Icon, items }) => (
                  <div key={key}>
                    <div className="nav-section-label">{label}</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {items.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className="nav-item"
                          style={{ padding: '10px 12px', border: '1px solid transparent' }}
                          onClick={() => {
                            onSelectResult(key, item)
                            onClose()
                          }}
                        >
                          <div className="nav-item-left" style={{ alignItems: 'flex-start' }}>
                            <Icon size={16} style={{ marginTop: 2, color: 'var(--accent-primary)', flexShrink: 0 }} />
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>{item.title}</div>
                              {(item.description || item.summary || item.content) && (
                                <div
                                  style={{
                                    fontSize: 12.5,
                                    color: 'var(--ink-muted)',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                    maxWidth: 500,
                                  }}
                                >
                                  {item.description || item.summary || item.content}
                                </div>
                              )}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
