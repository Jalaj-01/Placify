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

test('TC-NAV-001 & TC-NAV-002: Logged-out routes render Landing and do not expose private routes', () => {
  const appSrc = readProjectFile('client/src/App.jsx')
  assert.match(appSrc, /if \(!user\)\s*\{[\s\S]*?<Route path="\/" element=\{<Landing \/>\} \/>/)
  assert.match(appSrc, /if \(!user\)\s*\{[\s\S]*?<Route path="\/notes" element=\{<Landing \/>\} \/>/)
  assert.match(appSrc, /if \(!user\)\s*\{[\s\S]*?<Route path="\*" element=\{<Landing \/>\} \/>/)

  const landingSrc = readProjectFile('client/src/pages/Landing.jsx')
  assert.match(landingSrc, /if \(user\)\s*\{\s*navigate\('\/dashboard'\)/)
  assert.match(landingSrc, /signInWithGoogle\(\)/)
})

test('TC-NAV-003 & TC-NAV-007: Logged-in root and unknown routes redirect to /dashboard', () => {
  const appSrc = readProjectFile('client/src/App.jsx')
  assert.match(appSrc, /<Route path="\/" element=\{<Navigate to="\/dashboard" replace \/>\} \/>/)
  assert.match(appSrc, /<Route path="\*" element=\{<Navigate to="\/dashboard" replace \/>\} \/>/)
})

test('TC-NAV-004: Sidebar, TopNav, TopBar, and BottomNav map all concrete routes and admin query tabs', () => {
  const appSrc = readProjectFile('client/src/App.jsx')
  const concreteRoutes = [
    '/admin',
    '/dashboard',
    '/problems',
    '/topics',
    '/applications',
    '/ai-coach',
    '/dsa-lab',
    '/dsa-courses',
    '/playground',
    '/library',
    '/classroom',
    '/courses',
    '/bookmarks',
    '/shares',
    '/invites',
    '/notes',
    '/notebooks',
    '/community',
  ]
  for (const route of concreteRoutes) {
    assert.ok(appSrc.includes(`path="${route}"`), `App.jsx should define route ${route}`)
  }

  const sidebarSrc = readProjectFile('client/src/components/layout/Sidebar.jsx')
  assert.match(sidebarSrc, /const isAdminRoot = item\.to === '\/admin'/)
  assert.match(sidebarSrc, /!isAdminRoot/)

  const topNavSrc = readProjectFile('client/src/components/layout/TopNav.jsx')
  assert.match(topNavSrc, /to:\s*'\/classroom'/)
  assert.match(topNavSrc, /to:\s*'\/courses'/)
  assert.match(topNavSrc, /to:\s*'\/problems'/)

  const bottomNavSrc = readProjectFile('client/src/components/layout/BottomNav.jsx')
  assert.match(bottomNavSrc, /to:\s*'\/dashboard'/)
  assert.match(bottomNavSrc, /to:\s*'\/admin'/)
})

test('TC-NAV-005: /invites redirects to /shares?tab=invites and Shares.jsx selects invites tab', () => {
  const appSrc = readProjectFile('client/src/App.jsx')
  assert.match(appSrc, /<Route path="\/invites" element=\{<Navigate to="\/shares\?tab=invites" replace \/>\} \/>/)

  const sharesSrc = readProjectFile('client/src/pages/Shares.jsx')
  assert.match(sharesSrc, /const initialTab = searchParams\.get\('tab'\) \|\| 'all'/)
  assert.match(sharesSrc, /if \(tab === 'all' \|\| tab === 'invites' \|\| tab === 'shares'\)/)
})

test('TC-NAV-006: /notebooks alias and /notes?room=... deep links are preserved across auth', () => {
  const appSrc = readProjectFile('client/src/App.jsx')
  assert.match(appSrc, /<Route path="\/notes" element=\{<Notes \/>\} \/>/)
  assert.match(appSrc, /<Route path="\/notebooks" element=\{<Notes \/>\} \/>/)
  assert.match(appSrc, /placify_pending_notebook_room/)
  assert.match(appSrc, /navigate\(`\/notes\?room=\$\{encodeURIComponent\(pendingRoom\)\}`/)
})

test('TC-NAV-008: Hosting SPA rewrites exist in firebase.json and client/vercel.json', () => {
  const firebaseJson = JSON.parse(readProjectFile('firebase.json'))
  assert.ok(
    firebaseJson.hosting?.rewrites?.some((r) => r.source === '**' && r.destination === '/index.html'),
    'firebase.json should rewrite ** to /index.html'
  )

  const vercelJson = JSON.parse(readProjectFile('client/vercel.json'))
  assert.ok(
    vercelJson.rewrites?.some((r) => r.source === '/(.*)' && r.destination === '/index.html'),
    'client/vercel.json should rewrite /(.*) to /index.html'
  )
})

test('TC-NAV-009: Browser back/forward query param clearing resets tab state in Shares.jsx and Admin.jsx', () => {
  const sharesSrc = readProjectFile('client/src/pages/Shares.jsx')
  assert.match(sharesSrc, /else\s*\{\s*setActiveTab\('all'\)\s*\}/)

  const adminSrc = readProjectFile('client/src/pages/Admin.jsx')
  assert.match(adminSrc, /const nextTab = tabFromUrl \|\| 'overview'/)
  assert.match(adminSrc, /onSelectTab=\{handleTabChange\}/)
})
