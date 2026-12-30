import fs from 'node:fs'
import path from 'node:path'

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), 'data')

const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS courses (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    category TEXT DEFAULT 'General',
    cover_url TEXT DEFAULT '',
    color_accent TEXT DEFAULT '#1E5645',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS videos (
    id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    file_path TEXT NOT NULL,
    original_name TEXT NOT NULL,
    mime_type TEXT DEFAULT 'video/mp4',
    file_size INTEGER DEFAULT 0,
    duration_seconds REAL DEFAULT 0,
    width INTEGER DEFAULT 0,
    height INTEGER DEFAULT 0,
    thumbnail_url TEXT DEFAULT '',
    transcript_json TEXT DEFAULT '[]',
    chapters_json TEXT DEFAULT '[]',
    watched_seconds REAL DEFAULT 0,
    completed INTEGER DEFAULT 0,
    processing_status TEXT DEFAULT 'ready',
    created_at TEXT NOT NULL,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL,
    title TEXT NOT NULL,
    file_path TEXT NOT NULL,
    original_name TEXT NOT NULL,
    file_type TEXT NOT NULL,
    mime_type TEXT DEFAULT 'text/plain',
    file_size INTEGER DEFAULT 0,
    page_count INTEGER DEFAULT 1,
    word_count INTEGER DEFAULT 0,
    reading_minutes INTEGER DEFAULT 1,
    extracted_text TEXT DEFAULT '',
    rendered_html TEXT DEFAULT '',
    outline_json TEXT DEFAULT '[]',
    keywords_json TEXT DEFAULT '[]',
    summary TEXT DEFAULT '',
    read_progress REAL DEFAULT 0,
    completed INTEGER DEFAULT 0,
    processing_status TEXT DEFAULT 'ready',
    created_at TEXT NOT NULL,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL,
    video_id TEXT,
    document_id TEXT,
    title TEXT NOT NULL,
    content TEXT DEFAULT '',
    tags_json TEXT DEFAULT '[]',
    pinned INTEGER DEFAULT 0,
    timestamp_seconds REAL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
    FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE SET NULL,
    FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS quizzes (
    id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL,
    source_type TEXT DEFAULT 'manual',
    source_id TEXT,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    time_limit_minutes INTEGER DEFAULT 0,
    passing_score INTEGER DEFAULT 70,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS quiz_questions (
    id TEXT PRIMARY KEY,
    quiz_id TEXT NOT NULL,
    question_type TEXT NOT NULL,
    prompt TEXT NOT NULL,
    options_json TEXT DEFAULT '[]',
    correct_answer TEXT NOT NULL,
    explanation TEXT DEFAULT '',
    difficulty TEXT DEFAULT 'medium',
    order_index INTEGER DEFAULT 0,
    FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS quiz_attempts (
    id TEXT PRIMARY KEY,
    quiz_id TEXT NOT NULL,
    score INTEGER NOT NULL,
    max_score INTEGER NOT NULL,
    percentage REAL NOT NULL,
    passed INTEGER NOT NULL,
    answers_json TEXT DEFAULT '[]',
    duration_seconds INTEGER DEFAULT 0,
    completed_at TEXT NOT NULL,
    FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_videos_course ON videos(course_id);
  CREATE INDEX IF NOT EXISTS idx_documents_course ON documents(course_id);
  CREATE INDEX IF NOT EXISTS idx_notes_course ON notes(course_id);
  CREATE INDEX IF NOT EXISTS idx_quizzes_course ON quizzes(course_id);
  CREATE INDEX IF NOT EXISTS idx_questions_quiz ON quiz_questions(quiz_id);
  CREATE INDEX IF NOT EXISTS idx_attempts_quiz ON quiz_attempts(quiz_id);
`

/**
 * Compatibility wrapper around sql.js (WASM SQLite) exposing the same
 * synchronous exec/prepare API as Node 22's node:sqlite DatabaseSync.
 */
export async function createSqlJsDatabase(dbPath) {
  const { default: initSqlJs } = await import('sql.js')
  const SQL = await initSqlJs()

  const existingBuffer =
    dbPath !== ':memory:' && fs.existsSync(dbPath) ? fs.readFileSync(dbPath) : null
  const rawDb = existingBuffer ? new SQL.Database(existingBuffer) : new SQL.Database()

  const persist = () => {
    if (dbPath === ':memory:') return
    const data = rawDb.export()
    fs.writeFileSync(dbPath, Buffer.from(data))
  }

  const normalizeParams = (params) =>
    params.map((p) => (p === undefined ? null : p))

  const adapter = {
    engine: 'sql.js',
    exec(sql) {
      rawDb.run(sql)
      persist()
    },
    prepare(sql) {
      return {
        get(...params) {
          const stmt = rawDb.prepare(sql)
          try {
            if (params.length > 0) stmt.bind(normalizeParams(params))
            if (!stmt.step()) return undefined
            return stmt.getAsObject()
          } finally {
            stmt.free()
          }
        },
        all(...params) {
          const stmt = rawDb.prepare(sql)
          const rows = []
          try {
            if (params.length > 0) stmt.bind(normalizeParams(params))
            while (stmt.step()) {
              rows.push(stmt.getAsObject())
            }
            return rows
          } finally {
            stmt.free()
          }
        },
        run(...params) {
          const stmt = rawDb.prepare(sql)
          try {
            if (params.length > 0) stmt.bind(normalizeParams(params))
            stmt.step()
            const changes = rawDb.getRowsModified()
            persist()
            return { changes }
          } finally {
            stmt.free()
          }
        },
      }
    },
  }

  adapter.exec('PRAGMA foreign_keys = ON;')
  adapter.exec(SCHEMA_SQL)
  return adapter
}

export async function createDatabase(
  dbPath = path.join(DEFAULT_DATA_DIR, 'lms.db'),
  { forceSqlJs = false } = {}
) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  }

  if (!forceSqlJs) {
    try {
      const { DatabaseSync } = await import('node:sqlite')
      const db = new DatabaseSync(dbPath)
      db.exec('PRAGMA journal_mode = WAL;')
      db.exec('PRAGMA foreign_keys = ON;')
      db.exec(SCHEMA_SQL)
      return db
    } catch {
      // Fall back to portable sql.js WASM SQLite on Node 18/20/21
    }
  }

  return createSqlJsDatabase(dbPath)
}

export function safeJsonParse(str, fallback) {
  if (!str) return fallback
  try {
    return JSON.parse(str)
  } catch {
    return fallback
  }
}
