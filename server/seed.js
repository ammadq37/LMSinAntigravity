import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { extractKeywords, extractSummary } from './services/documentProcessor.js'
import { marked } from 'marked'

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

Weight decay (L2 regularization) penalizes large parameter magnitudes, encouraging simpler decision boundaries that resist overfitting. Combined with early stopping and validation monitoring, disciplined optimization turns raw capacity into dependable generalization.
`

const SAMPLE_DOC_SYSTEMS = `# Consensus and Fault Tolerance in Distributed Systems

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

At-least-once delivery is far easier to guarantee than exactly-once transport. Therefore, resilient distributed APIs design mutations to be idempotent using client-generated idempotency keys so retried requests never duplicate side effects. When downstream services saturate, backpressure signals upstream callers to shed or throttle load gracefully instead of cascading into cluster-wide outages.
`

function addHeadingIds(html) {
  const outline = []
  let idx = 0
  const renderedHtml = html.replace(/<h([1-4])([^>]*)>([\s\S]*?)<\/h\1>/gi, (m, lvl, attrs, inner) => {
    const title = inner
      .replace(/<[^>]+>/g, '')
      .replaceAll('&amp;', '&')
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&quot;', '"')
      .replaceAll('&#39;', "'")
      .trim()
    const id = `sec-${idx++}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`
    outline.push({ id, level: Number(lvl), title })
    return `<h${lvl}${attrs} id="${id}">${inner}</h${lvl}>`
  })
  return { renderedHtml, outline }
}

export async function seedDatabaseIfEmpty(db, uploadDir) {
  const existing = db.prepare('SELECT COUNT(*) AS count FROM courses').get()
  if (existing && existing.count > 0) return

  const now = new Date().toISOString()
  const docsDir = path.join(uploadDir, 'documents')
  fs.mkdirSync(docsDir, { recursive: true })

  // Course 1: Foundations of Machine Learning
  const mlCourseId = 'course-ml-foundations'
  const sysCourseId = 'course-distributed-systems'

  db.prepare(`
    INSERT INTO courses (id, title, description, category, cover_url, color_accent, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    mlCourseId,
    'Foundations of Machine Learning',
    'Core mathematical intuition behind optimization, loss landscapes, gradient descent, and generalization.',
    'Machine Learning',
    '/covers/course-ml.jpg',
    '#1E5645',
    now,
    now
  )

  db.prepare(`
    INSERT INTO courses (id, title, description, category, cover_url, color_accent, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    sysCourseId,
    'Distributed Systems & Architecture',
    'Practical guide to consensus protocols, Raft leader election, linearizability, and fault-tolerant design.',
    'Systems Engineering',
    '/covers/course-systems.jpg',
    '#9E4F28',
    now,
    now
  )

  // Seed Sample Documents (written as real .md files on disk so raw view/download works too)
  const mlDocPath = path.join(docsDir, 'gradient-descent-optimization.md')
  fs.writeFileSync(mlDocPath, SAMPLE_DOC_ML, 'utf8')
  const mlHtmlRaw = await marked.parse(SAMPLE_DOC_ML, { gfm: true })
  const mlStructured = addHeadingIds(mlHtmlRaw)
  const mlWords = SAMPLE_DOC_ML.split(/\s+/).filter(Boolean).length
  const mlKeywords = extractKeywords(SAMPLE_DOC_ML, mlStructured.outline)
  const mlSummary = extractSummary(SAMPLE_DOC_ML, mlKeywords)

  const mlDocId = 'doc-gradient-descent'
  db.prepare(`
    INSERT INTO documents (
      id, course_id, title, file_path, original_name, file_type, mime_type, file_size,
      page_count, word_count, reading_minutes, extracted_text, rendered_html,
      outline_json, keywords_json, summary, read_progress, completed, processing_status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    mlDocId,
    mlCourseId,
    'Foundations of Gradient Descent & Optimization',
    mlDocPath,
    'gradient-descent-optimization.md',
    'md',
    'text/markdown',
    Buffer.byteLength(SAMPLE_DOC_ML, 'utf8'),
    2,
    mlWords,
    Math.max(1, Math.ceil(mlWords / 220)),
    SAMPLE_DOC_ML,
    mlStructured.renderedHtml,
    JSON.stringify(mlStructured.outline),
    JSON.stringify(mlKeywords),
    mlSummary,
    0.45,
    0,
    'ready',
    now
  )

  const sysDocPath = path.join(docsDir, 'consensus-distributed-systems.md')
  fs.writeFileSync(sysDocPath, SAMPLE_DOC_SYSTEMS, 'utf8')
  const sysHtmlRaw = await marked.parse(SAMPLE_DOC_SYSTEMS, { gfm: true })
  const sysStructured = addHeadingIds(sysHtmlRaw)
  const sysWords = SAMPLE_DOC_SYSTEMS.split(/\s+/).filter(Boolean).length
  const sysKeywords = extractKeywords(SAMPLE_DOC_SYSTEMS, sysStructured.outline)
  const sysSummary = extractSummary(SAMPLE_DOC_SYSTEMS, sysKeywords)

  const sysDocId = 'doc-consensus-systems'
  db.prepare(`
    INSERT INTO documents (
      id, course_id, title, file_path, original_name, file_type, mime_type, file_size,
      page_count, word_count, reading_minutes, extracted_text, rendered_html,
      outline_json, keywords_json, summary, read_progress, completed, processing_status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    sysDocId,
    sysCourseId,
    'Consensus and Fault Tolerance in Distributed Systems',
    sysDocPath,
    'consensus-distributed-systems.md',
    'md',
    'text/markdown',
    Buffer.byteLength(SAMPLE_DOC_SYSTEMS, 'utf8'),
    2,
    sysWords,
    Math.max(1, Math.ceil(sysWords / 220)),
    SAMPLE_DOC_SYSTEMS,
    sysStructured.renderedHtml,
    JSON.stringify(sysStructured.outline),
    JSON.stringify(sysKeywords),
    sysSummary,
    0.2,
    0,
    'ready',
    now
  )

  // Seed Sample Video if generated sample exists in public/samples/
  const sampleVideoSrc = path.resolve(process.cwd(), 'public', 'samples', 'gradient-descent-lecture.mp4')
  const mlVideoId = 'vid-gradient-descent-intro'
  if (fs.existsSync(sampleVideoSrc)) {
    const stat = fs.statSync(sampleVideoSrc)
    const transcript = [
      { id: 'cue-0', start: 0, end: 6, text: 'Welcome to Lecture 1: Visualizing the Loss Landscape and Gradient Descent.' },
      { id: 'cue-1', start: 6, end: 12, text: 'The gradient vector always points uphill toward steepest ascent, so we step in the opposite direction.' },
      { id: 'cue-2', start: 12, end: 18, text: 'Choosing the learning rate balances convergence speed against oscillation across steep ravines.' },
      { id: 'cue-3', start: 18, end: 24, text: 'Momentum and Adam smooth noisy mini-batch updates to settle cleanly into wide minima.' },
    ]
    const chapters = [
      { id: 'ch-0', time: 0, title: 'Loss Landscape Intuition' },
      { id: 'ch-1', time: 6, title: 'Negative Gradient Step' },
      { id: 'ch-2', time: 12, title: 'Learning Rate Trade-offs' },
      { id: 'ch-3', time: 18, title: 'Momentum & Adam' },
    ]
    db.prepare(`
      INSERT INTO videos (
        id, course_id, title, description, file_path, original_name, mime_type, file_size,
        duration_seconds, width, height, thumbnail_url, transcript_json, chapters_json,
        watched_seconds, completed, processing_status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      mlVideoId,
      mlCourseId,
      'Lecture 01: Visualizing Gradient Descent',
      'Animated visual walkthrough of loss landscapes, negative gradients, learning rates, and adaptive optimizers.',
      sampleVideoSrc,
      'gradient-descent-lecture.mp4',
      'video/mp4',
      stat.size,
      24,
      1280,
      720,
      '/samples/gradient-descent-poster.jpg',
      JSON.stringify(transcript),
      JSON.stringify(chapters),
      8,
      0,
      'ready',
      now
    )
  }

  // Seed Sample Notes with clickable timestamp pins and document quotes
  db.prepare(`
    INSERT INTO notes (id, course_id, video_id, document_id, title, content, tags_json, pinned, timestamp_seconds, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'note-ml-optimizers',
    mlCourseId,
    fs.existsSync(sampleVideoSrc) ? mlVideoId : null,
    mlDocId,
    'Gradient Descent & Adaptive Optimizers Summary',
    `## Key Intuitions\n\n- At [00:06], remember that the gradient points toward **steepest ascent**, so parameter updates always subtract the scaled gradient.\n- At [00:12], if the learning rate is too high the loss diverges across ravines; if too low, training stalls.\n\n> "Momentum introduces an exponentially decaying moving average of past gradients, acting like a heavy ball rolling downhill."\n\n### Practical Checklist\n- Start with **Mini-Batch sizes of 32–256** for GPU throughput + implicit regularization.\n- Pair **Adam** with **cosine annealing** and **L2 weight decay** for stable convergence.\n`,
    JSON.stringify(['optimization', 'lecture-1', 'exam-review']),
    1,
    6,
    now,
    now
  )

  db.prepare(`
    INSERT INTO notes (id, course_id, video_id, document_id, title, content, tags_json, pinned, timestamp_seconds, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'note-raft-quorums',
    sysCourseId,
    null,
    sysDocId,
    'Raft Roles & Quorum Safety',
    `## Consensus Fundamentals\n\n- **Three node roles**: Leader, Follower, Candidate.\n- **Quorum rule**: Any two majorities in a cluster of size N intersect in at least one node, preventing split-brain elections.\n\n> "Linearizability guarantees that every read operation observes the most recently completed write."\n\n### API Resilience\n- Always attach **client-generated idempotency keys** to mutating retries.\n`,
    JSON.stringify(['raft', 'consensus', 'cap-theorem']),
    0,
    null,
    now,
    now
  )

  // Seed Sample Quiz
  const mlQuizId = 'quiz-ml-optimization'
  db.prepare(`
    INSERT INTO quizzes (id, course_id, source_type, source_id, title, description, time_limit_minutes, passing_score, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    mlQuizId,
    mlCourseId,
    'document',
    mlDocId,
    'Optimization & Gradient Descent Mastery Check',
    'Assess your grasp of loss landscapes, mini-batch trade-offs, momentum, Adam, and regularization.',
    10,
    70,
    now,
    now
  )

  const sampleQuestions = [
    {
      type: 'mcq',
      prompt: 'Why does Gradient Descent update weights in the negative direction of the gradient vector?',
      options: [
        'Because the gradient points in the direction of steepest ascent of the loss function',
        'Because gradients are always negative numbers on convex surfaces',
        'Because subtracting the gradient doubles the effective batch size',
        'Because positive updates disable weight decay regularization',
      ],
      correct: 'Because the gradient points in the direction of steepest ascent of the loss function',
      explanation: 'The gradient vector points uphill toward steepest ascent; stepping in the opposite direction decreases the loss.',
      difficulty: 'easy',
    },
    {
      type: 'mcq',
      prompt: 'Which variant balances GPU vectorization with beneficial gradient noise that helps escape shallow saddle points?',
      options: [
        'Mini-Batch Gradient Descent',
        'Full Batch Gradient Descent',
        'Zero-Order Grid Search',
        'Static Weight Freezing',
      ],
      correct: 'Mini-Batch Gradient Descent',
      explanation: 'Mini-Batch Gradient Descent (typically 32–256 examples) harnesses parallel matrix math while retaining regularizing variance.',
      difficulty: 'medium',
    },
    {
      type: 'true_false',
      prompt: 'True or False: Adam maintains both first-moment (mean) and second-moment (uncentered variance) estimates of gradients to adapt per-parameter learning rates.',
      options: ['True', 'False'],
      correct: 'True',
      explanation: 'Adam (Adaptive Moment Estimation) scales each parameter step using moving averages of both the gradient and squared gradient.',
      difficulty: 'easy',
    },
    {
      type: 'short_answer',
      prompt: 'What regularization technique penalizes large parameter magnitudes (also known as L2 regularization) to resist overfitting?',
      options: [],
      correct: 'Weight decay',
      explanation: 'Weight decay (L2 regularization) shrinks parameter magnitudes toward zero to promote smoother decision boundaries.',
      difficulty: 'medium',
    },
  ]

  const insertQuestion = db.prepare(`
    INSERT INTO quiz_questions (id, quiz_id, question_type, prompt, options_json, correct_answer, explanation, difficulty, order_index)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  sampleQuestions.forEach((q, idx) => {
    insertQuestion.run(
      crypto.randomUUID(),
      mlQuizId,
      q.type,
      q.prompt,
      JSON.stringify(q.options),
      q.correct,
      q.explanation,
      q.difficulty,
      idx
    )
  })
}
