import { marked } from 'marked'

const STORAGE_KEY = 'athenaeum_lms_state_v1'
const IDB_NAME = 'athenaeum_lms_blobs_v1'
const IDB_STORE = 'files'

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

const objectUrlCache = new Map()

function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function openBlobDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null)
      return
    }
    const req = indexedDB.open(IDB_NAME, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function saveBlob(key, blob) {
  const db = await openBlobDb()
  if (!db) return
  await new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite')
    tx.objectStore(IDB_STORE).put(blob, key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

async function loadBlobUrl(key) {
  if (objectUrlCache.has(key)) return objectUrlCache.get(key)
  const db = await openBlobDb()
  if (!db) return ''
  const blob = await new Promise((resolve) => {
    const tx = db.transaction(IDB_STORE, 'readonly')
    const req = tx.objectStore(IDB_STORE).get(key)
    req.onsuccess = () => resolve(req.result || null)
    req.onerror = () => resolve(null)
  })
  if (!blob) return ''
  const url = URL.createObjectURL(blob)
  objectUrlCache.set(key, url)
  return url
}

async function deleteBlob(key) {
  const cached = objectUrlCache.get(key)
  if (cached) {
    URL.revokeObjectURL(cached)
    objectUrlCache.delete(key)
  }
  const db = await openBlobDb()
  if (!db) return
  await new Promise((resolve) => {
    const tx = db.transaction(IDB_STORE, 'readwrite')
    tx.objectStore(IDB_STORE).delete(key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => resolve()
  })
}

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

function stripMarkdown(text = '') {
  return text
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(\*\*|__|\*|_|`)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function attachHeadingIdsAndOutline(html) {
  const outline = []
  let idx = 0
  const renderedHtml = html.replace(/<h([1-4])([^>]*)>([\s\S]*?)<\/h\1>/gi, (m, lvl, attrs, inner) => {
    const title = decodeHtmlEntities(inner.replace(/<[^>]+>/g, '').trim())
    if (!title) return m
    const id = `sec-${idx++}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 42)}`
    outline.push({ id, level: Number(lvl), title })
    const cleanAttrs = attrs.replace(/\sid="[^"]*"/i, '')
    return `<h${lvl}${cleanAttrs} id="${id}">${inner}</h${lvl}>`
  })
  return { renderedHtml, outline }
}

function extractKeywords(text, headings = [], limit = 10) {
  const clean = stripMarkdown(text).replace(/[^a-zA-Z0-9\s-]/g, ' ')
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
      const nextWord = tokens[i + 1].toLowerCase()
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

function extractSummary(text, keywords = []) {
  const sentences = stripMarkdown(text)
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 45 && s.length <= 320)

  if (sentences.length === 0) return stripMarkdown(text).slice(0, 280)
  const kwLower = keywords.map((k) => k.toLowerCase())

  return sentences
    .map((sentence, idx) => {
      const lower = sentence.toLowerCase()
      let score = idx < 3 ? 1.5 : 0
      for (const kw of kwLower) {
        if (lower.includes(kw)) score += 2
      }
      if (/\b(is a|refers to|defined as|enables|ensures|provides|key|primary)\b/i.test(sentence)) score += 1.2
      return { sentence, idx, score }
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .sort((a, b) => a.idx - b.idx)
    .map((x) => x.sentence)
    .join(' ')
}

function parseSubtitles(content = '') {
  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim()
  if (!normalized) return []
  const cues = []
  const toSec = (raw) => {
    const parts = raw.trim().replace(',', '.').split(':').map(Number)
    if (parts.some((n) => Number.isNaN(n))) return null
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
    if (parts.length === 2) return parts[0] * 60 + parts[1]
    return null
  }
  for (const block of normalized.split(/\n{2,}/)) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean)
    if (!lines.length || lines[0].startsWith('WEBVTT') || lines[0].startsWith('NOTE')) continue
    const idx = lines.findIndex((l) => l.includes('-->'))
    if (idx === -1) continue
    const [sRaw, eRawFull] = lines[idx].split('-->')
    const start = toSec(sRaw)
    const end = toSec((eRawFull || '').trim().split(/\s+/)[0])
    if (start === null || end === null) continue
    const text = lines.slice(idx + 1).join(' ').replace(/<[^>]+>/g, '').trim()
    if (text) cues.push({ id: `cue-${cues.length}`, start: Number(start.toFixed(2)), end: Number(end.toFixed(2)), text })
  }
  return cues
}

function buildChaptersFromTranscript(cues = [], maxChapters = 6) {
  if (!cues.length) return []
  const step = Math.max(1, Math.ceil(cues.length / maxChapters))
  const chapters = []
  for (let i = 0; i < cues.length; i += step) {
    const snippet = cues[i].text.replace(/\s+/g, ' ').trim()
    chapters.push({
      id: `ch-${chapters.length}`,
      time: cues[i].start,
      title: snippet.length > 52 ? `${snippet.slice(0, 49)}...` : snippet,
    })
  }
  return chapters
}

function plainTextToHtml(text) {
  const blocks = []
  let para = []
  const flush = () => {
    if (para.length) {
      blocks.push(`<p>${escapeHtml(para.join(' '))}</p>`)
      para = []
    }
  }
  for (const rawLine of text.replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trim()
    if (!line) {
      flush()
      continue
    }
    if (/^(\d+(\.\d+)*\.?\s+)[A-Z][^\n]{2,85}$/.test(line) && !/[.!?]$/.test(line)) {
      flush()
      blocks.push(`<h2>${escapeHtml(line)}</h2>`)
    } else {
      para.push(line)
    }
  }
  flush()
  return attachHeadingIdsAndOutline(blocks.join('\n'))
}

function generateQuizQuestionsLocal({ text = '', title = 'Study Material', keywords = [], count = 6 }) {
  const sentences = stripMarkdown(text)
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 45 && s.length <= 280)

  const pool = [...new Set([...keywords, ...extractKeywords(text, [], 18)])]
  const pickDistractors = (answer, n = 3) => {
    const aLow = answer.toLowerCase()
    const out = []
    for (const item of pool) {
      const low = item.toLowerCase()
      if (low !== aLow && !low.includes(aLow) && !aLow.includes(low) && !out.some((u) => u.toLowerCase() === low)) {
        out.push(item)
      }
      if (out.length >= n) break
    }
    for (const fb of ['Sequential indexing', 'Stateless caching', 'Heuristic pruning', 'Linear normalization']) {
      if (out.length >= n) break
      if (fb.toLowerCase() !== aLow && !out.includes(fb)) out.push(fb)
    }
    return out.slice(0, n)
  }

  const shuffle = (arr, seed) => {
    const a = [...arr]
    for (let i = a.length - 1; i > 0; i--) {
      const j = (i * 7 + seed * 13 + 3) % (i + 1)
      ;[a[i], a[j]] = [a[j], a[i]]
    }
    return a
  }

  const questions = []
  const used = new Set()

  for (const term of pool) {
    if (questions.length >= Math.ceil(count * 0.6)) break
    const regex = new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')
    const sentence = sentences.find((s) => !used.has(s) && regex.test(s) && s.length >= 55)
    if (!sentence) continue
    const token = sentence.match(regex)?.[0] || term
    used.add(sentence)
    questions.push({
      id: uid(),
      questionType: 'mcq',
      prompt: `Complete the statement from "${title}": "${sentence.replace(regex, '________')}"`,
      options: shuffle([token, ...pickDistractors(token, 3)], questions.length + 1),
      correctAnswer: token,
      explanation: `Source: ${sentence}`,
      difficulty: 'medium',
    })
  }

  let makeFalse = false
  for (const sentence of sentences) {
    if (questions.length >= Math.max(count - 1, Math.ceil(count * 0.85))) break
    if (used.has(sentence)) continue
    const term = pool.find((t) => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(sentence))
    if (!term) continue
    used.add(sentence)
    if (makeFalse) {
      const swap = pickDistractors(term, 1)[0]
      questions.push({
        id: uid(),
        questionType: 'true_false',
        prompt: `True or False: ${sentence.replace(new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'), swap)}`,
        options: ['True', 'False'],
        correctAnswer: 'False',
        explanation: `False — the source states "${term}", not "${swap}": ${sentence}`,
        difficulty: 'easy',
      })
    } else {
      questions.push({
        id: uid(),
        questionType: 'true_false',
        prompt: `True or False: ${sentence}`,
        options: ['True', 'False'],
        correctAnswer: 'True',
        explanation: `Verified directly from "${title}": ${sentence}`,
        difficulty: 'easy',
      })
    }
    makeFalse = !makeFalse
  }

  for (const term of pool) {
    if (questions.length >= count) break
    const regex = new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')
    const sentence = sentences.find((s) => !used.has(s) && regex.test(s))
    if (!sentence) continue
    used.add(sentence)
    questions.push({
      id: uid(),
      questionType: 'short_answer',
      prompt: `According to "${title}", what key concept fills this summary? "${sentence.replace(regex, '________')}"`,
      options: [],
      correctAnswer: term,
      explanation: `Expected concept: ${term}. Context: ${sentence}`,
      difficulty: 'hard',
    })
  }

  return questions.slice(0, count)
}

const SAMPLE_DOC_ML = `# Foundations of Gradient Descent & Optimization

Optimization lies at the heart of modern machine learning. Whenever a model makes predictions, a loss function measures the discrepancy between predicted outputs and ground-truth labels. Training a model means finding parameters that minimize this loss across the training distribution while generalizing reliably to unseen data.

## 1. The Loss Landscape and Gradients

A loss surface maps every possible combination of model weights to a scalar error value. The gradient of the loss function is a vector of partial derivatives pointing in the direction of steepest ascent. By moving in the opposite direction of the gradient, an optimization algorithm steadily reduces prediction error.

Gradient Descent is an iterative optimization algorithm that updates model parameters proportionally to the negative gradient of the objective function. The step size is controlled by the learning rate, one of the most consequential hyperparameters in deep learning.

## 2. Batch, Stochastic, and Mini-Batch Variants

Choosing how many training examples to evaluate before each parameter update creates a fundamental trade-off between computational throughput and gradient variance:

- **Batch Gradient Descent** computes the exact gradient over the entire dataset before performing a single update. It produces smooth convergence trajectories but becomes prohibitively slow on large datasets.
- **Stochastic Gradient Descent (SGD)** updates parameters after inspecting a single training example. The resulting updates are noisy, yet this stochastic noise often helps parameters escape shallow saddle points.
- **Mini-Batch Gradient Descent** averages gradients over a small subset of examples (commonly 32 to 256). It exploits vectorized GPU matrix multiplication while preserving enough gradient noise to regularize learning.

## 3. Momentum and Adaptive Optimizers

Plain gradient descent oscillates inefficiently across steep ravines where curvature differs sharply across dimensions. Momentum introduces an exponentially decaying moving average of past gradients, acting like a heavy ball rolling downhill that dampens oscillations and accelerates along consistent slopes.

Adaptive optimizers such as Adam (Adaptive Moment Estimation) maintain both first-moment estimates (mean of gradients) and second-moment estimates (uncentered variance of gradients). Adam scales each parameter's effective learning rate inversely with the square root of its historical gradient magnitude, enabling reliable convergence on sparse or poorly scaled features.

## 4. Learning Rate Schedules and Regularization

A fixed learning rate rarely remains optimal throughout training. Cosine annealing and warmup schedules begin with small steps to stabilize early parameter initialization, ramp up to explore the loss basin quickly, and decay smoothly toward zero so the model settles into a wide, flat minimum.

Weight decay (L2 regularization) penalizes large parameter magnitudes, encouraging simpler decision boundaries that resist overfitting. Combined with early stopping and validation monitoring, disciplined optimization turns raw capacity into dependable generalization.`

const SAMPLE_DOC_SYS = `# Consensus and Fault Tolerance in Distributed Systems

Modern cloud infrastructure depends on clusters of independent machines collaborating over unreliable networks. Because packets can be delayed, duplicated, or dropped—and individual nodes can crash without warning—distributed systems rely on consensus protocols to maintain a consistent shared state.

## 1. The CAP Trade-off and Network Partitions

The CAP Theorem states that a distributed data store facing a network partition must choose between strong consistency and high availability. Because real-world networks inevitably experience partitions, system architects must decide whether partitioned nodes reject writes to protect linearizability or accept writes and reconcile divergence later.

Linearizability guarantees that every read operation observes the most recently completed write, making a replicated cluster behave externally like a single atomic machine. Eventual consistency relaxes this guarantee, allowing replicas to serve local reads with low latency while converging asynchronously in the background.

## 2. Leader Election and Replicated Logs

State Machine Replication keeps multiple nodes synchronized by feeding the exact same ordered sequence of deterministic commands into each replica. Raft is a consensus algorithm designed for understandability that decomposes consensus into leader election, log replication, and safety.

In Raft, every node operates in one of three roles: Leader, Follower, or Candidate. A leader accepts all client writes, appends them to its replicated log, and broadcasts AppendEntries heartbeats to followers. Once a majority quorum acknowledges an entry, the leader commits it and applies it to its local state machine.

## 3. Quorums and Split-Brain Prevention

Quorum intersection ensures that any two majorities in a cluster of size N overlap in at least one node. Because a candidate must collect votes from a strict majority to become leader, two competing leaders cannot be elected simultaneously within the same term, preventing split-brain data corruption.

## 4. Idempotency and Backpressure

At-least-once delivery is far easier to guarantee than exactly-once transport. Therefore, resilient distributed APIs design mutations to be idempotent using client-generated idempotency keys so retried requests never duplicate side effects. When downstream services saturate, backpressure signals upstream callers to shed or throttle load gracefully instead of cascading into cluster-wide outages.`

function createInitialState() {
  const now = new Date().toISOString()
  const mlStruct = attachHeadingIdsAndOutline(marked.parse(SAMPLE_DOC_ML, { gfm: true }))
  const mlKeywords = extractKeywords(SAMPLE_DOC_ML, mlStruct.outline)
  const mlWords = SAMPLE_DOC_ML.split(/\s+/).filter(Boolean).length

  const sysStruct = attachHeadingIdsAndOutline(marked.parse(SAMPLE_DOC_SYS, { gfm: true }))
  const sysKeywords = extractKeywords(SAMPLE_DOC_SYS, sysStruct.outline)
  const sysWords = SAMPLE_DOC_SYS.split(/\s+/).filter(Boolean).length

  return {
    courses: [
      {
        id: 'course-ml-foundations',
        title: 'Foundations of Machine Learning',
        description: 'Core mathematical intuition behind optimization, loss landscapes, gradient descent, and generalization.',
        category: 'Machine Learning',
        coverUrl: './covers/course-ml.jpg',
        colorAccent: '#1E5645',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'course-distributed-systems',
        title: 'Distributed Systems & Architecture',
        description: 'Practical guide to consensus protocols, Raft leader election, linearizability, and fault-tolerant design.',
        category: 'Systems Engineering',
        coverUrl: './covers/course-systems.jpg',
        colorAccent: '#9E4F28',
        createdAt: now,
        updatedAt: now,
      },
    ],
    videos: [
      {
        id: 'vid-gradient-descent-intro',
        courseId: 'course-ml-foundations',
        title: 'Lecture 01: Visualizing Gradient Descent',
        description: 'Animated visual walkthrough of loss landscapes, negative gradients, learning rates, and adaptive optimizers.',
        originalName: 'gradient-descent-lecture.mp4',
        mimeType: 'video/mp4',
        fileSize: 258129,
        durationSeconds: 24,
        width: 1280,
        height: 720,
        thumbnailUrl: './samples/gradient-descent-poster.jpg',
        streamUrl: './samples/gradient-descent-lecture.mp4',
        blobKey: null,
        transcript: [
          { id: 'cue-0', start: 0, end: 6, text: 'Welcome to Lecture 1: Visualizing the Loss Landscape and Gradient Descent.' },
          { id: 'cue-1', start: 6, end: 12, text: 'The gradient vector always points uphill toward steepest ascent, so we step in the opposite direction.' },
          { id: 'cue-2', start: 12, end: 18, text: 'Choosing the learning rate balances convergence speed against oscillation across steep ravines.' },
          { id: 'cue-3', start: 18, end: 24, text: 'Momentum and Adam smooth noisy mini-batch updates to settle cleanly into wide minima.' },
        ],
        chapters: [
          { id: 'ch-0', time: 0, title: 'Loss Landscape Intuition' },
          { id: 'ch-1', time: 6, title: 'Negative Gradient Step' },
          { id: 'ch-2', time: 12, title: 'Learning Rate Trade-offs' },
          { id: 'ch-3', time: 18, title: 'Momentum & Adam' },
        ],
        watchedSeconds: 8,
        completed: false,
        processingStatus: 'ready',
        createdAt: now,
      },
    ],
    documents: [
      {
        id: 'doc-gradient-descent',
        courseId: 'course-ml-foundations',
        title: 'Foundations of Gradient Descent & Optimization',
        originalName: 'gradient-descent-optimization.md',
        fileType: 'md',
        mimeType: 'text/markdown',
        fileSize: SAMPLE_DOC_ML.length,
        pageCount: 2,
        wordCount: mlWords,
        readingMinutes: Math.max(1, Math.ceil(mlWords / 220)),
        extractedText: SAMPLE_DOC_ML,
        renderedHtml: mlStruct.renderedHtml,
        outline: mlStruct.outline,
        keywords: mlKeywords,
        summary: extractSummary(SAMPLE_DOC_ML, mlKeywords),
        readProgress: 0.45,
        completed: false,
        processingStatus: 'ready',
        blobKey: null,
        rawUrl: '',
        createdAt: now,
      },
      {
        id: 'doc-consensus-systems',
        courseId: 'course-distributed-systems',
        title: 'Consensus and Fault Tolerance in Distributed Systems',
        originalName: 'consensus-distributed-systems.md',
        fileType: 'md',
        mimeType: 'text/markdown',
        fileSize: SAMPLE_DOC_SYS.length,
        pageCount: 2,
        wordCount: sysWords,
        readingMinutes: Math.max(1, Math.ceil(sysWords / 220)),
        extractedText: SAMPLE_DOC_SYS,
        renderedHtml: sysStruct.renderedHtml,
        outline: sysStruct.outline,
        keywords: sysKeywords,
        summary: extractSummary(SAMPLE_DOC_SYS, sysKeywords),
        readProgress: 0.2,
        completed: false,
        processingStatus: 'ready',
        blobKey: null,
        rawUrl: '',
        createdAt: now,
      },
    ],
    notes: [
      {
        id: 'note-ml-optimizers',
        courseId: 'course-ml-foundations',
        videoId: 'vid-gradient-descent-intro',
        documentId: 'doc-gradient-descent',
        title: 'Gradient Descent & Adaptive Optimizers Summary',
        content: `## Key Intuitions\n\n- At [00:06], remember that the gradient points toward **steepest ascent**, so parameter updates always subtract the scaled gradient.\n- At [00:12], if the learning rate is too high the loss diverges across ravines; if too low, training stalls.\n\n> "Momentum introduces an exponentially decaying moving average of past gradients, acting like a heavy ball rolling downhill."\n\n### Practical Checklist\n- Start with **Mini-Batch sizes of 32–256** for GPU throughput + implicit regularization.\n- Pair **Adam** with **cosine annealing** and **L2 weight decay** for stable convergence.\n`,
        tags: ['optimization', 'lecture-1', 'exam-review'],
        pinned: true,
        timestampSeconds: 6,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'note-raft-quorums',
        courseId: 'course-distributed-systems',
        videoId: null,
        documentId: 'doc-consensus-systems',
        title: 'Raft Roles & Quorum Safety',
        content: `## Consensus Fundamentals\n\n- **Three node roles**: Leader, Follower, Candidate.\n- **Quorum rule**: Any two majorities in a cluster of size N intersect in at least one node, preventing split-brain elections.\n\n> "Linearizability guarantees that every read operation observes the most recently completed write."\n\n### API Resilience\n- Always attach **client-generated idempotency keys** to mutating retries.\n`,
        tags: ['raft', 'consensus', 'cap-theorem'],
        pinned: false,
        timestampSeconds: null,
        createdAt: now,
        updatedAt: now,
      },
    ],
    quizzes: [
      {
        id: 'quiz-ml-optimization',
        courseId: 'course-ml-foundations',
        sourceType: 'document',
        sourceId: 'doc-gradient-descent',
        title: 'Optimization & Gradient Descent Mastery Check',
        description: 'Assess your grasp of loss landscapes, mini-batch trade-offs, momentum, Adam, and regularization.',
        timeLimitMinutes: 10,
        passingScore: 70,
        createdAt: now,
        updatedAt: now,
        questions: [
          {
            id: 'q-ml-1',
            questionType: 'mcq',
            prompt: 'Why does Gradient Descent update weights in the negative direction of the gradient vector?',
            options: [
              'Because the gradient points in the direction of steepest ascent of the loss function',
              'Because gradients are always negative numbers on convex surfaces',
              'Because subtracting the gradient doubles the effective batch size',
              'Because positive updates disable weight decay regularization',
            ],
            correctAnswer: 'Because the gradient points in the direction of steepest ascent of the loss function',
            explanation: 'The gradient vector points uphill toward steepest ascent; stepping in the opposite direction decreases the loss.',
            difficulty: 'easy',
          },
          {
            id: 'q-ml-2',
            questionType: 'mcq',
            prompt: 'Which variant balances GPU vectorization with beneficial gradient noise that helps escape shallow saddle points?',
            options: [
              'Mini-Batch Gradient Descent',
              'Full Batch Gradient Descent',
              'Zero-Order Grid Search',
              'Static Weight Freezing',
            ],
            correctAnswer: 'Mini-Batch Gradient Descent',
            explanation: 'Mini-Batch Gradient Descent (typically 32–256 examples) harnesses parallel matrix math while retaining regularizing variance.',
            difficulty: 'medium',
          },
          {
            id: 'q-ml-3',
            questionType: 'true_false',
            prompt: 'True or False: Adam maintains both first-moment (mean) and second-moment (uncentered variance) estimates of gradients to adapt per-parameter learning rates.',
            options: ['True', 'False'],
            correctAnswer: 'True',
            explanation: 'Adam (Adaptive Moment Estimation) scales each parameter step using moving averages of both the gradient and squared gradient.',
            difficulty: 'easy',
          },
          {
            id: 'q-ml-4',
            questionType: 'short_answer',
            prompt: 'What regularization technique penalizes large parameter magnitudes (also known as L2 regularization) to resist overfitting?',
            options: [],
            correctAnswer: 'Weight decay',
            explanation: 'Weight decay (L2 regularization) shrinks parameter magnitudes toward zero to promote smoother decision boundaries.',
            difficulty: 'medium',
          },
        ],
        attempts: [],
      },
    ],
  }
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return JSON.parse(raw)
  } catch {
    // ignore corrupted storage
  }
  const seeded = createInitialState()
  saveState(seeded)
  return seeded
}

function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // ignore quota errors
  }
}

async function hydrateVideo(video) {
  if (!video) return null
  if (video.blobKey) {
    const streamUrl = await loadBlobUrl(video.blobKey)
    return { ...video, streamUrl }
  }
  return video
}

async function hydrateDoc(doc) {
  if (!doc) return null
  if (doc.blobKey) {
    const rawUrl = await loadBlobUrl(doc.blobKey)
    return { ...doc, rawUrl }
  }
  return doc
}

async function parseBrowserDocument(file) {
  const ext = (file.name.split('.').pop() || 'txt').toLowerCase()
  let extractedText = ''
  let renderedHtml = ''
  let outline = []
  let pageCount = 1

  if (ext === 'pdf') {
    const pdfjs = await import('pdfjs-dist')
    const workerMod = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
    pdfjs.GlobalWorkerOptions.workerSrc = workerMod.default
    const data = new Uint8Array(await file.arrayBuffer())
    const pdf = await pdfjs.getDocument({ data }).promise
    pageCount = pdf.numPages || 1
    const pages = []
    for (let i = 1; i <= pageCount; i++) {
      const page = await pdf.getPage(i)
      const textContent = await page.getTextContent()
      pages.push(textContent.items.map((item) => item.str || '').join(' '))
    }
    extractedText = pages.join('\n\n').trim() || 'No selectable text found in this PDF. Switch to Original File view to inspect it.'
    const structured = plainTextToHtml(extractedText)
    renderedHtml = structured.renderedHtml
    outline = structured.outline
  } else if (ext === 'docx') {
    const mammothMod = await import('mammoth/mammoth.browser.min.js')
    const mammoth = mammothMod.default || mammothMod
    const arrayBuffer = await file.arrayBuffer()
    const [htmlRes, rawRes] = await Promise.all([
      mammoth.convertToHtml({ arrayBuffer }),
      mammoth.extractRawText({ arrayBuffer }),
    ])
    extractedText = (rawRes.value || '').trim()
    const structured = attachHeadingIdsAndOutline(htmlRes.value || `<p>${escapeHtml(extractedText)}</p>`)
    renderedHtml = structured.renderedHtml
    outline = structured.outline
    pageCount = Math.max(1, Math.ceil(extractedText.split(/\s+/).filter(Boolean).length / 350))
  } else if (ext === 'md' || ext === 'markdown') {
    extractedText = (await file.text()).trim()
    const rawHtml = await marked.parse(extractedText, { gfm: true })
    const structured = attachHeadingIdsAndOutline(rawHtml)
    renderedHtml = structured.renderedHtml
    outline = structured.outline
    pageCount = Math.max(1, Math.ceil(extractedText.split(/\s+/).filter(Boolean).length / 350))
  } else {
    extractedText = (await file.text()).trim()
    const structured = plainTextToHtml(extractedText)
    renderedHtml = structured.renderedHtml
    outline = structured.outline
    pageCount = Math.max(1, Math.ceil(extractedText.split(/\s+/).filter(Boolean).length / 350))
  }

  const wordCount = stripMarkdown(extractedText).split(/\s+/).filter(Boolean).length
  const readingMinutes = Math.max(1, Math.ceil(wordCount / 220))
  const keywords = extractKeywords(extractedText, outline)
  const summary = extractSummary(extractedText, keywords)

  return { fileType: ext, pageCount, wordCount, readingMinutes, extractedText, renderedHtml, outline, keywords, summary }
}

export const localEngine = {
  async getOverview() {
    const s = loadState()
    const allAttempts = s.quizzes.flatMap((q) =>
      (q.attempts || []).map((a) => ({ ...a, quiz_title: q.title, course_id: q.courseId }))
    )
    const avg = allAttempts.length
      ? Number((allAttempts.reduce((acc, a) => acc + a.percentage, 0) / allAttempts.length).toFixed(1))
      : null
    return {
      counts: {
        courses: s.courses.length,
        videos: s.videos.length,
        videosCompleted: s.videos.filter((v) => v.completed).length,
        documents: s.documents.length,
        documentsCompleted: s.documents.filter((d) => d.completed).length,
        notes: s.notes.length,
        quizzes: s.quizzes.length,
        attempts: allAttempts.length,
        averageQuizScore: avg,
      },
      recentNotes: [...s.notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 4),
      recentAttempts: allAttempts.sort((a, b) => b.completedAt.localeCompare(a.completedAt)).slice(0, 5),
    }
  },

  async search(q) {
    const s = loadState()
    const needle = String(q || '').trim().toLowerCase()
    if (!needle) return { courses: [], videos: [], documents: [], notes: [], quizzes: [] }
    return {
      courses: s.courses.filter((c) => `${c.title} ${c.description}`.toLowerCase().includes(needle)).slice(0, 6),
      videos: s.videos
        .filter((v) => `${v.title} ${v.description} ${(v.transcript || []).map((c) => c.text).join(' ')}`.toLowerCase().includes(needle))
        .slice(0, 6),
      documents: s.documents
        .filter((d) => `${d.title} ${d.extractedText} ${(d.keywords || []).join(' ')}`.toLowerCase().includes(needle))
        .slice(0, 6),
      notes: s.notes
        .filter((n) => `${n.title} ${n.content} ${(n.tags || []).join(' ')}`.toLowerCase().includes(needle))
        .slice(0, 6),
      quizzes: s.quizzes.filter((qz) => `${qz.title} ${qz.description}`.toLowerCase().includes(needle)).slice(0, 6),
    }
  },

  async getCourses() {
    const s = loadState()
    return s.courses.map((c) => {
      const vids = s.videos.filter((v) => v.courseId === c.id)
      const docs = s.documents.filter((d) => d.courseId === c.id)
      const notes = s.notes.filter((n) => n.courseId === c.id)
      const quizzes = s.quizzes.filter((q) => q.courseId === c.id)
      const best = quizzes.flatMap((q) => q.attempts || []).reduce((m, a) => (m === null ? a.percentage : Math.max(m, a.percentage)), null)
      const total = vids.length + docs.length
      const done = vids.filter((v) => v.completed).length + docs.filter((d) => d.completed).length
      return {
        ...c,
        stats: {
          videos: vids.length,
          videosCompleted: vids.filter((v) => v.completed).length,
          documents: docs.length,
          documentsCompleted: docs.filter((d) => d.completed).length,
          notes: notes.length,
          quizzes: quizzes.length,
          bestQuizScore: best,
          progressPercent: total > 0 ? Math.round((done / total) * 100) : 0,
        },
      }
    })
  },

  async createCourse(body) {
    const s = loadState()
    const now = new Date().toISOString()
    const course = {
      id: uid(),
      title: String(body.title || '').trim(),
      description: String(body.description || '').trim(),
      category: String(body.category || 'General').trim(),
      coverUrl: String(body.coverUrl || '').trim(),
      colorAccent: String(body.colorAccent || '#1E5645').trim(),
      createdAt: now,
      updatedAt: now,
    }
    s.courses.unshift(course)
    saveState(s)
    return {
      ...course,
      stats: { videos: 0, videosCompleted: 0, documents: 0, documentsCompleted: 0, notes: 0, quizzes: 0, bestQuizScore: null, progressPercent: 0 },
    }
  },

  async deleteCourse(id) {
    const s = loadState()
    s.courses = s.courses.filter((c) => c.id !== id)
    s.videos = s.videos.filter((v) => v.courseId !== id)
    s.documents = s.documents.filter((d) => d.courseId !== id)
    s.notes = s.notes.filter((n) => n.courseId !== id)
    s.quizzes = s.quizzes.filter((q) => q.courseId !== id)
    saveState(s)
    return { deleted: true, id }
  },

  async getVideos(courseId) {
    const s = loadState()
    const list = courseId ? s.videos.filter((v) => v.courseId === courseId) : s.videos
    return Promise.all(list.map(hydrateVideo))
  },

  async getVideo(id) {
    const s = loadState()
    return hydrateVideo(s.videos.find((v) => v.id === id))
  },

  async uploadVideo(formData) {
    const s = loadState()
    const file = formData.get('video')
    const subFile = formData.get('subtitle')
    const courseId = String(formData.get('courseId') || '')
    const id = uid()
    const blobKey = `video:${id}`
    await saveBlob(blobKey, file)

    let transcript = []
    let chapters = []
    if (subFile && typeof subFile.text === 'function') {
      transcript = parseSubtitles(await subFile.text())
      chapters = buildChaptersFromTranscript(transcript)
    }

    const title = String(formData.get('title') || '').trim() || file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ')
    const video = {
      id,
      courseId,
      title,
      description: String(formData.get('description') || '').trim(),
      originalName: file.name,
      mimeType: file.type || 'video/mp4',
      fileSize: file.size || 0,
      durationSeconds: 0,
      width: 0,
      height: 0,
      thumbnailUrl: '',
      blobKey,
      streamUrl: '',
      transcript,
      chapters,
      watchedSeconds: 0,
      completed: false,
      processingStatus: 'ready',
      createdAt: new Date().toISOString(),
    }
    s.videos.unshift(video)
    saveState(s)
    return hydrateVideo(video)
  },

  async uploadSubtitles(videoId, formData) {
    const s = loadState()
    const vid = s.videos.find((v) => v.id === videoId)
    if (!vid) throw new Error('Video not found')
    const subFile = formData.get('subtitle')
    const text = subFile ? await subFile.text() : ''
    const cues = parseSubtitles(text)
    if (!cues.length) throw new Error('No valid WebVTT or SRT cues found')
    vid.transcript = cues
    if (!vid.chapters?.length) vid.chapters = buildChaptersFromTranscript(cues)
    saveState(s)
    return hydrateVideo(vid)
  },

  async saveVideoThumbnail(videoId, payload) {
    const s = loadState()
    const vid = s.videos.find((v) => v.id === videoId)
    if (!vid) throw new Error('Video not found')
    if (payload.dataUrl) vid.thumbnailUrl = payload.dataUrl
    if (payload.durationSeconds > 0) vid.durationSeconds = payload.durationSeconds
    if (payload.width > 0) vid.width = payload.width
    if (payload.height > 0) vid.height = payload.height
    saveState(s)
    return hydrateVideo(vid)
  },

  async captureVideoFrame(_videoId, dataUrl) {
    return { url: dataUrl }
  },

  async updateVideo(id, payload) {
    const s = loadState()
    const vid = s.videos.find((v) => v.id === id)
    if (!vid) throw new Error('Video not found')
    if (payload.title !== undefined) vid.title = payload.title
    if (payload.description !== undefined) vid.description = payload.description
    if (typeof payload.watchedSeconds === 'number') vid.watchedSeconds = payload.watchedSeconds
    if (Array.isArray(payload.chapters)) vid.chapters = payload.chapters
    const dur = vid.durationSeconds || payload.durationSeconds || 0
    if (payload.completed !== undefined) vid.completed = Boolean(payload.completed)
    else if (dur > 0 && vid.watchedSeconds / dur >= 0.9) vid.completed = true
    saveState(s)
    return hydrateVideo(vid)
  },

  async deleteVideo(id) {
    const s = loadState()
    const vid = s.videos.find((v) => v.id === id)
    if (vid?.blobKey) await deleteBlob(vid.blobKey)
    s.videos = s.videos.filter((v) => v.id !== id)
    saveState(s)
    return { deleted: true, id }
  },

  async getDocuments(courseId) {
    const s = loadState()
    const list = courseId ? s.documents.filter((d) => d.courseId === courseId) : s.documents
    return Promise.all(list.map(hydrateDoc))
  },

  async getDocument(id) {
    const s = loadState()
    return hydrateDoc(s.documents.find((d) => d.id === id))
  },

  async uploadDocument(formData) {
    const s = loadState()
    const file = formData.get('document')
    const courseId = String(formData.get('courseId') || '')
    const processed = await parseBrowserDocument(file)
    const id = uid()
    const blobKey = `doc:${id}`
    await saveBlob(blobKey, file)

    const title = String(formData.get('title') || '').trim() || file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ')
    const doc = {
      id,
      courseId,
      title,
      originalName: file.name,
      fileType: processed.fileType,
      mimeType: file.type || 'application/octet-stream',
      fileSize: file.size || 0,
      ...processed,
      readProgress: 0,
      completed: false,
      processingStatus: 'ready',
      blobKey,
      rawUrl: '',
      createdAt: new Date().toISOString(),
    }
    s.documents.unshift(doc)
    saveState(s)
    return hydrateDoc(doc)
  },

  async updateDocument(id, payload) {
    const s = loadState()
    const doc = s.documents.find((d) => d.id === id)
    if (!doc) throw new Error('Document not found')
    if (payload.title !== undefined) doc.title = payload.title
    if (typeof payload.readProgress === 'number') doc.readProgress = payload.readProgress
    if (payload.completed !== undefined) doc.completed = Boolean(payload.completed)
    saveState(s)
    return hydrateDoc(doc)
  },

  async deleteDocument(id) {
    const s = loadState()
    const doc = s.documents.find((d) => d.id === id)
    if (doc?.blobKey) await deleteBlob(doc.blobKey)
    s.documents = s.documents.filter((d) => d.id !== id)
    saveState(s)
    return { deleted: true, id }
  },

  async getNotes(params = {}) {
    const s = loadState()
    let list = [...s.notes]
    if (params.courseId) list = list.filter((n) => n.courseId === params.courseId)
    if (params.videoId) list = list.filter((n) => n.videoId === params.videoId)
    if (params.documentId) list = list.filter((n) => n.documentId === params.documentId)
    if (params.q) {
      const needle = params.q.toLowerCase()
      list = list.filter((n) => `${n.title} ${n.content} ${(n.tags || []).join(' ')}`.toLowerCase().includes(needle))
    }
    return list.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt))
  },

  async createNote(payload) {
    const s = loadState()
    const now = new Date().toISOString()
    const note = {
      id: uid(),
      courseId: payload.courseId,
      videoId: payload.videoId || null,
      documentId: payload.documentId || null,
      title: String(payload.title || 'Untitled Study Note').trim(),
      content: String(payload.content || ''),
      tags: Array.isArray(payload.tags) ? payload.tags : [],
      pinned: Boolean(payload.pinned),
      timestampSeconds: typeof payload.timestampSeconds === 'number' ? payload.timestampSeconds : null,
      createdAt: now,
      updatedAt: now,
    }
    s.notes.unshift(note)
    saveState(s)
    return note
  },

  async updateNote(id, payload) {
    const s = loadState()
    const note = s.notes.find((n) => n.id === id)
    if (!note) throw new Error('Note not found')
    Object.assign(note, {
      ...(payload.title !== undefined ? { title: payload.title } : {}),
      ...(payload.content !== undefined ? { content: payload.content } : {}),
      ...(Array.isArray(payload.tags) ? { tags: payload.tags } : {}),
      ...(payload.pinned !== undefined ? { pinned: Boolean(payload.pinned) } : {}),
      updatedAt: new Date().toISOString(),
    })
    saveState(s)
    return note
  },

  async deleteNote(id) {
    const s = loadState()
    s.notes = s.notes.filter((n) => n.id !== id)
    saveState(s)
    return { deleted: true, id }
  },

  async getQuizzes(courseId) {
    const s = loadState()
    const list = courseId ? s.quizzes.filter((q) => q.courseId === courseId) : s.quizzes
    return list.map((q) => {
      const attempts = q.attempts || []
      const best = attempts.reduce((m, a) => (m === null ? a.percentage : Math.max(m, a.percentage)), null)
      return {
        id: q.id,
        courseId: q.courseId,
        sourceType: q.sourceType,
        sourceId: q.sourceId,
        title: q.title,
        description: q.description,
        timeLimitMinutes: q.timeLimitMinutes,
        passingScore: q.passingScore,
        questionCount: (q.questions || []).length,
        attemptCount: attempts.length,
        bestScore: best,
        lastAttemptAt: attempts[0]?.completedAt || null,
        createdAt: q.createdAt,
        updatedAt: q.updatedAt,
      }
    })
  },

  async getQuiz(id) {
    const s = loadState()
    return s.quizzes.find((q) => q.id === id) || null
  },

  async createQuiz(payload) {
    const s = loadState()
    const now = new Date().toISOString()
    const quiz = {
      id: uid(),
      courseId: payload.courseId,
      sourceType: 'manual',
      sourceId: null,
      title: String(payload.title || '').trim(),
      description: String(payload.description || '').trim(),
      timeLimitMinutes: Number(payload.timeLimitMinutes || 0),
      passingScore: Number(payload.passingScore || 70),
      createdAt: now,
      updatedAt: now,
      questions: (payload.questions || []).map((q) => ({ ...q, id: q.id || uid() })),
      attempts: [],
    }
    s.quizzes.unshift(quiz)
    saveState(s)
    return quiz
  },

  async generateQuiz({ courseId, sourceType = 'document', sourceId, title, count = 6 }) {
    const s = loadState()
    let text = ''
    let sourceTitle = s.courses.find((c) => c.id === courseId)?.title || 'Course'
    let keywords = []

    if (sourceType === 'document' && sourceId) {
      const doc = s.documents.find((d) => d.id === sourceId)
      if (!doc) throw new Error('Source document not found')
      text = doc.extractedText
      sourceTitle = doc.title
      keywords = doc.keywords || []
    } else if (sourceType === 'video' && sourceId) {
      const vid = s.videos.find((v) => v.id === sourceId)
      if (!vid) throw new Error('Source video not found')
      text = `${vid.description}\n${(vid.transcript || []).map((c) => c.text).join(' ')}`
      sourceTitle = vid.title
    } else if (sourceType === 'note' && sourceId) {
      const note = s.notes.find((n) => n.id === sourceId)
      if (!note) throw new Error('Source note not found')
      text = note.content
      sourceTitle = note.title
    } else {
      const docs = s.documents.filter((d) => d.courseId === courseId)
      const notes = s.notes.filter((n) => n.courseId === courseId)
      const vids = s.videos.filter((v) => v.courseId === courseId)
      text = [
        ...docs.map((d) => d.extractedText),
        ...notes.map((n) => n.content),
        ...vids.map((v) => (v.transcript || []).map((c) => c.text).join(' ')),
      ].join('\n\n')
      keywords = docs.flatMap((d) => d.keywords || [])
    }

    if (!text || text.trim().length < 40) {
      throw new Error('Not enough text in the selected source to generate quiz questions.')
    }

    const questions = generateQuizQuestionsLocal({ text, title: sourceTitle, keywords, count })
    if (!questions.length) throw new Error('Could not extract enough concepts to build questions.')

    const now = new Date().toISOString()
    const quiz = {
      id: uid(),
      courseId,
      sourceType,
      sourceId: sourceId || null,
      title: String(title || '').trim() || `Quiz: ${sourceTitle}`,
      description: `Auto-generated from ${sourceTitle} (${questions.length} questions).`,
      timeLimitMinutes: Math.max(5, questions.length * 2),
      passingScore: 70,
      createdAt: now,
      updatedAt: now,
      questions,
      attempts: [],
    }
    s.quizzes.unshift(quiz)
    saveState(s)
    return quiz
  },

  async updateQuiz(id, payload) {
    const s = loadState()
    const quiz = s.quizzes.find((q) => q.id === id)
    if (!quiz) throw new Error('Quiz not found')
    Object.assign(quiz, {
      ...(payload.title !== undefined ? { title: payload.title } : {}),
      ...(payload.description !== undefined ? { description: payload.description } : {}),
      ...(payload.timeLimitMinutes !== undefined ? { timeLimitMinutes: Number(payload.timeLimitMinutes) } : {}),
      ...(payload.passingScore !== undefined ? { passingScore: Number(payload.passingScore) } : {}),
      ...(Array.isArray(payload.questions)
        ? { questions: payload.questions.map((q) => ({ ...q, id: q.id || uid() })) }
        : {}),
      updatedAt: new Date().toISOString(),
    })
    saveState(s)
    return quiz
  },

  async submitQuizAttempt(quizId, { answers = {}, durationSeconds = 0 }) {
    const s = loadState()
    const quiz = s.quizzes.find((q) => q.id === quizId)
    if (!quiz) throw new Error('Quiz not found')

    const norm = (v) => String(v ?? '').trim().toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ')
    let score = 0
    const results = (quiz.questions || []).map((q) => {
      const userAnswer = String(answers[q.id] ?? '')
      const u = norm(userAnswer)
      const e = norm(q.correctAnswer)
      const isCorrect =
        q.questionType === 'short_answer'
          ? u.length > 0 && (u === e || u.includes(e) || (e.length >= 6 && e.includes(u) && u.length >= e.length * 0.6))
          : u === e
      if (isCorrect) score += 1
      return {
        questionId: q.id,
        prompt: q.prompt,
        questionType: q.questionType,
        userAnswer,
        correctAnswer: q.correctAnswer,
        isCorrect,
        explanation: q.explanation,
      }
    })
    const maxScore = quiz.questions.length
    const percentage = maxScore ? Number(((score / maxScore) * 100).toFixed(1)) : 0
    const attempt = {
      id: uid(),
      quizId,
      score,
      maxScore,
      percentage,
      passed: percentage >= quiz.passingScore,
      passingScore: quiz.passingScore,
      durationSeconds,
      completedAt: new Date().toISOString(),
      results,
    }
    quiz.attempts = [attempt, ...(quiz.attempts || [])]
    saveState(s)
    return attempt
  },

  async deleteQuiz(id) {
    const s = loadState()
    s.quizzes = s.quizzes.filter((q) => q.id !== id)
    saveState(s)
    return { deleted: true, id }
  },
}
