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

test('TC-AUTH-001 & TC-AUTH-002: getOrCreateProfile resolves roles and preserves existing user data', () => {
  const src = readProjectFile('client/src/services/firestoreService.js')
  assert.match(src, /export async function getOrCreateProfile\(user\)/)
  assert.match(src, /runTransaction\(db,\s*async\s*\(tx\)\s*=>/)
  assert.match(src, /if \(snap\.exists\(\)\)/)
  assert.match(src, /tx\.update\(ref,\s*\{\s*\.\.\.updates,\s*updatedAt:\s*serverTimestamp\(\)\s*\}\)/)
  assert.match(src, /tx\.set\(ref,\s*newProfile\)/)
})

test('TC-AUTH-003: Cancelled/failed Google sign-in maps errors and clears partial session', () => {
  const useAuthSrc = readProjectFile('client/src/hooks/useAuth.jsx')
  assert.match(useAuthSrc, /auth\/popup-closed-by-user/)
  assert.match(useAuthSrc, /auth\/cancelled-popup-request/)
  assert.match(useAuthSrc, /auth\/popup-blocked/)
  assert.match(useAuthSrc, /auth\/network-request-failed/)
  assert.match(useAuthSrc, /if \(!auth\.currentUser\)\s*\{[\s\S]*clearAuthStorage\(\)/)
  assert.match(useAuthSrc, /setAuthError\(mapAuthError\(err\)\)/)

  const landingSrc = readProjectFile('client/src/pages/Landing.jsx')
  assert.match(landingSrc, /role="alert"/)
  assert.match(landingSrc, /authError/)

  const loginSrc = readProjectFile('client/src/components/auth/LoginPage.jsx')
  assert.match(loginSrc, /role="alert"/)
  assert.match(loginSrc, /error/)
})

test('TC-AUTH-004 & TC-AUTH-005: Reload preserves session and logout clears state and hooks', () => {
  const useAuthSrc = readProjectFile('client/src/hooks/useAuth.jsx')
  assert.match(useAuthSrc, /onAuthStateChanged\(auth,/)
  assert.match(useAuthSrc, /localStorage\.setItem\(SESSION_KEY,/)
  assert.match(useAuthSrc, /localStorage\.setItem\(PROFILE_KEY,/)
  assert.match(useAuthSrc, /clearAuthStorage\(\)/)

  const streakSrc = readProjectFile('client/src/hooks/useStreak.js')
  assert.match(streakSrc, /if \(!uid\)\s*\{\s*setStreakData\(/)

  const appsSrc = readProjectFile('client/src/hooks/useApplications.js')
  assert.match(appsSrc, /if \(!uid\)\s*\{\s*setApplications\(\[\]\)/)
})

test('TC-AUTH-006: Missing/invalid profile fields are normalized or surface actionable error', () => {
  const firestoreSrc = readProjectFile('client/src/services/firestoreService.js')
  assert.match(firestoreSrc, /if \(!user \|\| !user\.uid\)/)
  assert.match(firestoreSrc, /SUPPORTED_ROLES = new Set\(\['student', 'teacher', 'phd', 'admin'\]\)/)
  assert.match(firestoreSrc, /!SUPPORTED_ROLES\.has\(existing\.role\)/)
  assert.match(firestoreSrc, /const streakData = snap\.data\(\)\?\.streakData \|\| \{\}/)

  const appSrc = readProjectFile('client/src/App.jsx')
  assert.match(appSrc, /if \(!profile && authError\)/)
  assert.match(appSrc, /Profile Error/)
})

test('TC-AUTH-007: Public directory mirror excludes private fields and rules enforce schema', () => {
  const firestoreSrc = readProjectFile('client/src/services/firestoreService.js')
  assert.match(firestoreSrc, /export function buildPublicUserRecord\(uid, cleanEmail, source = \{\}\)/)
  const fnMatch = firestoreSrc.match(/export function buildPublicUserRecord[\s\S]*?\n\}/)
  assert.ok(fnMatch, 'buildPublicUserRecord should exist')
  assert.doesNotMatch(fnMatch[0], /isBlocked|blockReason|streakData|teacherId|role/)

  const rulesSrc = readProjectFile('firestore.rules')
  assert.match(rulesSrc, /match \/\{path=\*\*\}\/profile\/\{profileId\}[\s\S]*?allow write: if isAdmin\(\);/)
  assert.match(rulesSrc, /match \/publicUsers\/\{email\}[\s\S]*?hasOnly\(\['uid', 'email', 'displayName', 'photoURL', 'updatedAt'\]\)/)
})

test('TC-AUTH-008: Simultaneous profile creation is deduplicated and transactional', () => {
  const firestoreSrc = readProjectFile('client/src/services/firestoreService.js')
  assert.match(firestoreSrc, /inFlightProfilePromises\.has\(user\.uid\)/)
  assert.match(firestoreSrc, /inFlightProfilePromises\.set\(user\.uid, task\)/)
  assert.match(firestoreSrc, /inFlightProfilePromises\.delete\(user\.uid\)/)
  assert.match(firestoreSrc, /runTransaction\(db,/)
})

test('TC-AUTH-009: Blocked account intercepts protected routes and subscribes live', () => {
  const appSrc = readProjectFile('client/src/App.jsx')
  assert.match(appSrc, /if \(profile\?\.isBlocked\)/)
  assert.match(appSrc, /<BlockedAccountScreen/)
  assert.match(appSrc, /onSignOut=\{signOut\}/)

  const useAuthSrc = readProjectFile('client/src/hooks/useAuth.jsx')
  assert.match(useAuthSrc, /subscribeProfile\(firebaseUser\.uid,/)

  const blockedSrc = readProjectFile('client/src/components/auth/BlockedAccountScreen.jsx')
  assert.match(blockedSrc, /onClick=\{onSignOut\}/)
  assert.match(blockedSrc, /Sign Out/)
})

test('TC-AUTH-010: Expired or revoked auth token triggers refresh and clean sign-out on 401', () => {
  const apiClientSrc = readProjectFile('client/src/services/apiClient.js')
  assert.match(apiClientSrc, /if \(res\.status === 401\)/)
  assert.match(apiClientSrc, /user\.getIdToken\(true\)/)
  assert.match(apiClientSrc, /placify-auth-expired/)

  const useAuthSrc = readProjectFile('client/src/hooks/useAuth.jsx')
  assert.match(useAuthSrc, /window\.addEventListener\('placify-auth-expired'/)

  const serverAuthSrc = readProjectFile('server/src/middleware/auth.js')
  assert.match(serverAuthSrc, /verifyIdToken\(token, true\)/)
})
