import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  BookmarkPlus,
  CheckCircle2,
  Captions,
  Film,
  NotebookPen,
  Play,
  RotateCcw,
  RotateCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { api, formatBytes, formatTime } from '../api.js'
import SideNotesDrawer from './SideNotesDrawer.jsx'

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2]

export default function VideoStudioView({
  courses,
  selectedCourseId,
  initialVideoId = null,
  initialSeekSeconds = null,
  initialOpenUpload = false,
  onClearInitial,
  onOpenQuiz,
  onRefreshGlobal,
  onNotify,
}) {
  const [videos, setVideos] = useState([])
  const [activeVideo, setActiveVideo] = useState(null)
  const [showUpload, setShowUpload] = useState(initialOpenUpload)
  const [showSideNotes, setShowSideNotes] = useState(true)
  const [currentTime, setCurrentTime] = useState(0)
  const [playbackRate, setPlaybackRate] = useState(1)
  const [transcriptQuery, setTranscriptQuery] = useState('')
  const [pendingNoteInsert, setPendingNoteInsert] = useState(null)
  const [chapterInput, setChapterInput] = useState('')
  const [showChapterForm, setShowChapterForm] = useState(false)
  const [generatingQuiz, setGeneratingQuiz] = useState(false)

  // Upload form state
  const [uploadCourseId, setUploadCourseId] = useState(selectedCourseId || courses[0]?.id || '')
  const [uploadTitle, setUploadTitle] = useState('')
  const [uploadDesc, setUploadDesc] = useState('')
  const [videoFile, setVideoFile] = useState(null)
  const [subtitleFile, setSubtitleFile] = useState(null)
  const [uploading, setUploading] = useState(false)

  const videoRef = useRef(null)
  const lastSavedTimeRef = useRef(0)
  const pendingSeekRef = useRef(initialSeekSeconds)

  const loadVideos = async () => {
    const data = await api.getVideos(selectedCourseId || undefined)
    setVideos(data)
    return data
  }

  useEffect(() => {
    if (!uploadCourseId && (selectedCourseId || courses[0]?.id)) {
      setUploadCourseId(selectedCourseId || courses[0]?.id)
    }
  }, [selectedCourseId, courses, uploadCourseId])

  useEffect(() => {
    loadVideos().then((list) => {
      if (initialVideoId) {
        const match = list.find((v) => v.id === initialVideoId)
        if (match) {
          setActiveVideo(match)
          pendingSeekRef.current = initialSeekSeconds
        } else {
          api.getVideo(initialVideoId).then((v) => {
            setActiveVideo(v)
            pendingSeekRef.current = initialSeekSeconds
          }).catch(() => {})
        }
        onClearInitial?.()
      }
    }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCourseId, initialVideoId])

  useEffect(() => {
    if (initialOpenUpload) {
      setShowUpload(true)
      onClearInitial?.()
    }
  }, [initialOpenUpload, onClearInitial])

  const handleLoadedMetadata = () => {
    const el = videoRef.current
    if (!el || !activeVideo) return

    if (typeof pendingSeekRef.current === 'number' && pendingSeekRef.current >= 0) {
      el.currentTime = pendingSeekRef.current
      pendingSeekRef.current = null
    } else if (activeVideo.watchedSeconds > 1 && activeVideo.watchedSeconds < el.duration - 2) {
      el.currentTime = activeVideo.watchedSeconds
    }

    // Enrich missing duration/dimensions/thumbnail automatically using Canvas API
    if (!activeVideo.thumbnailUrl || !activeVideo.durationSeconds) {
      const targetTime = Math.min(2, Math.max(0.2, el.duration * 0.15 || 0.2))
      const capturePoster = () => {
        try {
          const canvas = document.createElement('canvas')
          canvas.width = Math.min(640, el.videoWidth || 640)
          canvas.height = Math.round(canvas.width * ((el.videoHeight || 360) / (el.videoWidth || 640)))
          const ctx = canvas.getContext('2d')
          ctx.drawImage(el, 0, 0, canvas.width, canvas.height)
          const dataUrl = canvas.toDataURL('image/jpeg', 0.82)
          api
            .saveVideoThumbnail(activeVideo.id, {
              dataUrl,
              durationSeconds: Number(el.duration.toFixed(2)),
              width: el.videoWidth,
              height: el.videoHeight,
            })
            .then((updated) => {
              setActiveVideo(updated)
              setVideos((prev) => prev.map((v) => (v.id === updated.id ? updated : v)))
            })
            .catch(() => {})
        } catch {
          // Ignore canvas capture errors
        }
      }

      if (el.readyState >= 2) {
        setTimeout(capturePoster, 300)
      } else {
        el.addEventListener('loadeddata', () => setTimeout(capturePoster, 300), { once: true })
      }
      void targetTime
    }
  }

  const handleTimeUpdate = () => {
    const el = videoRef.current
    if (!el || !activeVideo) return
    setCurrentTime(el.currentTime)
    if (Math.abs(el.currentTime - lastSavedTimeRef.current) >= 5) {
      lastSavedTimeRef.current = el.currentTime
      api
        .updateVideo(activeVideo.id, {
          watchedSeconds: Number(el.currentTime.toFixed(1)),
          durationSeconds: el.duration || activeVideo.durationSeconds,
        })
        .then((updated) => {
          setVideos((prev) => prev.map((v) => (v.id === updated.id ? updated : v)))
          if (updated.completed !== activeVideo.completed) {
            setActiveVideo(updated)
            onRefreshGlobal?.()
          }
        })
        .catch(() => {})
    }
  }

  const seekTo = (seconds) => {
    const el = videoRef.current
    if (!el) return
    el.currentTime = Math.max(0, Math.min(seconds, el.duration || seconds))
    el.play?.().catch(() => {})
  }

  const handleSetSpeed = (rate) => {
    setPlaybackRate(rate)
    if (videoRef.current) {
      videoRef.current.playbackRate = rate
    }
  }

  const handleCaptureFrame = async () => {
    const el = videoRef.current
    if (!el || !activeVideo) return null
    const canvas = document.createElement('canvas')
    canvas.width = el.videoWidth || 960
    canvas.height = el.videoHeight || 540
    const ctx = canvas.getContext('2d')
    ctx.drawImage(el, 0, 0, canvas.width, canvas.height)
    const dataUrl = canvas.toDataURL('image/jpeg', 0.86)
    const saved = await api.captureVideoFrame(activeVideo.id, dataUrl)
    return { url: saved.url, timestampLabel: formatTime(el.currentTime) }
  }

  const handleAddChapter = async (e) => {
    e.preventDefault()
    if (!chapterInput.trim() || !activeVideo) return
    const nextChapters = [
      ...(activeVideo.chapters || []),
      {
        id: `ch-${Date.now()}`,
        time: Math.floor(currentTime),
        title: chapterInput.trim(),
      },
    ].sort((a, b) => a.time - b.time)

    const updated = await api.updateVideo(activeVideo.id, { chapters: nextChapters })
    setActiveVideo(updated)
    setVideos((prev) => prev.map((v) => (v.id === updated.id ? updated : v)))
    setChapterInput('')
    setShowChapterForm(false)
    onNotify?.(`Added chapter marker at ${formatTime(currentTime)}`)
  }

  const handleToggleComplete = async () => {
    if (!activeVideo) return
    const updated = await api.updateVideo(activeVideo.id, { completed: !activeVideo.completed })
    setActiveVideo(updated)
    setVideos((prev) => prev.map((v) => (v.id === updated.id ? updated : v)))
    onRefreshGlobal?.()
    onNotify?.(updated.completed ? 'Marked lecture complete' : 'Marked lecture in progress')
  }

  const handleSubtitleAttach = async (file) => {
    if (!file || !activeVideo) return
    const fd = new FormData()
    fd.append('subtitle', file)
    try {
      const updated = await api.uploadSubtitles(activeVideo.id, fd)
      setActiveVideo(updated)
      setVideos((prev) => prev.map((v) => (v.id === updated.id ? updated : v)))
      onNotify?.(`Processed ${updated.transcript.length} transcript cues`)
    } catch (err) {
      onNotify?.(err.message)
    }
  }

  const handleUploadSubmit = async (e) => {
    e.preventDefault()
    if (!videoFile || !uploadCourseId) return
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('video', videoFile)
      if (subtitleFile) fd.append('subtitle', subtitleFile)
      fd.append('courseId', uploadCourseId)
      fd.append('title', uploadTitle)
      fd.append('description', uploadDesc)

      const created = await api.uploadVideo(fd)
      setVideos((prev) => [created, ...prev])
      setActiveVideo(created)
      setShowUpload(false)
      setVideoFile(null)
      setSubtitleFile(null)
      setUploadTitle('')
      setUploadDesc('')
      onRefreshGlobal?.()
      onNotify?.(`Processed video "${created.title}"`)
    } catch (err) {
      onNotify?.(err.message)
    } finally {
      setUploading(false)
    }
  }

  const handleDeleteVideo = async (video) => {
    if (!window.confirm(`Delete video "${video.title}"?`)) return
    await api.deleteVideo(video.id)
    setVideos((prev) => prev.filter((v) => v.id !== video.id))
    if (activeVideo?.id === video.id) setActiveVideo(null)
    onRefreshGlobal?.()
    onNotify?.(`Deleted "${video.title}"`)
  }

  const handleGenerateQuizFromVideo = async () => {
    if (!activeVideo) return
    setGeneratingQuiz(true)
    try {
      const quiz = await api.generateQuiz({
        courseId: activeVideo.courseId,
        sourceType: 'video',
        sourceId: activeVideo.id,
        title: `Lecture Quiz: ${activeVideo.title}`,
        count: 5,
      })
      onRefreshGlobal?.()
      onNotify?.(`Generated ${quiz.questions.length}-question quiz from video transcript`)
      onOpenQuiz?.(quiz.id)
    } catch (err) {
      onNotify?.(err.message)
    } finally {
      setGeneratingQuiz(false)
    }
  }

  const filteredTranscript = (activeVideo?.transcript || []).filter(
    (cue) => !transcriptQuery.trim() || cue.text.toLowerCase().includes(transcriptQuery.toLowerCase())
  )

  const courseNameMap = Object.fromEntries(courses.map((c) => [c.id, c.title]))

  // Active Video Player Workspace
  if (activeVideo) {
    return (
      <section>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setActiveVideo(null)}>
              <ArrowLeft size={14} /> All Videos
            </button>
            <div>
              <h1 style={{ fontSize: 23, lineHeight: 1.2 }}>{activeVideo.title}</h1>
              <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 2 }}>
                {courseNameMap[activeVideo.courseId] || 'Course'}
                {activeVideo.width > 0 ? ` · ${activeVideo.width}×${activeVideo.height}` : ''}
                {activeVideo.fileSize ? ` · ${formatBytes(activeVideo.fileSize)}` : ''}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${activeVideo.completed ? 'btn-primary' : 'btn-secondary'}`}
              onClick={handleToggleComplete}
            >
              <CheckCircle2 size={14} /> {activeVideo.completed ? 'Completed' : 'Mark Complete'}
            </button>
            {activeVideo.transcript?.length > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-warm"
                onClick={handleGenerateQuizFromVideo}
                disabled={generatingQuiz}
              >
                <Sparkles size={14} /> {generatingQuiz ? 'Generating…' : 'Quiz from Transcript'}
              </button>
            )}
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
            <div className="video-stage">
              <video
                ref={videoRef}
                key={activeVideo.id}
                className="video-element"
                src={activeVideo.streamUrl}
                poster={activeVideo.thumbnailUrl || undefined}
                controls
                crossOrigin="anonymous"
                onLoadedMetadata={handleLoadedMetadata}
                onTimeUpdate={handleTimeUpdate}
              />

              <div className="video-toolbar">
                <div className="video-controls-group">
                  <button type="button" className="btn btn-sm btn-secondary" onClick={() => seekTo(currentTime - 10)}>
                    <RotateCcw size={13} /> -10s
                  </button>
                  <button type="button" className="btn btn-sm btn-secondary" onClick={() => seekTo(currentTime + 10)}>
                    <RotateCw size={13} /> +10s
                  </button>
                  <span className="mono" style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginLeft: 4 }}>
                    {formatTime(currentTime)} / {formatTime(activeVideo.durationSeconds)}
                  </span>
                </div>

                <div className="video-controls-group">
                  {SPEED_OPTIONS.map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      className={`speed-pill ${playbackRate === rate ? 'active' : ''}`}
                      onClick={() => handleSetSpeed(rate)}
                    >
                      {rate}x
                    </button>
                  ))}
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={() => setShowChapterForm((v) => !v)}
                    title="Add chapter bookmark at current timestamp"
                  >
                    <BookmarkPlus size={14} /> Chapter
                  </button>
                </div>
              </div>
            </div>

            {showChapterForm && (
              <form
                onSubmit={handleAddChapter}
                className="surface-card"
                style={{ padding: 14, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}
              >
                <span className="badge badge-warm mono">{formatTime(currentTime)}</span>
                <input
                  className="input"
                  style={{ flex: 1, minWidth: 200 }}
                  placeholder="Chapter title (e.g., Backpropagation Derivation)"
                  value={chapterInput}
                  onChange={(e) => setChapterInput(e.target.value)}
                  autoFocus
                />
                <button type="submit" className="btn btn-sm btn-primary">
                  Save Bookmark
                </button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowChapterForm(false)}>
                  Cancel
                </button>
              </form>
            )}

            {activeVideo.chapters?.length > 0 && (
              <div>
                <div className="nav-section-label" style={{ paddingLeft: 2 }}>
                  Chapters &amp; Bookmarks
                </div>
                <div className="chapters-strip">
                  {activeVideo.chapters.map((ch, idx) => {
                    const nextCh = activeVideo.chapters[idx + 1]
                    const isActive = currentTime >= ch.time && (!nextCh || currentTime < nextCh.time)
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        className={`chapter-chip ${isActive ? 'active' : ''}`}
                        onClick={() => seekTo(ch.time)}
                      >
                        <span className="mono" style={{ fontSize: 11.5, color: 'var(--accent-warm)' }}>
                          {formatTime(ch.time)}
                        </span>
                        <span>{ch.title}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Synchronized Interactive Transcript */}
            <div className="surface-card" style={{ padding: 18 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Captions size={17} style={{ color: 'var(--accent-primary)' }} />
                  <h2 style={{ fontSize: 18 }}>Interactive Transcript</h2>
                  <span className="badge">{activeVideo.transcript?.length || 0} cues</span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {activeVideo.transcript?.length > 0 && (
                    <div style={{ position: 'relative' }}>
                      <Search
                        size={14}
                        style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--ink-muted)' }}
                      />
                      <input
                        className="input"
                        style={{ padding: '6px 10px 6px 30px', fontSize: 13, width: 210 }}
                        placeholder="Search transcript…"
                        value={transcriptQuery}
                        onChange={(e) => setTranscriptQuery(e.target.value)}
                      />
                    </div>
                  )}
                  <label className="btn btn-sm btn-secondary" style={{ cursor: 'pointer' }}>
                    <Upload size={13} /> Upload .vtt/.srt
                    <input
                      type="file"
                      accept=".vtt,.srt"
                      hidden
                      onChange={(e) => handleSubtitleAttach(e.target.files?.[0])}
                    />
                  </label>
                </div>
              </div>

              {filteredTranscript.length === 0 ? (
                <p style={{ color: 'var(--ink-muted)', fontSize: 13.5 }}>
                  {activeVideo.transcript?.length
                    ? 'No transcript lines match your search.'
                    : 'Attach a WebVTT (.vtt) or SubRip (.srt) caption file to unlock clickable transcript sync and automatic quiz generation.'}
                </p>
              ) : (
                <div className="transcript-panel">
                  {filteredTranscript.map((cue) => {
                    const isCurrent = currentTime >= cue.start && currentTime <= cue.end
                    return (
                      <div
                        key={cue.id}
                        className={`transcript-cue ${isCurrent ? 'active' : ''}`}
                        style={{ alignItems: 'start' }}
                      >
                        <button
                          type="button"
                          onClick={() => seekTo(cue.start)}
                          className="transcript-time"
                          style={{ border: 'none', background: 'none', textAlign: 'left', padding: 0 }}
                        >
                          {formatTime(cue.start)}
                        </button>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
                          <span
                            onClick={() => seekTo(cue.start)}
                            style={{ cursor: 'pointer', fontSize: 14, lineHeight: 1.5 }}
                          >
                            {cue.text}
                          </span>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ padding: '2px 7px', fontSize: 11.5, flexShrink: 0 }}
                            onClick={() => {
                              setShowSideNotes(true)
                              setPendingNoteInsert(`> [${formatTime(cue.start)}] "${cue.text}"`)
                            }}
                            title="Send quote to Study Notes"
                          >
                            + Note
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>

          {showSideNotes && (
            <SideNotesDrawer
              courseId={activeVideo.courseId}
              videoId={activeVideo.id}
              contextTitle={activeVideo.title}
              getCurrentTimestamp={() => videoRef.current?.currentTime || currentTime}
              onCaptureFrame={handleCaptureFrame}
              onSeekTimestamp={seekTo}
              pendingInsert={pendingNoteInsert}
              onConsumePendingInsert={() => setPendingNoteInsert(null)}
              onNotify={onNotify}
            />
          )}
        </div>
      </section>
    )
  }

  // Video Library Gallery
  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Video Studio</h1>
          <p className="page-subtitle">
            Upload lecture recordings (.mp4, .webm, .mov) with optional .vtt/.srt transcripts for range streaming, chapter bookmarks, frame capture, and timestamped notes.
          </p>
        </div>
        <div className="header-actions">
          <button id="btn-open-video-upload" type="button" className="btn btn-primary" onClick={() => setShowUpload(true)}>
            <Upload size={15} /> Upload Video
          </button>
        </div>
      </header>

      {videos.length === 0 ? (
        <div className="surface-card empty-state">
          <Film size={36} style={{ color: 'var(--accent-primary)' }} />
          <h3>No lecture videos yet</h3>
          <p>Upload an MP4, WebM, or MOV video file to start watching with synchronized transcripts and timestamped notes.</p>
          <button type="button" className="btn btn-primary" onClick={() => setShowUpload(true)}>
            <Upload size={15} /> Upload First Video
          </button>
        </div>
      ) : (
        <div className="media-grid">
          {videos.map((vid) => {
            const pct = vid.durationSeconds > 0 ? Math.min(100, Math.round((vid.watchedSeconds / vid.durationSeconds) * 100)) : 0
            return (
              <article key={vid.id} className="surface-card-interactive" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                <div
                  className="video-thumb-box"
                  style={{ cursor: 'pointer' }}
                  onClick={() => setActiveVideo(vid)}
                >
                  {vid.thumbnailUrl ? (
                    <img src={vid.thumbnailUrl} alt={vid.title} />
                  ) : (
                    <div style={{ width: '100%', height: '100%', display: 'grid', placeItems: 'center', color: 'rgba(255,255,255,0.75)' }}>
                      <Play size={36} />
                    </div>
                  )}
                  <span className="video-duration-tag">
                    {vid.durationSeconds > 0 ? formatTime(vid.durationSeconds) : 'Video'}
                  </span>
                </div>

                <div style={{ padding: '16px 18px 18px', display: 'flex', flexDirection: 'column', gap: 10, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span className="badge">{courseNameMap[vid.courseId] || 'Course'}</span>
                    {vid.completed && (
                      <span className="badge badge-success">
                        <CheckCircle2 size={12} /> Completed
                      </span>
                    )}
                  </div>

                  <h2 style={{ fontSize: 18, cursor: 'pointer' }} onClick={() => setActiveVideo(vid)}>
                    {vid.title}
                  </h2>

                  {vid.description && (
                    <p style={{ fontSize: 13, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>{vid.description}</p>
                  )}

                  <div style={{ display: 'flex', gap: 10, fontSize: 12, color: 'var(--ink-muted)' }}>
                    <span>{vid.transcript?.length || 0} transcript cues</span>
                    <span>·</span>
                    <span>{vid.chapters?.length || 0} chapters</span>
                  </div>

                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${vid.completed ? 100 : pct}%` }} />
                  </div>

                  <div style={{ marginTop: 'auto', paddingTop: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <button type="button" className="btn btn-sm btn-primary" onClick={() => setActiveVideo(vid)}>
                      <Play size={13} /> Watch &amp; Study
                    </button>
                    <button
                      type="button"
                      className="btn btn-icon btn-danger-ghost"
                      onClick={() => handleDeleteVideo(vid)}
                      title="Delete video"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {showUpload && (
        <div className="modal-backdrop" onClick={() => setShowUpload(false)} role="dialog" aria-modal="true">
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Upload &amp; Process Video</h2>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setShowUpload(false)}>
                <X size={18} />
              </button>
            </div>

            <form className="form-stack" onSubmit={handleUploadSubmit}>
              <div className="field-group">
                <label className="field-label" htmlFor="video-course-select">
                  Course
                </label>
                <select
                  id="video-course-select"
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
                <span className="field-label">Video File (.mp4, .webm, .mov, .mkv)</span>
                <label className="dropzone">
                  <Film size={24} style={{ color: 'var(--accent-primary)' }} />
                  <strong>{videoFile ? videoFile.name : 'Choose a video file to process'}</strong>
                  <span className="field-hint">
                    {videoFile ? formatBytes(videoFile.size) : 'Metadata, streaming chunks, and poster frame are extracted automatically'}
                  </span>
                  <input
                    id="video-file-input"
                    type="file"
                    accept="video/*"
                    hidden
                    required
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      setVideoFile(f || null)
                      if (f && !uploadTitle) {
                        setUploadTitle(f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '))
                      }
                    }}
                  />
                </label>
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="video-title-input">
                  Lecture Title
                </label>
                <input
                  id="video-title-input"
                  className="input"
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  placeholder="Auto-filled from file name"
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="video-desc-input">
                  Summary / Notes
                </label>
                <textarea
                  id="video-desc-input"
                  className="textarea"
                  rows={2}
                  value={uploadDesc}
                  onChange={(e) => setUploadDesc(e.target.value)}
                  placeholder="Optional overview of topics covered…"
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="video-sub-input">
                  Optional Transcript / Captions (.vtt or .srt)
                </label>
                <input
                  id="video-sub-input"
                  type="file"
                  accept=".vtt,.srt"
                  className="input"
                  onChange={(e) => setSubtitleFile(e.target.files?.[0] || null)}
                />
              </div>

              <div className="form-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setShowUpload(false)}>
                  Cancel
                </button>
                <button id="btn-submit-video" type="submit" className="btn btn-primary" disabled={!videoFile || uploading}>
                  {uploading ? 'Processing Video…' : 'Upload & Process'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  )
}
