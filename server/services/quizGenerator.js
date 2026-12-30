import { extractKeywords } from './documentProcessor.js'

function splitSentences(text = '') {
  return text
    .replace(/[#*`>_~]/g, ' ')
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 45 && s.length <= 280)
}

function deterministicShuffle(items, seedOffset = 0) {
  const arr = [...items]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = (i * 7 + seedOffset * 13 + 3) % (i + 1)
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

function pickDistractors(answer, pool, count = 3) {
  const answerLower = answer.toLowerCase()
  const unique = []
  for (const item of pool) {
    const cleaned = item.trim()
    const lower = cleaned.toLowerCase()
    if (
      cleaned.length >= 3 &&
      lower !== answerLower &&
      !lower.includes(answerLower) &&
      !answerLower.includes(lower) &&
      !unique.some((u) => u.toLowerCase() === lower)
    ) {
      unique.push(cleaned)
    }
    if (unique.length >= count) break
  }

  const fallbacks = [
    'Sequential indexing',
    'Stateless caching',
    'Heuristic pruning',
    'Asynchronous polling',
    'Linear normalization',
    'Adaptive partitioning',
  ]
  for (const fb of fallbacks) {
    if (unique.length >= count) break
    if (fb.toLowerCase() !== answerLower && !unique.includes(fb)) {
      unique.push(fb)
    }
  }

  return unique.slice(0, count)
}

/**
 * Deterministically generate study quiz questions (MCQ, True/False, Short Answer)
 * from processed document text, video transcripts, or study notes.
 */
export function generateQuizQuestions({
  text = '',
  title = 'Study Material',
  keywords = [],
  count = 6,
  types = ['mcq', 'true_false', 'short_answer'],
}) {
  const sentences = splitSentences(text)
  const extractedTerms = keywords.length >= 4 ? keywords : extractKeywords(text, [], 18)
  const allTerms = [...new Set([...extractedTerms, ...extractKeywords(text, [], 20)])]

  const questions = []
  const usedSentences = new Set()

  // 1. Definition-based MCQ: "X is/refers to/means/enables ..."
  if (types.includes('mcq')) {
    const defPattern = /^([A-Z][A-Za-z0-9\s-]{2,42}?)\s+(is a|is an|is the|refers to|means|enables|ensures|measures|represents)\s+([^.!?]{24,180}[.!?])$/
    for (const sentence of sentences) {
      if (questions.length >= Math.ceil(count * 0.5)) break
      const match = sentence.match(defPattern)
      if (!match) continue
      const subject = match[1].trim()
      const verb = match[2].trim()
      const predicate = match[3].trim()
      if (subject.split(' ').length > 5 || /^(This|That|These|Those|It|They|There|When|While)$/i.test(subject)) {
        continue
      }

      const distractors = pickDistractors(subject, allTerms, 3)
      const options = deterministicShuffle([subject, ...distractors], questions.length + 1)
      usedSentences.add(sentence)
      questions.push({
        questionType: 'mcq',
        prompt: `Which concept ${verb} ${predicate.replace(/[.!?]+$/, '')}?`,
        options,
        correctAnswer: subject,
        explanation: `From "${title}": ${sentence}`,
        difficulty: 'medium',
      })
    }
  }

  // 2. Cloze / fill-in-the-blank MCQ using extracted domain keywords
  if (types.includes('mcq')) {
    for (const term of allTerms) {
      if (questions.length >= Math.ceil(count * 0.65)) break
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const regex = new RegExp(`\\b${escaped}\\b`, 'i')
      const candidate = sentences.find((s) => !usedSentences.has(s) && regex.test(s) && s.length >= 60)
      if (!candidate) continue

      const matchedToken = candidate.match(regex)?.[0] || term
      const blanked = candidate.replace(regex, '________')
      const distractors = pickDistractors(matchedToken, allTerms, 3)
      const options = deterministicShuffle([matchedToken, ...distractors], questions.length + 2)
      usedSentences.add(candidate)

      questions.push({
        questionType: 'mcq',
        prompt: `Complete the statement from "${title}": "${blanked}"`,
        options,
        correctAnswer: matchedToken,
        explanation: `Complete sentence: ${candidate}`,
        difficulty: 'medium',
      })
    }
  }

  // 3. True / False concept checks (alternating True and subtly mutated False)
  if (types.includes('true_false')) {
    let makeFalse = false
    for (const sentence of sentences) {
      if (questions.length >= Math.max(count - 1, Math.ceil(count * 0.85))) break
      if (usedSentences.has(sentence)) continue

      const matchedTerm = allTerms.find((t) => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(sentence))
      if (!matchedTerm) continue

      usedSentences.add(sentence)
      if (makeFalse) {
        const swap = pickDistractors(matchedTerm, allTerms, 1)[0]
        const mutated = sentence.replace(
          new RegExp(`\\b${matchedTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'),
          swap
        )
        questions.push({
          questionType: 'true_false',
          prompt: `True or False: ${mutated}`,
          options: ['True', 'False'],
          correctAnswer: 'False',
          explanation: `False — the source states "${matchedTerm}", not "${swap}": ${sentence}`,
          difficulty: 'easy',
        })
      } else {
        questions.push({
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
  }

  // 4. Short-answer recall questions
  if (types.includes('short_answer')) {
    for (const term of allTerms) {
      if (questions.length >= count) break
      const regex = new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')
      const candidate = sentences.find((s) => !usedSentences.has(s) && regex.test(s))
      if (!candidate) continue

      usedSentences.add(candidate)
      questions.push({
        questionType: 'short_answer',
        prompt: `According to "${title}", what key concept fills this summary? "${candidate.replace(regex, '________')}"`,
        options: [],
        correctAnswer: term,
        explanation: `Expected concept: ${term}. Context: ${candidate}`,
        difficulty: 'hard',
      })
    }
  }

  // Fallback if source text is very brief
  if (questions.length === 0 && sentences.length > 0) {
    const first = sentences[0]
    questions.push({
      questionType: 'true_false',
      prompt: `True or False: ${first}`,
      options: ['True', 'False'],
      correctAnswer: 'True',
      explanation: `Directly stated in "${title}".`,
      difficulty: 'easy',
    })
  }

  return questions.slice(0, count)
}

/**
 * Grade an attempt across MCQ, True/False, and Short Answer (with forgiving normalization).
 */
export function gradeQuizAttempt(questions, submittedAnswers = {}) {
  let score = 0
  const maxScore = questions.length
  const results = []

  const normalize = (v) =>
    String(v ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, '')
      .replace(/\s+/g, ' ')

  for (const q of questions) {
    const userAnswer = submittedAnswers[q.id] ?? ''
    const expectedNorm = normalize(q.correct_answer)
    const userNorm = normalize(userAnswer)

    let isCorrect = false
    if (q.question_type === 'short_answer') {
      isCorrect =
        userNorm.length > 0 &&
        (userNorm === expectedNorm ||
          userNorm.includes(expectedNorm) ||
          (expectedNorm.length >= 6 && expectedNorm.includes(userNorm) && userNorm.length >= expectedNorm.length * 0.6))
    } else {
      isCorrect = userNorm === expectedNorm
    }

    if (isCorrect) score += 1
    results.push({
      questionId: q.id,
      prompt: q.prompt,
      questionType: q.question_type,
      userAnswer: String(userAnswer ?? ''),
      correctAnswer: q.correct_answer,
      isCorrect,
      explanation: q.explanation,
    })
  }

  const percentage = maxScore > 0 ? Number(((score / maxScore) * 100).toFixed(1)) : 0
  return { score, maxScore, percentage, results }
}
