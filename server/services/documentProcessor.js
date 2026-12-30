import fs from 'node:fs/promises'
import path from 'node:path'
import mammoth from 'mammoth'
import { marked } from 'marked'
import { PDFParse } from 'pdf-parse'

const STOP_WORDS = new Set([
  'about', 'above', 'after', 'again', 'against', 'all', 'also', 'although', 'among', 'and',
  'another', 'any', 'are', 'around', 'because', 'been', 'before', 'being', 'below', 'between',
  'both', 'but', 'can', 'cannot', 'could', 'did', 'does', 'doing', 'done', 'down', 'during',
  'each', 'either', 'else', 'even', 'every', 'few', 'first', 'for', 'from', 'further', 'get',
  'given', 'had', 'has', 'have', 'having', 'here', 'hers', 'herself', 'him', 'himself', 'his',
  'how', 'however', 'into', 'its', 'itself', 'just', 'keep', 'know', 'large', 'less', 'like',
  'made', 'make', 'many', 'may', 'might', 'more', 'most', 'much', 'must', 'need', 'neither',
  'never', 'new', 'next', 'not', 'now', 'often', 'one', 'only', 'other', 'others', 'our',
  'ours', 'out', 'over', 'own', 'part', 'per', 'rather', 'same', 'second', 'see', 'several',
  'shall', 'she', 'should', 'since', 'small', 'some', 'such', 'take', 'than', 'that', 'the',
  'their', 'theirs', 'them', 'themselves', 'then', 'there', 'therefore', 'these', 'they',
  'this', 'those', 'though', 'three', 'through', 'thus', 'time', 'two', 'under', 'until',
  'upon', 'use', 'used', 'using', 'very', 'via', 'was', 'way', 'well', 'were', 'what', 'when',
  'where', 'whether', 'which', 'while', 'who', 'whom', 'whose', 'why', 'will', 'with',
  'within', 'without', 'would', 'your', 'yours',
])

function escapeHtml(value = '') {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function decodeHtmlEntities(value = '') {
  return value
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
}

export function stripMarkdownFormatting(text = '') {
  return text
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(\*\*|__|\*|_|`)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function slugifyHeading(text, index) {
  const base = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 48)
  return `sec-${index}-${base || 'section'}`
}

export function extractKeywords(text, headings = [], limit = 10) {
  const clean = stripMarkdownFormatting(text).replace(/[^a-zA-Z0-9\s-]/g, ' ')
  const tokens = clean.split(/\s+/).filter(Boolean)
  const scores = new Map()

  const headingWords = new Set(
    headings
      .map((h) => h.title.toLowerCase())
      .join(' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !STOP_WORDS.has(w))
  )

  for (let i = 0; i < tokens.length; i++) {
    const raw = tokens[i]
    const word = raw.toLowerCase()
    if (word.length < 4 || STOP_WORDS.has(word) || /^\d+$/.test(word)) continue

    const isProper = /^[A-Z][a-z]{2,}/.test(raw) || /^[A-Z]{2,}$/.test(raw)
    const boost = (headingWords.has(word) ? 2.5 : 1) * (isProper ? 1.35 : 1)
    scores.set(word, (scores.get(word) || 0) + boost)

    if (i + 1 < tokens.length) {
      const nextRaw = tokens[i + 1]
      const nextWord = nextRaw.toLowerCase()
      if (nextWord.length >= 4 && !STOP_WORDS.has(nextWord) && !/^\d+$/.test(nextWord)) {
        const bigram = `${word} ${nextWord}`
        scores.set(bigram, (scores.get(bigram) || 0) + 1.6 * boost)
      }
    }
  }

  const ranked = [...scores.entries()]
    .filter(([term, score]) => score >= 1.5 && term.length >= 4)
    .sort((a, b) => b[1] - a[1])

  const selected = []
  const selectedLower = []
  for (const [term] of ranked) {
    if (selected.length >= limit) break
    const termWords = term.split(' ')
    const isRedundant = selectedLower.some(
      (existing) =>
        existing.includes(term) ||
        term.includes(existing) ||
        termWords.some((w) => existing.split(' ').includes(w))
    )
    if (!isRedundant) {
      selectedLower.push(term)
      selected.push(
        termWords
          .map((w) => (w.length <= 3 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
          .join(' ')
      )
    }
  }

  return selected
}

export function extractSummary(text, keywords = []) {
  const sentences = stripMarkdownFormatting(text)
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 45 && s.length <= 320)

  if (sentences.length === 0) {
    return stripMarkdownFormatting(text).slice(0, 280)
  }

  const keywordLower = keywords.map((k) => k.toLowerCase())

  const scored = sentences.map((sentence, idx) => {
    const lower = sentence.toLowerCase()
    let score = 0
    for (const kw of keywordLower) {
      if (lower.includes(kw)) score += 2
    }
    if (idx < 3) score += 1.5
    if (/\b(is a|refers to|defined as|enables|ensures|provides|key|primary)\b/i.test(sentence)) {
      score += 1.2
    }
    return { sentence, idx, score }
  })

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .sort((a, b) => a.idx - b.idx)
    .map((item) => item.sentence)
    .join(' ')
}

function attachHeadingIdsAndOutline(html) {
  const outline = []
  let idx = 0
  const updatedHtml = html.replace(
    /<h([1-4])([^>]*)>([\s\S]*?)<\/h\1>/gi,
    (match, levelStr, attrs, inner) => {
      const plainTitle = decodeHtmlEntities(inner.replace(/<[^>]+>/g, '').trim())
      if (!plainTitle) return match
      const id = slugifyHeading(plainTitle, idx++)
      outline.push({
        id,
        level: Number(levelStr),
        title: plainTitle,
      })
      const cleanAttrs = attrs.replace(/\sid="[^"]*"/i, '')
      return `<h${levelStr}${cleanAttrs} id="${id}">${inner}</h${levelStr}>`
    }
  )
  return { renderedHtml: updatedHtml, outline }
}

function plainTextToStructuredHtml(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const blocks = []
  let paragraph = []

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push(`<p>${escapeHtml(paragraph.join(' '))}</p>`)
      paragraph = []
    }
  }

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) {
      flushParagraph()
      continue
    }

    const isNumberedHeading = /^(\d+(\.\d+)*\.?\s+)[A-Z][^\n]{2,85}$/.test(line) && !/[.!?]$/.test(line)
    const isShortTitle =
      line.length >= 4 &&
      line.length <= 72 &&
      !/[.!?,;:]$/.test(line) &&
      paragraph.length === 0 &&
      (/^[A-Z][A-Z0-9\s:&-]{3,}$/.test(line) || /^(Chapter|Section|Module|Part|Unit)\b/i.test(line))

    if (isNumberedHeading || isShortTitle) {
      flushParagraph()
      blocks.push(`<h2>${escapeHtml(line)}</h2>`)
    } else if (/^[-•*]\s+/.test(line)) {
      flushParagraph()
      blocks.push(`<p class="doc-bullet">${escapeHtml(line)}</p>`)
    } else {
      paragraph.push(line)
    }
  }
  flushParagraph()

  return attachHeadingIdsAndOutline(blocks.join('\n'))
}

export async function processDocumentFile(filePath, originalName) {
  const ext = path.extname(originalName).toLowerCase().replace('.', '') || 'txt'
  const buffer = await fs.readFile(filePath)
  let extractedText = ''
  let renderedHtml = ''
  let outline = []
  let pageCount = 1

  if (ext === 'pdf') {
    const parser = new PDFParse({ data: buffer })
    try {
      const textResult = await parser.getText()
      extractedText = (textResult?.text || '').trim()
      pageCount = textResult?.total || textResult?.pages?.length || 1
      if (!extractedText) {
        extractedText = 'No selectable text was found in this PDF. You can still view the original PDF file directly.'
      }
      const structured = plainTextToStructuredHtml(extractedText)
      renderedHtml = structured.renderedHtml
      outline = structured.outline
    } finally {
      await parser.destroy().catch(() => {})
    }
  } else if (ext === 'docx') {
    const [htmlResult, rawResult] = await Promise.all([
      mammoth.convertToHtml({ buffer }),
      mammoth.extractRawText({ buffer }),
    ])
    extractedText = (rawResult.value || '').trim()
    const structured = attachHeadingIdsAndOutline(htmlResult.value || `<p>${escapeHtml(extractedText)}</p>`)
    renderedHtml = structured.renderedHtml
    outline = structured.outline
    const words = extractedText.split(/\s+/).filter(Boolean).length
    pageCount = Math.max(1, Math.ceil(words / 350))
  } else if (ext === 'md' || ext === 'markdown') {
    extractedText = buffer.toString('utf8').trim()
    const rawHtml = await marked.parse(extractedText, { gfm: true, breaks: false })
    const structured = attachHeadingIdsAndOutline(rawHtml)
    renderedHtml = structured.renderedHtml
    outline = structured.outline
    const words = extractedText.split(/\s+/).filter(Boolean).length
    pageCount = Math.max(1, Math.ceil(words / 350))
  } else {
    extractedText = buffer.toString('utf8').trim()
    const structured = plainTextToStructuredHtml(extractedText)
    renderedHtml = structured.renderedHtml
    outline = structured.outline
    const words = extractedText.split(/\s+/).filter(Boolean).length
    pageCount = Math.max(1, Math.ceil(words / 350))
  }

  const plainForStats = extractedText.replace(/[#*`>_~[\]()]/g, ' ')
  const wordCount = plainForStats.split(/\s+/).filter(Boolean).length
  const readingMinutes = Math.max(1, Math.ceil(wordCount / 220))
  const keywords = extractKeywords(plainForStats, outline)
  const summary = extractSummary(plainForStats, keywords)

  return {
    fileType: ext,
    pageCount,
    wordCount,
    readingMinutes,
    extractedText,
    renderedHtml,
    outline,
    keywords,
    summary,
  }
}
