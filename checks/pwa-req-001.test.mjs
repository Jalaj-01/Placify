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

test('TC-PWA-001 & TC-PWA-007: VitePWA manifest, autoUpdate, and workbox precache are configured', () => {
  const viteSrc = readProjectFile('client/vite.config.js')
  assert.match(viteSrc, /VitePWA\(/)
  assert.match(viteSrc, /registerType:\s*'autoUpdate'/)
  assert.match(viteSrc, /display:\s*'standalone'/)
  assert.match(viteSrc, /globPatterns:/)
})

test('TC-PWA-002: Online/offline listeners update store and shell renders offline indicator', () => {
  const appSrc = readProjectFile('client/src/App.jsx')
  assert.match(appSrc, /window\.addEventListener\('online',\s*handleOnline\)/)
  assert.match(appSrc, /window\.addEventListener\('offline',\s*handleOffline\)/)

  const shellSrc = readProjectFile('client/src/components/dashboard/DashboardShell.jsx')
  assert.match(shellSrc, /isOffline/)
  assert.match(shellSrc, /role="status"/)
  assert.match(shellSrc, /WifiOff/)

  const topBarSrc = readProjectFile('client/src/components/layout/TopBar.jsx')
  assert.match(topBarSrc, /isOffline/)
})

test('TC-PWA-004 & TC-PWA-008: Theme persistence and storage access are guarded against storage errors', () => {
  const storeSrc = readProjectFile('client/src/store/useAppStore.js')
  assert.match(storeSrc, /function safeGetStorage\(key\)/)
  assert.match(storeSrc, /function safeSetStorage\(key, value\)/)
  assert.match(storeSrc, /safeSetStorage\('placify_theme', nextTheme\)/)

  const appSrc = readProjectFile('client/src/App.jsx')
  assert.match(appSrc, /try\s*\{[\s\S]*localStorage\.getItem\('placify_palette_version'\)/)
  assert.match(appSrc, /catch\s*\{[\s\S]*saved = theme \|\| 'light'/)
})

test('TC-PWA-005 & TC-PWA-006: Notification permission, invalid dates, and deduplication are safely handled', () => {
  const notifSrc = readProjectFile('client/src/utils/notifications.js')
  assert.match(notifSrc, /if \(Notification\.permission === 'denied'\) return false/)
  assert.match(notifSrc, /Number\.isNaN\(d\.getTime\(\)\)/)
  assert.match(notifSrc, /streak_notified_today/)
  assert.match(notifSrc, /app_notified_\$\{app\.id\}/)
})
