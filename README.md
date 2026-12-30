# Athenaeum — Personal Learning Management Studio

A full-stack Learning Management System designed to process lecture video files, parse study documents (`.pdf`, `.docx`, `.md`, `.txt`), capture timestamped Markdown notes, and run interactive quizzes with automatic question generation.

## Features

- **Course Library & Progress Tracking**: Organize videos, documents, notes, and quizzes into courses with completion metrics and mastery tracking.
- **Video Studio**:
  - Upload `.mp4`, `.webm`, `.mov`, and `.mkv` video files with HTTP 206 Partial Content range streaming.
  - Pure-JS MP4 metadata probing + automatic Canvas poster thumbnail generation.
  - Playback speed controls (`0.75x`–`2x`), `±10s` seek, chapter bookmarking, and watch-progress persistence.
  - WebVTT (`.vtt`) and SubRip (`.srt`) transcript parsing with synchronized highlighting, search, and one-click quote to notes.
  - Live **Capture Frame** snapshots embedded directly into Markdown study notes.
- **Document Reader**:
  - Real server-side processing for **PDF** (`pdf-parse`), **Word `.docx`** (`mammoth`), **Markdown** (`marked`), and **plain text**.
  - Automatic Table of Contents outline extraction, word count, reading time, key concept extraction, and extractive study digest.
  - In-document search with highlighting, original file view, and highlight-to-quote into side notes.
- **Notes Studio & Split-Screen Drawer**:
  - Write, Split, and Preview Markdown modes with auto-save, pinning, tags, search, and `.md` export.
  - Clickable `[MM:SS]` timestamp chips that jump directly back to the linked lecture video.
- **Quiz System**:
  - **Auto-Generate Quizzes** directly from any processed document, video transcript, note, or entire course (Multiple Choice, True/False, and Short Answer).
  - **Custom Quiz Builder** with configurable time limits, passing scores, and per-question explanations.
  - Interactive timed runner, grading breakdown, persistent attempt history, and **Retry Missed Questions** practice mode.
- **Unified Global Search (`⌘K` / `Ctrl+K`)**: Instant search across courses, video transcripts, extracted document text, notes, and quizzes.

## Getting Started

Requires **Node.js 18+** (uses built-in `node:sqlite` on Node 22.5+ and automatically falls back to portable WebAssembly `sql.js` on Node 18/20/21).

```bash
# Install dependencies
npm install

# Run development servers (Express API on :3001 + Vite frontend on :5173)
npm run dev

# Run automated backend & processing tests
npm test

# Build production bundle and run unified server on :3001
npm run build
npm start
```
