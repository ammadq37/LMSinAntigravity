import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Clock,
  Edit3,
  HelpCircle,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react'
import { api, formatTime } from '../api.js'

const EMPTY_QUESTION = () => ({
  questionType: 'mcq',
  prompt: '',
  options: ['', '', '', ''],
  correctAnswer: '',
  explanation: '',
  difficulty: 'medium',
})

export default function QuizCenterView({
  courses,
  selectedCourseId,
  initialQuizId = null,
  onClearInitial,
  onRefreshGlobal,
  onNotify,
}) {
  const [quizzes, setQuizzes] = useState([])
  const [activeQuiz, setActiveQuiz] = useState(null)
  const [mode, setMode] = useState('list') // list | take | results | edit

  // Runner state
  const [runnerQuestions, setRunnerQuestions] = useState([])
  const [currentIdx, setCurrentIdx] = useState(0)
  const [answers, setAnswers] = useState({})
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [submittingAttempt, setSubmittingAttempt] = useState(false)
  const [latestResult, setLatestResult] = useState(null)

  // Auto-generate modal state
  const [showGenModal, setShowGenModal] = useState(false)
  const [genCourseId, setGenCourseId] = useState(selectedCourseId || courses[0]?.id || '')
  const [genSourceType, setGenSourceType] = useState('document')
  const [genSourceId, setGenSourceId] = useState('')
  const [genCount, setGenCount] = useState(6)
  const [genTitle, setGenTitle] = useState('')
  const [sourceOptions, setSourceOptions] = useState({ documents: [], videos: [], notes: [] })
  const [generating, setGenerating] = useState(false)

  // Builder / editor state
  const [editId, setEditId] = useState(null)
  const [editCourseId, setEditCourseId] = useState(selectedCourseId || courses[0]?.id || '')
  const [editTitle, setEditTitle] = useState('')
  const [editDesc, setEditDesc] = useState('')
  const [editTimeLimit, setEditTimeLimit] = useState(10)
  const [editPassing, setEditPassing] = useState(70)
  const [editQuestions, setEditQuestions] = useState([EMPTY_QUESTION()])
  const [savingQuiz, setSavingQuiz] = useState(false)

  const loadQuizzes = async () => {
    const data = await api.getQuizzes(selectedCourseId || undefined)
    setQuizzes(data)
    return data
  }

  useEffect(() => {
    const fallback = selectedCourseId || courses[0]?.id || ''
    if (!genCourseId && fallback) setGenCourseId(fallback)
    if (!editCourseId && fallback) setEditCourseId(fallback)
  }, [selectedCourseId, courses, genCourseId, editCourseId])

  useEffect(() => {
    loadQuizzes().then(() => {
      if (initialQuizId) {
        startQuiz(initialQuizId)
        onClearInitial?.()
      }
    }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCourseId, initialQuizId])

  // Load candidate sources when Auto-Generate modal opens or course changes
  useEffect(() => {
    if (!showGenModal || !genCourseId) return
    Promise.all([
      api.getDocuments(genCourseId),
      api.getVideos(genCourseId),
      api.getNotes({ courseId: genCourseId }),
    ])
      .then(([documents, videos, notes]) => {
        setSourceOptions({ documents, videos, notes })
        if (genSourceType === 'document') setGenSourceId(documents[0]?.id || '')
        else if (genSourceType === 'video') setGenSourceId(videos[0]?.id || '')
        else if (genSourceType === 'note') setGenSourceId(notes[0]?.id || '')
        else setGenSourceId('')
      })
      .catch(() => {})
  }, [showGenModal, genCourseId, genSourceType])

  // Active quiz timer
  useEffect(() => {
    if (mode !== 'take') return undefined
    const timer = setInterval(() => {
      setElapsedSeconds((s) => s + 1)
    }, 1000)
    return () => clearInterval(timer)
  }, [mode])

  const startQuiz = async (quizId, subsetQuestionIds = null) => {
    try {
      const full = await api.getQuiz(quizId)
      const qList = subsetQuestionIds
        ? full.questions.filter((q) => subsetQuestionIds.includes(q.id))
        : full.questions
      setActiveQuiz(full)
      setRunnerQuestions(qList)
      setCurrentIdx(0)
      setAnswers({})
      setElapsedSeconds(0)
      setLatestResult(null)
      setMode('take')
    } catch (err) {
      onNotify?.(err.message)
    }
  }

  const openEditor = async (quizId = null) => {
    if (quizId) {
      const full = await api.getQuiz(quizId)
      setEditId(full.id)
      setEditCourseId(full.courseId)
      setEditTitle(full.title)
      setEditDesc(full.description)
      setEditTimeLimit(full.timeLimitMinutes)
      setEditPassing(full.passingScore)
      setEditQuestions(
        full.questions.length > 0
          ? full.questions.map((q) => ({
              id: q.id,
              questionType: q.questionType,
              prompt: q.prompt,
              options: q.questionType === 'mcq' ? [...q.options, '', '', '', ''].slice(0, 4) : q.options,
              correctAnswer: q.correctAnswer,
              explanation: q.explanation,
              difficulty: q.difficulty,
            }))
          : [EMPTY_QUESTION()]
      )
    } else {
      setEditId(null)
      setEditCourseId(selectedCourseId || courses[0]?.id || '')
      setEditTitle('')
      setEditDesc('')
      setEditTimeLimit(10)
      setEditPassing(70)
      setEditQuestions([EMPTY_QUESTION()])
    }
    setMode('edit')
  }

  const handleSubmitAttempt = async () => {
    if (!activeQuiz) return
    setSubmittingAttempt(true)
    try {
      const isSubset = runnerQuestions.length !== activeQuiz.questions.length
      if (isSubset) {
        // Local grading for missed-question retry drill
        const normalize = (v) => String(v ?? '').trim().toLowerCase()
        const results = runnerQuestions.map((q) => {
          const userAnswer = answers[q.id] || ''
          const isCorrect =
            q.questionType === 'short_answer'
              ? normalize(userAnswer).includes(normalize(q.correctAnswer)) && normalize(userAnswer).length > 0
              : normalize(userAnswer) === normalize(q.correctAnswer)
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
        const score = results.filter((r) => r.isCorrect).length
        const percentage = results.length ? Number(((score / results.length) * 100).toFixed(1)) : 0
        setLatestResult({
          score,
          maxScore: results.length,
          percentage,
          passed: percentage >= activeQuiz.passingScore,
          passingScore: activeQuiz.passingScore,
          durationSeconds: elapsedSeconds,
          results,
          isPracticeRetry: true,
        })
      } else {
        const res = await api.submitQuizAttempt(activeQuiz.id, {
          answers,
          durationSeconds: elapsedSeconds,
        })
        setLatestResult(res)
        const refreshed = await api.getQuiz(activeQuiz.id)
        setActiveQuiz(refreshed)
        await loadQuizzes()
        onRefreshGlobal?.()
      }
      setMode('results')
    } catch (err) {
      onNotify?.(err.message)
    } finally {
      setSubmittingAttempt(false)
    }
  }

  const handleAutoGenerate = async (e) => {
    e.preventDefault()
    if (!genCourseId) return
    setGenerating(true)
    try {
      const created = await api.generateQuiz({
        courseId: genCourseId,
        sourceType: genSourceType,
        sourceId: genSourceType === 'course' ? null : genSourceId,
        title: genTitle,
        count: Number(genCount),
      })
      setShowGenModal(false)
      setGenTitle('')
      await loadQuizzes()
      onRefreshGlobal?.()
      onNotify?.(`Generated ${created.questions.length}-question quiz`)
      startQuiz(created.id)
    } catch (err) {
      onNotify?.(err.message)
    } finally {
      setGenerating(false)
    }
  }

  const handleSaveQuiz = async (e) => {
    e.preventDefault()
    if (!editTitle.trim() || !editCourseId) return
    const validQuestions = editQuestions
      .map((q) => ({
        ...q,
        prompt: q.prompt.trim(),
        options:
          q.questionType === 'true_false'
            ? ['True', 'False']
            : q.questionType === 'mcq'
              ? q.options.map((o) => o.trim()).filter(Boolean)
              : [],
        correctAnswer: q.correctAnswer.trim(),
        explanation: q.explanation.trim(),
      }))
      .filter((q) => q.prompt && q.correctAnswer)

    if (validQuestions.length === 0) {
      onNotify?.('Add at least one complete question with a prompt and correct answer')
      return
    }

    setSavingQuiz(true)
    try {
      const payload = {
        courseId: editCourseId,
        title: editTitle.trim(),
        description: editDesc.trim(),
        timeLimitMinutes: Number(editTimeLimit) || 0,
        passingScore: Number(editPassing) || 70,
        questions: validQuestions,
      }
      if (editId) {
        await api.updateQuiz(editId, payload)
        onNotify?.('Updated quiz')
      } else {
        await api.createQuiz(payload)
        onNotify?.('Created custom quiz')
      }
      await loadQuizzes()
      onRefreshGlobal?.()
      setMode('list')
    } catch (err) {
      onNotify?.(err.message)
    } finally {
      setSavingQuiz(false)
    }
  }

  const handleDeleteQuiz = async (quiz) => {
    if (!window.confirm(`Delete quiz "${quiz.title}" and its attempt history?`)) return
    await api.deleteQuiz(quiz.id)
    setQuizzes((prev) => prev.filter((q) => q.id !== quiz.id))
    onRefreshGlobal?.()
    onNotify?.(`Deleted "${quiz.title}"`)
  }

  const courseNameMap = Object.fromEntries(courses.map((c) => [c.id, c.title]))

  // ---------------- QUIZ RUNNER ----------------
  if (mode === 'take' && activeQuiz && runnerQuestions.length > 0) {
    const q = runnerQuestions[currentIdx]
    const answeredCount = runnerQuestions.filter((item) => String(answers[item.id] || '').trim().length > 0).length
    const progressPct = Math.round(((currentIdx + 1) / runnerQuestions.length) * 100)
    const timeLimitSec = (activeQuiz.timeLimitMinutes || 0) * 60
    const remainingSec = timeLimitSec > 0 ? Math.max(0, timeLimitSec - elapsedSeconds) : null

    return (
      <section className="quiz-runner">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18, gap: 12, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMode('list')}>
            <ArrowLeft size={14} /> Exit Quiz
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="badge mono">
              Question {currentIdx + 1} / {runnerQuestions.length}
            </span>
            <span className="badge badge-warm mono">
              <Clock size={12} /> {remainingSec !== null ? `${formatTime(remainingSec)} left` : formatTime(elapsedSeconds)}
            </span>
          </div>
        </div>

        <div className="surface-card" style={{ padding: '26px 28px', display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--accent-primary)' }}>{activeQuiz.title}</span>
              <span className="badge" style={{ textTransform: 'capitalize' }}>
                {q.questionType.replace('_', ' ')} · {q.difficulty}
              </span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
          </div>

          <h2 style={{ fontSize: 22, lineHeight: 1.4 }}>{q.prompt}</h2>

          {q.questionType === 'short_answer' ? (
            <div className="field-group">
              <label className="field-label" htmlFor="quiz-short-answer">
                Your Answer
              </label>
              <input
                id="quiz-short-answer"
                className="input"
                style={{ fontSize: 15.5, padding: '12px 14px' }}
                placeholder="Type the key concept or term…"
                value={answers[q.id] || ''}
                onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                autoFocus
              />
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {(q.options || []).map((option, idx) => {
                const isSelected = answers[q.id] === option
                const letter = String.fromCharCode(65 + idx)
                return (
                  <button
                    key={option}
                    type="button"
                    className={`option-button ${isSelected ? 'selected' : ''}`}
                    onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: option }))}
                  >
                    <span className="option-letter">{letter}</span>
                    <span style={{ fontSize: 15, lineHeight: 1.4 }}>{option}</span>
                  </button>
                )
              })}
            </div>
          )}

          {/* Question Navigator Pills */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, paddingTop: 10, borderTop: '1px solid var(--border-hairline)' }}>
            {runnerQuestions.map((item, idx) => {
              const hasAns = String(answers[item.id] || '').trim().length > 0
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`speed-pill ${idx === currentIdx ? 'active' : ''}`}
                  style={{
                    borderColor: hasAns && idx !== currentIdx ? 'var(--accent-primary)' : undefined,
                    color: hasAns && idx !== currentIdx ? 'var(--accent-primary)' : undefined,
                  }}
                  onClick={() => setCurrentIdx(idx)}
                >
                  {idx + 1}
                </button>
              )
            })}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={currentIdx === 0}
              onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
            >
              Previous
            </button>

            <span style={{ fontSize: 13, color: 'var(--ink-muted)' }}>
              {answeredCount} of {runnerQuestions.length} answered
            </span>

            {currentIdx < runnerQuestions.length - 1 ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setCurrentIdx((i) => Math.min(runnerQuestions.length - 1, i + 1))}
              >
                Next Question
              </button>
            ) : (
              <button
                id="btn-submit-quiz-attempt"
                type="button"
                className="btn btn-warm"
                onClick={handleSubmitAttempt}
                disabled={submittingAttempt}
              >
                {submittingAttempt ? 'Grading…' : 'Submit & Grade'}
              </button>
            )}
          </div>
        </div>
      </section>
    )
  }

  // ---------------- QUIZ RESULTS ----------------
  if (mode === 'results' && activeQuiz && latestResult) {
    const missedIds = latestResult.results.filter((r) => !r.isCorrect).map((r) => r.questionId)
    return (
      <section className="quiz-runner">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMode('list')}>
            <ArrowLeft size={14} /> All Quizzes
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            {missedIds.length > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-warm"
                onClick={() => startQuiz(activeQuiz.id, missedIds)}
              >
                <RotateCcw size={13} /> Retry Missed ({missedIds.length})
              </button>
            )}
            <button type="button" className="btn btn-sm btn-primary" onClick={() => startQuiz(activeQuiz.id)}>
              Retake Full Quiz
            </button>
          </div>
        </div>

        <div className="surface-card" style={{ padding: '28px 30px', marginBottom: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16 }}>
            <div>
              <span className={`badge ${latestResult.passed ? 'badge-success' : 'badge-danger'}`}>
                {latestResult.passed ? 'Mastery Achieved' : 'Needs Review'}
              </span>
              <h1 style={{ fontSize: 28, marginTop: 8 }}>{activeQuiz.title}</h1>
              <p style={{ color: 'var(--ink-secondary)', marginTop: 4 }}>
                Scored <strong>{latestResult.score}</strong> of <strong>{latestResult.maxScore}</strong> in{' '}
                <span className="mono">{formatTime(latestResult.durationSeconds)}</span> (passing threshold: {latestResult.passingScore}%)
              </p>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="serif" style={{ fontSize: 44, fontWeight: 700, color: latestResult.passed ? 'var(--status-success)' : 'var(--accent-warm)', lineHeight: 1 }}>
                {latestResult.percentage}%
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 4 }}>
                {latestResult.isPracticeRetry ? 'Practice Retry' : 'Recorded Attempt'}
              </div>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {latestResult.results.map((r, idx) => (
            <div key={r.questionId} className="surface-card" style={{ padding: '18px 20px' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                <strong style={{ fontSize: 15.5, lineHeight: 1.45 }}>
                  {idx + 1}. {r.prompt}
                </strong>
                {r.isCorrect ? (
                  <span className="badge badge-success" style={{ flexShrink: 0 }}>
                    <CheckCircle2 size={13} /> Correct
                  </span>
                ) : (
                  <span className="badge badge-danger" style={{ flexShrink: 0 }}>
                    <XCircle size={13} /> Missed
                  </span>
                )}
              </div>

              <div style={{ marginTop: 10, fontSize: 13.5, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div>
                  <span style={{ color: 'var(--ink-muted)' }}>Your answer: </span>
                  <strong style={{ color: r.isCorrect ? 'var(--status-success)' : 'var(--status-danger)' }}>
                    {r.userAnswer || '(Unanswered)'}
                  </strong>
                </div>
                {!r.isCorrect && (
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>Correct answer: </span>
                    <strong style={{ color: 'var(--status-success)' }}>{r.correctAnswer}</strong>
                  </div>
                )}
                {r.explanation && (
                  <p style={{ marginTop: 6, padding: '8px 12px', background: 'var(--bg-canvas)', borderRadius: 8, color: 'var(--ink-secondary)' }}>
                    {r.explanation}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    )
  }

  // ---------------- QUIZ BUILDER / EDITOR ----------------
  if (mode === 'edit') {
    const updateQ = (idx, patch) => {
      setEditQuestions((prev) => prev.map((q, i) => (i === idx ? { ...q, ...patch } : q)))
    }

    return (
      <section className="quiz-runner">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMode('list')}>
            <ArrowLeft size={14} /> Cancel
          </button>
          <h1 style={{ fontSize: 24 }}>{editId ? 'Edit Quiz' : 'Create Custom Quiz'}</h1>
        </div>

        <form className="form-stack" onSubmit={handleSaveQuiz}>
          <div className="surface-card" style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div className="field-group">
                <label className="field-label">Course</label>
                <select className="select" value={editCourseId} onChange={(e) => setEditCourseId(e.target.value)} required>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field-group">
                <label className="field-label">Quiz Title</label>
                <input
                  className="input"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  placeholder="e.g., Week 3 Concept Review"
                />
              </div>
            </div>

            <div className="field-group">
              <label className="field-label">Description</label>
              <input
                className="input"
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                placeholder="Topics covered by this quiz…"
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div className="field-group">
                <label className="field-label">Time Limit (minutes, 0 = untimed)</label>
                <input
                  type="number"
                  min={0}
                  max={180}
                  className="input"
                  value={editTimeLimit}
                  onChange={(e) => setEditTimeLimit(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label className="field-label">Passing Score (%)</label>
                <input
                  type="number"
                  min={10}
                  max={100}
                  className="input"
                  value={editPassing}
                  onChange={(e) => setEditPassing(e.target.value)}
                />
              </div>
            </div>
          </div>

          {editQuestions.map((q, idx) => (
            <div key={idx} className="surface-card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>Question {idx + 1}</strong>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <select
                    className="select"
                    style={{ width: 160, padding: '6px 10px', fontSize: 13 }}
                    value={q.questionType}
                    onChange={(e) => {
                      const nextType = e.target.value
                      updateQ(idx, {
                        questionType: nextType,
                        options: nextType === 'true_false' ? ['True', 'False'] : nextType === 'mcq' ? ['', '', '', ''] : [],
                        correctAnswer: nextType === 'true_false' ? 'True' : '',
                      })
                    }}
                  >
                    <option value="mcq">Multiple Choice</option>
                    <option value="true_false">True / False</option>
                    <option value="short_answer">Short Answer</option>
                  </select>
                  {editQuestions.length > 1 && (
                    <button
                      type="button"
                      className="btn btn-icon btn-danger-ghost"
                      onClick={() => setEditQuestions((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </div>

              <textarea
                className="textarea"
                rows={2}
                placeholder="Question prompt…"
                value={q.prompt}
                onChange={(e) => updateQ(idx, { prompt: e.target.value })}
                required
              />

              {q.questionType === 'mcq' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  {q.options.map((opt, optIdx) => (
                    <input
                      key={optIdx}
                      className="input"
                      placeholder={`Option ${String.fromCharCode(65 + optIdx)}`}
                      value={opt}
                      onChange={(e) => {
                        const nextOpts = [...q.options]
                        nextOpts[optIdx] = e.target.value
                        updateQ(idx, { options: nextOpts })
                      }}
                    />
                  ))}
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="field-group">
                  <label className="field-label">Correct Answer</label>
                  {q.questionType === 'true_false' ? (
                    <select
                      className="select"
                      value={q.correctAnswer || 'True'}
                      onChange={(e) => updateQ(idx, { correctAnswer: e.target.value })}
                    >
                      <option value="True">True</option>
                      <option value="False">False</option>
                    </select>
                  ) : (
                    <input
                      className="input"
                      required
                      placeholder={q.questionType === 'mcq' ? 'Must match one of the options exactly' : 'Expected concept / keyword'}
                      value={q.correctAnswer}
                      onChange={(e) => updateQ(idx, { correctAnswer: e.target.value })}
                    />
                  )}
                </div>
                <div className="field-group">
                  <label className="field-label">Explanation (shown after grading)</label>
                  <input
                    className="input"
                    placeholder="Why is this the correct answer?"
                    value={q.explanation}
                    onChange={(e) => updateQ(idx, { explanation: e.target.value })}
                  />
                </div>
              </div>
            </div>
          ))}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setEditQuestions((prev) => [...prev, EMPTY_QUESTION()])}
            >
              <Plus size={15} /> Add Question
            </button>
            <button type="submit" className="btn btn-primary" disabled={savingQuiz}>
              {savingQuiz ? 'Saving Quiz…' : 'Save Quiz'}
            </button>
          </div>
        </form>
      </section>
    )
  }

  // ---------------- QUIZ LIST ----------------
  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Quiz Center</h1>
          <p className="page-subtitle">
            Test comprehension with timed or untimed assessments, auto-generate quizzes directly from uploaded documents, video transcripts, or notes, and drill missed questions.
          </p>
        </div>
        <div className="header-actions">
          <button id="btn-auto-generate-quiz" type="button" className="btn btn-warm" onClick={() => setShowGenModal(true)}>
            <Sparkles size={15} /> Auto-Generate Quiz
          </button>
          <button id="btn-create-custom-quiz" type="button" className="btn btn-primary" onClick={() => openEditor(null)}>
            <Plus size={16} /> Custom Quiz
          </button>
        </div>
      </header>

      {quizzes.length === 0 ? (
        <div className="surface-card empty-state">
          <HelpCircle size={36} style={{ color: 'var(--accent-primary)' }} />
          <h3>No quizzes yet</h3>
          <p>Auto-generate a quiz from any uploaded document or video transcript, or craft your own custom assessment.</p>
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" className="btn btn-warm" onClick={() => setShowGenModal(true)}>
              <Sparkles size={15} /> Auto-Generate Quiz
            </button>
            <button type="button" className="btn btn-primary" onClick={() => openEditor(null)}>
              <Plus size={15} /> Custom Quiz
            </button>
          </div>
        </div>
      ) : (
        <div className="quiz-grid">
          {quizzes.map((quiz) => (
            <article key={quiz.id} className="surface-card-interactive" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span className="badge">{courseNameMap[quiz.courseId] || 'Course'}</span>
                {quiz.bestScore !== null ? (
                  <span className={`badge ${quiz.bestScore >= quiz.passingScore ? 'badge-success' : 'badge-warm'}`}>
                    <Award size={12} /> Best: {quiz.bestScore}%
                  </span>
                ) : (
                  <span className="badge badge-sage">{quiz.sourceType === 'manual' ? 'Custom' : `From ${quiz.sourceType}`}</span>
                )}
              </div>

              <h2 style={{ fontSize: 19, lineHeight: 1.3 }}>{quiz.title}</h2>
              {quiz.description && <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)' }}>{quiz.description}</p>}

              <div style={{ display: 'flex', gap: 12, fontSize: 12.5, color: 'var(--ink-muted)' }}>
                <span>{quiz.questionCount} questions</span>
                <span>·</span>
                <span>{quiz.timeLimitMinutes > 0 ? `${quiz.timeLimitMinutes} min` : 'Untimed'}</span>
                <span>·</span>
                <span>Pass ≥ {quiz.passingScore}%</span>
              </div>

              <div style={{ marginTop: 'auto', paddingTop: 12, borderTop: '1px solid var(--border-hairline)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => startQuiz(quiz.id)}
                  >
                    <Play size={13} /> Take Quiz
                  </button>
                  <button type="button" className="btn btn-sm btn-secondary" onClick={() => openEditor(quiz.id)}>
                    <Edit3 size={13} /> Edit
                  </button>
                </div>
                <button
                  type="button"
                  className="btn btn-icon btn-danger-ghost"
                  onClick={() => handleDeleteQuiz(quiz)}
                  title="Delete quiz"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {showGenModal && (
        <div className="modal-backdrop" onClick={() => setShowGenModal(false)} role="dialog" aria-modal="true">
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Auto-Generate Study Quiz</h2>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setShowGenModal(false)}>
                <X size={18} />
              </button>
            </div>

            <form className="form-stack" onSubmit={handleAutoGenerate}>
              <div className="field-group">
                <label className="field-label">Course</label>
                <select className="select" value={genCourseId} onChange={(e) => setGenCourseId(e.target.value)} required>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field-group">
                <label className="field-label">Source Material</label>
                <select className="select" value={genSourceType} onChange={(e) => setGenSourceType(e.target.value)}>
                  <option value="document">Processed Document (PDF / DOCX / MD / TXT)</option>
                  <option value="video">Video Transcript</option>
                  <option value="note">Study Note</option>
                  <option value="course">Entire Course (All Materials Combined)</option>
                </select>
              </div>

              {genSourceType !== 'course' && (
                <div className="field-group">
                  <label className="field-label">Select {genSourceType}</label>
                  <select className="select" value={genSourceId} onChange={(e) => setGenSourceId(e.target.value)} required>
                    {(genSourceType === 'document'
                      ? sourceOptions.documents
                      : genSourceType === 'video'
                        ? sourceOptions.videos
                        : sourceOptions.notes
                    ).map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 140px', gap: 12 }}>
                <div className="field-group">
                  <label className="field-label">Custom Quiz Title (optional)</label>
                  <input
                    className="input"
                    value={genTitle}
                    onChange={(e) => setGenTitle(e.target.value)}
                    placeholder="Auto-named from source"
                  />
                </div>
                <div className="field-group">
                  <label className="field-label">Questions</label>
                  <input
                    type="number"
                    min={3}
                    max={12}
                    className="input"
                    value={genCount}
                    onChange={(e) => setGenCount(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setShowGenModal(false)}>
                  Cancel
                </button>
                <button id="btn-confirm-generate-quiz" type="submit" className="btn btn-warm" disabled={generating}>
                  <Sparkles size={14} /> {generating ? 'Generating…' : 'Generate & Start'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  )
}
