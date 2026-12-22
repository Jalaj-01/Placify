import test from 'node:test'
import assert from 'node:assert/strict'
import { initializeApp, deleteApp } from '../client/node_modules/firebase/app/dist/index.mjs'
import {
  getAuth,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
} from '../client/node_modules/firebase/auth/dist/index.mjs'
import {
  getFirestore,
  connectFirestoreEmulator,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  serverTimestamp,
  terminate,
} from '../client/node_modules/firebase/firestore/dist/index.mjs'

const PROJECT_ID = 'demo-placify-qa'
const AUTH_EMULATOR_URL = 'http://127.0.0.1:9099'
const FIRESTORE_HOST = '127.0.0.1'
const FIRESTORE_PORT = 8080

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

async function ensureAuthUser(auth, email, password = 'TestPassword123!') {
  try {
    return await createUserWithEmailAndPassword(auth, email, password)
  } catch {
    return await signInWithEmailAndPassword(auth, email, password)
  }
}

test('REQ-ROLE-001 Emulator Suite (TC-ROLE-001 to TC-ROLE-008)', async (t) => {
  const adminClient = createTestClient(`admin-${Date.now()}`)
  const studentClient = createTestClient(`student-${Date.now()}`)
  const teacherClient = createTestClient(`teacher-${Date.now()}`)
  const phdClient = createTestClient(`phd-${Date.now()}`)

  t.after(async () => {
    for (const c of [adminClient, studentClient, teacherClient, phdClient]) {
      await terminate(c.db).catch(() => {})
      await deleteApp(c.app).catch(() => {})
    }
  })

  const suffix = Date.now()
  const adminCred = await ensureAuthUser(adminClient.auth, 'jalajgupta550@gmail.com')
  const studentEmail = `student.role.${suffix}@placify.test`
  const teacherEmail = `teacher.role.${suffix}@placify.test`
  const phdEmail = `phd.role.${suffix}@placify.test`

  const studentCred = await createUserWithEmailAndPassword(studentClient.auth, studentEmail, 'TestPass123!')
  const teacherCred = await createUserWithEmailAndPassword(teacherClient.auth, teacherEmail, 'TestPass123!')
  const phdCred = await createUserWithEmailAndPassword(phdClient.auth, phdEmail, 'TestPass123!')

  // TC-ROLE-001: Student creates baseline student profile
  const studentProfileRef = doc(studentClient.db, 'users', studentCred.user.uid, 'profile', 'main')
  await setDoc(studentProfileRef, {
    displayName: 'QA Student',
    email: studentEmail,
    role: 'student',
    verifiedTeacher: false,
    isBlocked: false,
    onboardingComplete: true,
    createdAt: serverTimestamp(),
  })
  const sSnap = await getDoc(studentProfileRef)
  assert.equal(sSnap.data().role, 'student')

  // TC-ROLE-003: Non-allowlisted student CANNOT self-promote to teacher or admin
  await assert.rejects(
    updateDoc(studentProfileRef, { role: 'teacher', verifiedTeacher: true }),
    /permission|PERMISSION_DENIED/i,
    'Non-allowlisted user must not self-promote to teacher'
  )
  await assert.rejects(
    updateDoc(studentProfileRef, { role: 'admin' }),
    /permission|PERMISSION_DENIED/i,
    'Non-admin user must not self-promote to admin'
  )

  // TC-ROLE-005: Non-admin CANNOT read or write audit_logs or write authorized_teachers
  await assert.rejects(
    getDoc(doc(studentClient.db, 'audit_logs', 'log1')),
    /permission|PERMISSION_DENIED/i,
    'Student must not read audit_logs'
  )
  await assert.rejects(
    setDoc(doc(studentClient.db, 'authorized_teachers', studentEmail), { email: studentEmail }),
    /permission|PERMISSION_DENIED/i,
    'Student must not write authorized_teachers'
  )

  // TC-ROLE-002 & TC-ROLE-005: Admin adds teacher to authorized_teachers; teacher resolves to verified teacher
  await setDoc(doc(adminClient.db, 'authorized_teachers', teacherEmail), {
    email: teacherEmail,
    name: 'Dr. QA Faculty',
    department: 'CSE',
    addedBy: adminCred.user.email,
    status: 'active',
  })
  const teacherProfileRef = doc(teacherClient.db, 'users', teacherCred.user.uid, 'profile', 'main')
  await setDoc(teacherProfileRef, {
    displayName: 'Dr. QA Faculty',
    email: teacherEmail,
    role: 'teacher',
    verifiedTeacher: true,
    isBlocked: false,
    onboardingComplete: true,
    createdAt: serverTimestamp(),
  })
  const tSnap = await getDoc(teacherProfileRef)
  assert.equal(tSnap.data().role, 'teacher')
  assert.equal(tSnap.data().verifiedTeacher, true)

  // TC-ROLE-004: Admin provisions PhD role; PhD user reads role and cannot self-escalate
  const phdProfileRef = doc(adminClient.db, 'users', phdCred.user.uid, 'profile', 'main')
  await setDoc(phdProfileRef, {
    displayName: 'QA PhD Scholar',
    email: phdEmail,
    role: 'phd',
    verifiedTeacher: false,
    isBlocked: false,
    onboardingComplete: true,
    createdAt: serverTimestamp(),
  })
  const phdSnap = await getDoc(doc(phdClient.db, 'users', phdCred.user.uid, 'profile', 'main'))
  assert.equal(phdSnap.data().role, 'phd')
  await assert.rejects(
    updateDoc(doc(phdClient.db, 'users', phdCred.user.uid, 'profile', 'main'), { role: 'admin' }),
    /permission|PERMISSION_DENIED/i
  )

  // TC-ROLE-007: Admin blocks student; student cannot clear isBlocked
  await updateDoc(doc(adminClient.db, 'users', studentCred.user.uid, 'profile', 'main'), {
    isBlocked: true,
    blockReason: 'QA role test block',
  })
  await assert.rejects(
    updateDoc(studentProfileRef, { isBlocked: false }),
    /permission|PERMISSION_DENIED/i,
    'Blocked user must not unblock themselves'
  )

  // TC-ROLE-008: Cross-user & cross-course privilege escalation denied
  await assert.rejects(
    getDoc(doc(studentClient.db, 'users', teacherCred.user.uid, 'profile', 'main')),
    /permission|PERMISSION_DENIED/i,
    'Student must not read another user private profile'
  )
  const courseId = `course-${suffix}`
  await setDoc(doc(teacherClient.db, 'courses', courseId), {
    title: 'Distributed Systems',
    instructorUid: teacherCred.user.uid,
  })
  await assert.rejects(
    setDoc(doc(studentClient.db, 'courses', courseId, 'syllabus', 'week1'), { title: 'Tampered' }),
    /permission|PERMISSION_DENIED/i,
    'Student must not write teacher course syllabus'
  )
  await assert.rejects(
    updateDoc(doc(studentClient.db, 'courses', courseId), { title: 'Hacked Course' }),
    /permission|PERMISSION_DENIED/i,
    'Student must not update teacher course'
  )
})
