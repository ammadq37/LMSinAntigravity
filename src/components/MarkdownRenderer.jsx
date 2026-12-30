import { Play } from 'lucide-react'
import { parseTimestampToSeconds } from '../api.js'

function renderInline(text, onSeekTimestamp, keyPrefix) {
  const pattern = /(\[\d{1,2}:\d{2}(?::\d{2})?\]|\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g
  const parts = text.split(pattern)

  return parts.map((part, idx) => {
    const key = `${keyPrefix}-${idx}`
    if (/^\[\d{1,2}:\d{2}(?::\d{2})?\]$/.test(part)) {
      const label = part.slice(1, -1)
      const seconds = parseTimestampToSeconds(label)
      return (
        <button
          key={key}
          type="button"
          className="timestamp-chip"
          onClick={() => onSeekTimestamp?.(seconds)}
          title={`Jump video to ${label}`}
        >
          <Play size={10} />
          {label}
        </button>
      )
    }
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={key}>{part.slice(2, -2)}</strong>
    }
    if (part.startsWith('*') && part.endsWith('*')) {
      return <em key={key}>{part.slice(1, -1)}</em>
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return <code key={key}>{part.slice(1, -1)}</code>
    }
    return <span key={key}>{part}</span>
  })
}

export default function MarkdownRenderer({ content = '', onSeekTimestamp }) {
  const lines = content.replace(/\r\n/g, '\n').split('\n')
  const elements = []
  let listItems = []
  let keyCounter = 0

  const flushList = () => {
    if (listItems.length > 0) {
      elements.push(
        <ul key={`list-${keyCounter++}`} style={{ margin: '8px 0 12px', paddingLeft: 22 }}>
          {listItems}
        </ul>
      )
      listItems = []
    }
  }

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) {
      flushList()
      continue
    }

    const imgMatch = line.match(/^!\[([^\]]*)\]\(([^)]+)\)$/)
    if (imgMatch) {
      flushList()
      elements.push(
        <figure key={`fig-${keyCounter++}`} style={{ margin: '12px 0' }}>
          <img src={imgMatch[2]} alt={imgMatch[1] || 'Captured lecture frame'} />
          {imgMatch[1] && (
            <figcaption style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 4 }}>
              {imgMatch[1]}
            </figcaption>
          )}
        </figure>
      )
      continue
    }

    if (line.startsWith('### ')) {
      flushList()
      elements.push(<h3 key={`h3-${keyCounter++}`}>{renderInline(line.slice(4), onSeekTimestamp, keyCounter)}</h3>)
    } else if (line.startsWith('## ')) {
      flushList()
      elements.push(<h2 key={`h2-${keyCounter++}`}>{renderInline(line.slice(3), onSeekTimestamp, keyCounter)}</h2>)
    } else if (line.startsWith('# ')) {
      flushList()
      elements.push(<h1 key={`h1-${keyCounter++}`}>{renderInline(line.slice(2), onSeekTimestamp, keyCounter)}</h1>)
    } else if (line.startsWith('> ')) {
      flushList()
      elements.push(
        <blockquote key={`bq-${keyCounter++}`}>{renderInline(line.slice(2), onSeekTimestamp, keyCounter)}</blockquote>
      )
    } else if (/^[-*]\s+/.test(line)) {
      listItems.push(
        <li key={`li-${keyCounter++}`} style={{ marginBottom: 4 }}>
          {renderInline(line.replace(/^[-*]\s+/, ''), onSeekTimestamp, keyCounter)}
        </li>
      )
    } else {
      flushList()
      elements.push(
        <p key={`p-${keyCounter++}`} style={{ marginBottom: 10 }}>
          {renderInline(line, onSeekTimestamp, keyCounter)}
        </p>
      )
    }
  }
  flushList()

  if (elements.length === 0) {
    return <p style={{ color: 'var(--ink-muted)', fontStyle: 'italic' }}>Start writing your study notes…</p>
  }

  return <div className="markdown-preview">{elements}</div>
}
