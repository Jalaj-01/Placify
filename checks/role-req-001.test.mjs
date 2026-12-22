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

test('TC-ROLE-001 & TC-ROLE-004: Dashboard and Sidebar route Student, Teacher, PhD, and Admin roles properly', () => {
  const dashboardSrc = readProjectFile('client/src/pages/Dashboard.jsx')
  assert.match(dashboardSrc, /effectiveRole === 'admin'[\s\S]*navigate\('\/admin', \{ replace: true \}\)/)
  assert.match(dashboardSrc, /effectiveRole === 'teacher'[\s\S]*<TeacherDashboard/)
  assert.match(dashboardSrc, /effectiveRole === 'phd'[\s\S]*<PhdDashboard/)
  assert.match(dashboardSrc, /effectiveRole === 'student'[\s\S]*<StudentDashboard/)

  const sidebarSrc = readProjectFile('client/src/components/layout/Sidebar.jsx')
  assert.match(sidebarSrc, /if \(roleRaw === 'admin'\)\s*\{\s*return item\.roles\.includes\('admin'\)/)
  assert.match(sidebarSrc, /if \(isTeacher\)\s*\{\s*return item\.roles\.includes\('teacher'\)/)
  assert.match(sidebarSrc, /if \(isPhd\)\s*\{\s*return item\.roles\.includes\('phd'\)/)
})

test('TC-ROLE-003: setUserRole rejects admin self-assignment and unapproved teacher promotion', () => {
  const firestoreSrc = readProjectFile('client/src/services/firestoreService.js')
  assert.match(firestoreSrc, /if \(role === 'admin'\)[\s\S]*throw new Error\('Unauthorized role assignment/)
  assert.match(firestoreSrc, /if \(role === 'teacher'\)[\s\S]*checkTeacherAuthorization\(cleanEmail\)/)
})

test('TC-ROLE-005: AdminGuard restricts /admin to super-admin or profile.role === admin', () => {
  const guardSrc = readProjectFile('client/src/components/auth/AdminGuard.jsx')
  assert.match(guardSrc, /const isAdmin = isSuperAdmin\(user\?\.email\) \|\| profile\?\.role === 'admin'/)
  assert.match(guardSrc, /if \(!user \|\| !isAdmin\)\s*\{\s*return <Navigate to="\/dashboard" replace \/>/)
})

test('TC-ROLE-006: Tampered localStorage placify_active_role is ignored for non-admins across UI', () => {
  const dashboardSrc = readProjectFile('client/src/pages/Dashboard.jsx')
  assert.match(dashboardSrc, /if \(isAdmin\)\s*\{\s*rawRole = \(activeRole \|\| 'admin'\)/)

  const sidebarSrc = readProjectFile('client/src/components/layout/Sidebar.jsx')
  assert.match(sidebarSrc, /if \(isAdmin\)\s*\{\s*roleRaw = \(activeRoleOverride \|\| 'admin'\)/)

  const bookmarksSrc = readProjectFile('client/src/pages/Bookmarks.jsx')
  assert.match(bookmarksSrc, /isAdmin \? \(activeRoleOverride \|\| 'admin'\) : \(profile\?\.role \|\| 'student'\)/)

  const aiChatSrc = readProjectFile('client/src/hooks/useAIChat.js')
  assert.match(aiChatSrc, /const isAdmin = storedProfile\?\.role === 'admin'/)

  const simSrc = readProjectFile('client/src/components/admin/RoleSimulatorCapsule.jsx')
  assert.match(simSrc, /if \(!isAdmin\) return null/)
})
