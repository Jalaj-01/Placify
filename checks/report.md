# Placify Feature, Response Time & UI Check Report
Generated: 2026-12-10T06:49:12.898Z

## 0. Environment & Boot Diagnostics
- **`client/.env` present:** Yes
- **`server/.env` present:** Yes
- **Client Check Mode:** external-url

## 1. Static Code & Bundle Audit
- **Source files scanned:** 165
- **Button elements in JSX:** 731
- **Empty `onClick={() => {}}` handlers:** 0
- **Placeholder `href="#"` links:** 0
- **Icon-only buttons possibly missing `aria-label`/`title`:** 6
- **Top built assets:** `index-BiAU5scp.js` (3027.97 KB), `index-D83CIfB1.css` (239.94 KB), `workbox-window.prod.es5-BBnX5xw4.js` (5.61 KB)

### Static Findings
- **[WARN]** `client/src/components/dashboard/DashboardShell.jsx`: client/src/components/dashboard/DashboardShell.jsx: orphaned functions referencing hoveredIdx/setHoveredIdx/setTooltipState
- **[WARN]** `client/src/App.jsx`: Main JS bundle (index-BiAU5scp.js) is 3027.97 KB (> 500 KB). Routes are statically imported instead of React.lazy().
- **[INFO]** `client/src/pages/Landing.jsx`: Top-bar Demo Student/Faculty/PhD buttons use "hidden md:inline-flex" (mobile users rely on bottom Summit section Launch buttons).

## 2. Backend API & Socket.IO Response Times (http://127.0.0.1:3101)
| Endpoint | Method | Status | Avg (ms) | P95 (ms) | Result |
|---|---|---:|---:|---:|:---:|
| `/health` | GET | 200 | 10.65 | 28.85 | PASS |
| `/api/parse-url` | POST | 401 | 30.53 | 78.94 | PASS |
| `/api/ai/analyze` | POST | 401 | 4.9 | 6.24 | PASS |
| `/api/ai/interview-brief` | POST | 401 | 3.59 | 3.82 | PASS |
| `/api/ai/explain-topic` | POST | 401 | 3.54 | 4 | PASS |
| `/api/ai/chat` | POST | 401 | 3.21 | 3.61 | PASS |
| `/api/execute/java` | POST | 401 | 3.53 | 4.42 | PASS |
| `/api/execute/verilog` | POST | 401 | 2.35 | 2.77 | PASS |
| `/api/library/upload` | POST | 401 | 2.27 | 2.56 | PASS |
| `/api/assessments/evaluate` | POST | 401 | 2.21 | 2.52 | PASS |

- **Invalid Bearer Token Check:** HTTP 401 (286.76 ms) — PASS
- **Socket.IO Real-Time:** PASS (Connect: 52.68 ms, Invite RT: 4.92 ms, Notebook Sync RT: 5.73 ms)

### Backend Service Checks
- **URL Parser (LeetCode GraphQL):** PASS (1101.87 ms — "Two Sum", Easy, Arrays)
- **Gemini AI `explainTopic`:** PASS (4702.25 ms, 4 bullets)
- **Gemini AI `chatWithGemini`:** FAIL (996.96 ms — [GoogleGenerativeAI Error]: Error fetching from https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-pro:generateContent: [404 Not Found] models/gemini-1.5-pro is not found for API version v1beta, or is not supported for generateContent. Call ModelService.ListModels to see the list of available models and their supported methods.)

## 3. Frontend Performance & Landing Page (https://placify-jg.vercel.app)
- **Cold Load Time:** 3232.11 ms | **Warm Reload:** 586.34 ms
- **TTFB:** 47.4 ms | **DOMContentLoaded:** 2357.1 ms | **First Contentful Paint:** 2472 ms
- **Resources Loaded:** 5 (835.9 KB transferred)
- **Desktop Visible Interactive Controls:** 18 (Disabled: 0, Overlapped: 0, Missing Labels: 0, Horizontal Overflow: 0px)
- **Mobile (390x844) Overflow:** 0px | Top-bar Demo visible: false | Summit Launch visible: true

## 4. Student Mode Routes & Interactive Controls
- **Demo Student Login Transition:** 972.07 ms
- **Demo Session Survives Browser Reload:** FAIL (onAuthStateChanged wipes demo localStorage on reload)
- **Dock Rail Hover Tooltip:** PASS (109.41 ms, "Dashboard")

### Drawers & Modals
- **Profile Menu Toggle:** PASS (521.54 ms)
- **Mock Timer Modal:** PASS (97.92 ms)
- **AI Coach Drawer:** PASS (203.34 ms)
- **Sticky Notes Inline Form:** PASS (642.63 ms)
- **Notifications / Invites Drawer:** PASS (103.79 ms)

### Route Render Times & Button Audit
| Route | Page | Render (ms) | Visible Buttons | Overlapped | Missing Labels | Overflow (px) | Status |
|---|---|---:|---:|---:|---:|---:|:---:|
| `/dashboard` | Student Dashboard | 746.91 | 21 | 0 | 0 | 0 | PASS |
| `/problems` | Problem Log | 371.02 | 23 | 0 | 0 | 0 | PASS |
| `/topics` | Topic Mastery | 748.01 | 29 | 0 | 0 | 0 | PASS |
| `/applications` | Applications Kanban | 367.03 | 19 | 0 | 2 | 0 | PASS |
| `/classroom` | Classroom Vault | 514.11 | 17 | 0 | 0 | 0 | PASS |
| `/courses` | Course Vault | 390.36 | 18 | 0 | 0 | 0 | PASS |
| `/dsa-lab` | DSA 3D Lab | 446.3 | 21 | 0 | 0 | 0 | PASS |
| `/dsa-courses` | DSA Masterclass | 1454.61 | 53 | 0 | 0 | 0 | PASS |
| `/playground` | Code Playground | 731.43 | 27 | 0 | 0 | 0 | PASS |
| `/library` | Resource Library | 638.57 | 15 | 0 | 0 | 0 | PASS |
| `/notes` | Notes & Notebook | 602.91 | 47 | 1 | 0 | 0 | PASS |
| `/bookmarks` | Bookmarks | 517.75 | 23 | 0 | 0 | 0 | PASS |
| `/shares` | Shares & Invites | 591.74 | 20 | 0 | 0 | 0 | PASS |
| `/community` | Community Hub | 473.46 | 21 | 1 | 0 | 0 | PASS |
| `/ai-coach` | AI Placement Coach | 1452.25 | 34 | 22 | 0 | 0 | PASS |

### Overlapping Buttons Detected
- `/notes`: **Export** intercepted by `button.pnew-dashboard-profile`
- `/community`: **Code Playground 0** intercepted by `input.w-full bg-surface border border-border-s`
- `/ai-coach`: **Dashboard** intercepted by `div.fixed inset-0 bg-black/40 backdrop-blur-`
- `/ai-coach`: **Topic Mastery** intercepted by `div.fixed inset-0 bg-black/40 backdrop-blur-`
- `/ai-coach`: **Applications** intercepted by `div.fixed inset-0 bg-black/40 backdrop-blur-`
- `/ai-coach`: **Community** intercepted by `div.fixed inset-0 bg-black/40 backdrop-blur-`
- `/ai-coach`: **Bookmarks** intercepted by `div.fixed inset-0 bg-black/40 backdrop-blur-`
- `/ai-coach`: **Notes & Notebook** intercepted by `div.fixed inset-0 bg-black/40 backdrop-blur-`
- `/ai-coach`: **Resource Library** intercepted by `div.fixed inset-0 bg-black/40 backdrop-blur-`
- `/ai-coach`: **Code Playground** intercepted by `div.fixed inset-0 bg-black/40 backdrop-blur-`
- `/ai-coach`: **AI Placement Coach** intercepted by `div.fixed inset-0 bg-black/40 backdrop-blur-`
- `/ai-coach`: **Shares & Invites** intercepted by `div.fixed inset-0 bg-black/40 backdrop-blur-`

## 5. Teacher & PhD Modes
- **Demo Faculty Login Transition:** 694.26 ms
  - Tab **Courses & Rosters**: PASS (478.62 ms, 23 buttons, 0 overlapped)
  - Tab **Syllabus Tracker & Pace**: PASS (247.52 ms, 23 buttons, 0 overlapped)
  - Tab **Class Routine & Proxy**: PASS (331.92 ms, 23 buttons, 0 overlapped)
  - Tab **Coding Assessments**: PASS (339.75 ms, 23 buttons, 0 overlapped)
  - Tab **Research Manager**: PASS (329.56 ms, 23 buttons, 0 overlapped)
  - Tab **Notices & Office Hours**: PASS (313.81 ms, 23 buttons, 0 overlapped)
- **Demo PhD Login Transition:** 618.03 ms
  - Tab **Dashboard Overview**: PASS (434.42 ms)
  - Tab **TA Operations & Proctoring**: PASS (294.23 ms)
  - Tab **Supervisor Meeting Logbook**: PASS (273.02 ms)
  - Tab **Grants & Expense Tracker**: PASS (295.34 ms)
  - Modal **Add Research Paper**: PASS (161.72 ms)

## 6. Runtime Console & Network Diagnostics
- **Page Uncaught Errors:** 0
- **Console Errors:** 12
- **Failed Network Requests:** 7
- **HTTP >= 400 Responses:** 0
### Console Errors (sample)
- [demo-student-login] [2026-12-10T06:48:48.605Z]  @firebase/firestore: Firestore (13.0.0): Uncaught Error in snapshot listener: FirebaseError: [code=permission-denied]: Missing or insufficient permissions.
- [demo-student-login] [2026-12-10T06:48:48.606Z]  @firebase/firestore: Firestore (13.0.0): Uncaught Error in snapshot listener: FirebaseError: [code=permission-denied]: Missing or insufficient permissions.
- [demo-student-login] [2026-12-10T06:48:48.994Z]  @firebase/firestore: Firestore (13.0.0): Uncaught Error in snapshot listener: FirebaseError: [code=permission-denied]: Missing or insufficient permissions.
- [route:/shares] [2026-12-10T06:49:01.787Z]  @firebase/firestore: Firestore (13.0.0): Uncaught Error in snapshot listener: FirebaseError: [code=permission-denied]: Missing or insufficient permissions.
- [demo-teacher] [2026-12-10T06:49:07.505Z]  @firebase/firestore: Firestore (13.0.0): Uncaught Error in snapshot listener: FirebaseError: [code=permission-denied]: Missing or insufficient permissions.
- [demo-teacher] [2026-12-10T06:49:07.505Z]  @firebase/firestore: Firestore (13.0.0): Uncaught Error in snapshot listener: FirebaseError: [code=permission-denied]: Missing or insufficient permissions.
- [demo-teacher] [2026-12-10T06:49:07.599Z]  @firebase/firestore: Firestore (13.0.0): Uncaught Error in snapshot listener: FirebaseError: [code=permission-denied]: Missing or insufficient permissions.
- [teacher-tab:Courses & Rosters] subscribeTeacherCourses error: FirebaseError: Missing or insufficient permissions.
- [teacher-tab:Courses & Rosters] subscribeTeacherCourses error: FirebaseError: Missing or insufficient permissions.
- [demo-phd] [2026-12-10T06:49:10.702Z]  @firebase/firestore: Firestore (13.0.0): Uncaught Error in snapshot listener: FirebaseError: [code=permission-denied]: Missing or insufficient permissions.