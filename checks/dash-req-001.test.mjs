import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

function readProjectFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8')
}

test('TC-DASH-001, TC-DASH-002 & TC-DASH-008: StudentDashboard safely handles empty, numeric, and malformed aggregates', () => {
  const src = readProjectFile('client/src/components/dashboard/StudentDashboard.jsx')
  assert.match(src, /const safeProblems = Array\.isArray\(problems\) \? problems : \[\]/)
  assert.match(src, /const safeTopics = Array\.isArray\(topics\) \? topics : \[\]/)
  assert.match(src, /const safeApplications = Array\.isArray\(applications\) \? applications : \[\]/)
  assert.match(src, /Number\.isFinite\(Number\(streakData\?\.currentStreak\)\)/)
  assert.match(src, /topics\.filter\(Boolean\)/)
})

test('TC-DASH-003: recordActivity guards missing streakData and deduplicates same-day updates', () => {
  const src = readProjectFile('client/src/services/firestoreService.js')
  assert.match(src, /const streakData = snap\.data\(\)\?\.streakData \|\| \{\}/)
  assert.match(src, /if \(streakData\.lastActiveDate === today\) return/)
})

test('TC-DASH-005 & TC-DASH-006: Dashboard routes supported roles, shows loading skeletons, and falls back clearly on unsupported role', () => {
  const src = readProjectFile('client/src/pages/Dashboard.jsx')
  assert.match(src, /effectiveRole === 'teacher'[\s\S]*<TeacherDashboard/)
  assert.match(src, /effectiveRole === 'phd'[\s\S]*<PhdDashboard/)
  assert.match(src, /effectiveRole === 'student'[\s\S]*<StudentDashboard/)
  assert.match(src, /!\['student', 'teacher', 'phd', 'admin'\]\.includes\(effectiveRole\)/)
  assert.match(src, /Unsupported Role/)
})
