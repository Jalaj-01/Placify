import test from 'node:test'
import assert from 'node:assert/strict'
import { initializeApp, deleteApp } from '../client/node_modules/firebase/app/dist/index.mjs'
import {
  getAuth,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updateProfile as updateAuthProfile,
  signOut,
} from '../client/node_modules/firebase/auth/dist/index.mjs'
import {
  getFirestore,
  connectFirestoreEmulator,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  runTransaction,
  serverTimestamp,
  terminate,
} from '../client/node_modules/firebase/firestore/dist/index.mjs'

const PROJECT_ID = 'demo-placify-qa'
const AUTH_EMULATOR_URL = 'http://127.0.0.1:9099'
const FIRESTORE_HOST = '127.0.0.1'
const FIRESTORE_PORT = 8080
const SUPPORTED_ROLES = new Set(['student', 'teacher', 'phd', 'admin'])

function createTestClient(name) {
  const app = initializeApp(
    {
      apiKey: 'demo-api-key',
      authDomain: `${PROJECT_ID}.firebaseapp.com`,
      projectId: PROJECT_ID,
      appId: '1:000000000000:web:demo',
    },
    name
  )
  const auth = getAuth(app)
  const db = getFirestore(app)
  connectAuthEmulator(auth, AUTH_EMULATOR_URL, { disableWarnings: true })
  connectFirestoreEmulator(db, FIRESTORE_HOST, FIRESTORE_PORT)
  return { app, auth, db }
}

async function runGetOrCreateProfile(db, user, { isAdmin = false, teacherData = null } = {}) {
  const ref = doc(db, 'users', user.uid, 'profile', 'main')
  const cleanEmail = (user.email || '').toLowerCase().trim()
  const targetRole = isAdmin ? 'admin' : teacherData ? 'teacher' : 'student'

  const result = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref)
    if (snap.exists()) {
      const existing = snap.data() || {}
      const updates = {}
      let needsUpdate = false

      if (isAdmin && existing.role !== 'admin') {
        updates.role = 'admin'
        needsUpdate = true
      } else if (teacherData && existing.role !== 'teacher') {
        updates.role = 'teacher'
        updates.department = teacherData.department || existing.department || 'Computer Science & Engineering'
        updates.verifiedTeacher = true
        needsUpdate = true
      } else if (!SUPPORTED_ROLES.has(existing.role)) {
        updates.role = targetRole
        needsUpdate = true
      }
      if (!existing.streakData || typeof existing.streakData !== 'object') {
        updates.streakData = { currentStreak: 0, longestStreak: 0, lastActiveDate: null, activityLog: [] }
        needsUpdate = true
      }
      if (typeof existing.isBlocked !== 'boolean') {
        updates.isBlocked = Boolean(existing.isBlocked)
        needsUpdate = true
      }
      if (!existing.onboardingComplete) {
        updates.onboardingComplete = true
        needsUpdate = true
      }

      if (needsUpdate) {
        tx.update(ref, { ...updates, updatedAt: serverTimestamp() })
      }
      return { profile: needsUpdate ? { ...existing, ...updates } : existing, isNew: false }
    }

    const newProfile = {
      displayName: user.displayName || cleanEmail.split('@')[0],
      email: user.email || '',
      photoURL: user.photoURL || '',
      role: targetRole,
      department: teacherData?.department || 'Computer Science & Engineering',
      verifiedTeacher: targetRole === 'teacher',
      isBlocked: false,
      streakData: { currentStreak: 0, longestStreak: 0, lastActiveDate: null, activityLog: [] },
      onboardingComplete: true,
      createdAt: serverTimestamp(),
    }
    tx.set(ref, newProfile)
    return { profile: newProfile, isNew: true }
  })

  if (cleanEmail) {
    await setDoc(
      doc(db, 'publicUsers', cleanEmail),
      {
        uid: user.uid,
        email: cleanEmail,
        displayName: result.profile.displayName || cleanEmail.split('@')[0],
        photoURL: result.profile.photoURL || null,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    )
  }

  return result
}

test('REQ-AUTH-001 Emulator Suite (TC-AUTH-001, 002, 005, 006, 007, 008, 009)', async (t) => {
  const clientA = createTestClient(`clientA-${Date.now()}`)
  const clientB = createTestClient(`clientB-${Date.now()}`)
  const adminClient = createTestClient(`adminAuth-${Date.now()}`)

  t.after(async () => {
    await terminate(clientA.db).catch(() => {})
    await terminate(clientB.db).catch(() => {})
    await terminate(adminClient.db).catch(() => {})
    await deleteApp(clientA.app).catch(() => {})
    await deleteApp(clientB.app).catch(() => {})
    await deleteApp(adminClient.app).catch(() => {})
  })

  const suffix = Date.now()
  const emailA = `student.${suffix}@placify.test`
  const emailB = `peer.${suffix}@placify.test`

  // Create synthetic users in Auth emulator
  const credA = await createUserWithEmailAndPassword(clientA.auth, emailA, 'TestPass123!')
  await updateAuthProfile(credA.user, { displayName: 'QA Student A' })

  const credB = await createUserWithEmailAndPassword(clientB.auth, emailB, 'TestPass123!')
  await updateAuthProfile(credB.user, { displayName: 'QA Peer B' })

  // TC-AUTH-001 & TC-AUTH-008: Simultaneous first-login profile creation is idempotent
  const [res1, res2] = await Promise.all([
    runGetOrCreateProfile(clientA.db, credA.user),
    runGetOrCreateProfile(clientA.db, credA.user),
  ])
  assert.equal(res1.isNew || res2.isNew, true)
  assert.equal(res1.isNew && res2.isNew, false, 'Only one transaction should create the brand new profile')

  const profileRefA = doc(clientA.db, 'users', credA.user.uid, 'profile', 'main')
  const snapA = await getDoc(profileRefA)
  assert.equal(snapA.exists(), true)
  assert.equal(snapA.data().email, emailA)
  assert.equal(snapA.data().displayName, 'QA Student A')
  assert.equal(snapA.data().role, 'student')
  assert.equal(snapA.data().isBlocked, false)

  // TC-AUTH-007: Public directory mirror contains only public fields & rules block private fields
  const publicSnapA = await getDoc(doc(clientA.db, 'publicUsers', emailA))
  assert.equal(publicSnapA.exists(), true)
  const pubData = publicSnapA.data()
  assert.equal(pubData.uid, credA.user.uid)
  assert.equal(pubData.email, emailA)
  assert.equal('isBlocked' in pubData, false)
  assert.equal('streakData' in pubData, false)
  assert.equal('role' in pubData, false)

  await assert.rejects(
    setDoc(doc(clientA.db, 'publicUsers', emailA), { uid: credA.user.uid, isBlocked: false }, { merge: true }),
    /permission|PERMISSION_DENIED/i,
    'Firestore rules must reject private fields in publicUsers'
  )

  // TC-AUTH-007: User B cannot overwrite User A's profile
  await assert.rejects(
    updateDoc(doc(clientB.db, 'users', credA.user.uid, 'profile', 'main'), { role: 'admin' }),
    /permission|PERMISSION_DENIED/i,
    'Firestore rules must prevent cross-user profile writes'
  )

  // TC-AUTH-002: Returning account preserves custom user data
  await updateDoc(profileRefA, { customSubjects: ['System Design'], displayName: 'Custom Name' })
  const returning = await runGetOrCreateProfile(clientA.db, credA.user)
  assert.equal(returning.isNew, false)
  assert.deepEqual(returning.profile.customSubjects, ['System Design'])
  assert.equal(returning.profile.displayName, 'Custom Name')

  // TC-AUTH-006: Invalid/missing profile fields are repaired without wiping user data
  try {
    await createUserWithEmailAndPassword(adminClient.auth, 'jalajgupta550@gmail.com', 'TestPassword123!')
  } catch {
    await signInWithEmailAndPassword(adminClient.auth, 'jalajgupta550@gmail.com', 'TestPassword123!')
  }
  const adminTargetRefA = doc(adminClient.db, 'users', credA.user.uid, 'profile', 'main')
  await updateDoc(adminTargetRefA, { role: 'corrupt_role', streakData: null })
  const repaired = await runGetOrCreateProfile(clientA.db, credA.user)
  assert.equal(repaired.profile.role, 'student')
  assert.deepEqual(repaired.profile.streakData, {
    currentStreak: 0,
    longestStreak: 0,
    lastActiveDate: null,
    activityLog: [],
  })
  assert.deepEqual(repaired.profile.customSubjects, ['System Design'])

  // TC-AUTH-009: Blocked flag is preserved on profile reload and sign-out clears auth
  await updateDoc(adminTargetRefA, {
    isBlocked: true,
    blockReason: 'QA suspension test',
  })
  const blockedLoad = await runGetOrCreateProfile(clientA.db, credA.user)
  assert.equal(blockedLoad.profile.isBlocked, true)

  // TC-AUTH-005: Sign-out clears session and revokes Firestore private profile access
  await signOut(clientA.auth)
  assert.equal(clientA.auth.currentUser, null)
  await assert.rejects(
    getDoc(profileRefA),
    /permission|PERMISSION_DENIED/i,
    'Signed-out client must be denied access to private profile'
  )

  // Re-sign-in sanity (TC-AUTH-004 session restoration equivalent)
  const reCredA = await signInWithEmailAndPassword(clientA.auth, emailA, 'TestPass123!')
  assert.equal(reCredA.user.uid, credA.user.uid)
})
