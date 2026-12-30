import path from 'node:path'
import { createApp } from './app.js'
import { seedDatabaseIfEmpty } from './seed.js'

const PORT = Number(process.env.PORT || 3001)
const DB_PATH = process.env.LMS_DB_PATH || path.resolve(process.cwd(), 'data', 'lms.db')
const UPLOAD_DIR = process.env.LMS_UPLOAD_DIR || path.resolve(process.cwd(), 'uploads')

const { app, db, uploadDir } = await createApp({ dbPath: DB_PATH, uploadDir: UPLOAD_DIR })

await seedDatabaseIfEmpty(db, uploadDir)

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Athenaeum LMS API listening on http://localhost:${PORT}`)
})
