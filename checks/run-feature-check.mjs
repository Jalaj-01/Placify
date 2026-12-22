import fs from 'fs'
import path from 'path'
import os from 'os'
import { spawn } from 'child_process'
import { performance } from 'perf_hooks'
import { createRequire } from 'module'
import { pathToFileURL } from 'url'
import { fileURLToPath } from 'url'
import { chromium } from 'playwright-core'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT_DIR = path.resolve(__dirname, '..')
const CLIENT_DIR = path.join(ROOT_DIR, 'client')
const SERVER_DIR = path.join(ROOT_DIR, 'server')

const require = createRequire(import.meta.url)
const { io: ioClient } = require(path.join(CLIENT_DIR, 'node_modules', 'socket.io-client'))

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [k, ...v] = arg.replace(/^--/, '').split('=')
    return [k, v.length ? v.join('=') : true]
  })
)

const DEFAULT_API_PORT = 3101
const DEFAULT_CLIENT_PORT = 4273
const EXTERNAL_API_URL = typeof args['api-url'] === 'string' ? args['api-url'].replace(/\/$/, '') : null
const EXTERNAL_CLIENT_URL = typeof args['client-url'] === 'string' ? args['client-url'].replace(/\/$/, '') : null

const EDGE_PATHS = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
]

function findBrowserExecutable() {
  if (typeof args.browser === 'string' && fs.existsSync(args.browser)) return args.browser
  return EDGE_PATHS.find((p) => fs.existsSync(p)) || null
}

async function waitForHttp(url, timeoutMs = 20000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url)
      if (res.status < 500) return true
    } catch {}
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`Timed out waiting for ${url}`)
}

function summarizeTimings(samples) {
  const sorted = [...samples].sort((a, b) => a - b)
  const sum = sorted.reduce((acc, n) => acc + n, 0)
  const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))
  return {
    samples: samples.length,
    minMs: Number(sorted[0].toFixed(2)),
    avgMs: Number((sum / sorted.length).toFixed(2)),
    p95Ms: Number(sorted[p95Idx].toFixed(2)),
    maxMs: Number(sorted[sorted.length - 1].toFixed(2)),
  }
}

async function measureFetch(url, options = {}, runs = 3) {
  const latencies = []
  let lastStatus = null
  let lastBody = null
  let lastHeaders = {}
  let error = null

  for (let i = 0; i < runs; i++) {
    const t0 = performance.now()
    try {
      const res = await fetch(url, options)
      const text = await res.text()
      const elapsed = performance.now() - t0
      latencies.push(elapsed)
      lastStatus = res.status
      lastHeaders = Object.fromEntries(res.headers.entries())
      try {
        lastBody = JSON.parse(text)
      } catch {
        lastBody = text.slice(0, 200)
      }
    } catch (err) {
      error = err.message
      latencies.push(performance.now() - t0)
    }
  }

  return {
    url,
    method: options.method || 'GET',
    status: lastStatus,
    error,
    headers: {
      'access-control-allow-origin': lastHeaders['access-control-allow-origin'] || null,
      'content-type': lastHeaders['content-type'] || null,
    },
    bodyPreview: lastBody,
    ...summarizeTimings(latencies),
  }
}

function runStaticAudit() {
  const issues = []
  const srcFiles = []

  function walk(dir) {
    if (!fs.existsSync(dir)) return
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (/\.(js|jsx)$/.test(entry.name)) srcFiles.push(full)
    }
  }

  walk(path.join(CLIENT_DIR, 'src'))

  let totalButtons = 0
  let noopHandlers = 0
  let placeholderLinks = 0
  let unlabelledIconButtons = 0
  let undefinedRefs = []

  for (const file of srcFiles) {
    const content = fs.readFileSync(file, 'utf8')
    const rel = path.relative(ROOT_DIR, file).replace(/\\/g, '/')

    const btnMatches = content.match(/<(button|Button)\b/g) || []
    totalButtons += btnMatches.length

    const noop = content.match(/onClick=\{\(\)\s*=>\s*\{\s*\}\}/g) || []
    if (noop.length) {
      noopHandlers += noop.length
      issues.push({ severity: 'WARN', file: rel, message: `${noop.length} empty onClick handler(s)` })
    }

    const deadLinks = content.match(/href=["']#["']/g) || []
    if (deadLinks.length) {
      placeholderLinks += deadLinks.length
      issues.push({ severity: 'WARN', file: rel, message: `${deadLinks.length} placeholder href="#" link(s)` })
    }

    // Check for unused/dead state references in DashboardShell.jsx or similar
    if (rel === 'client/src/components/dashboard/DashboardShell.jsx') {
      const topPart = content.split('function MacDockRail')[0]
      if (topPart.includes('setHoveredIdx') && !topPart.includes('useState') === false && !topPart.includes('[hoveredIdx')) {
        undefinedRefs.push(`${rel}: orphaned functions referencing hoveredIdx/setHoveredIdx/setTooltipState`)
      }
    }

    // Heuristic check for icon-only <button> without aria-label or title (line-based to avoid regex backtracking)
    const lines = content.split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      if (/<button\b/.test(lines[i])) {
        const snippet = lines.slice(i, i + 6).join(' ')
        const endIdx = snippet.indexOf('</button>')
        if (endIdx !== -1) {
          const block = snippet.slice(0, endIdx)
          const hasAccessibleAttr = /aria-label=|title=/.test(block)
          const gtIdx = block.indexOf('>')
          if (gtIdx !== -1) {
            const inner = block.slice(gtIdx + 1)
            const strippedText = inner.replace(/<[^>]+>/g, '').replace(/\{[^}]*\}/g, '').trim()
            const hasIconOnly = /<[A-Z][A-Za-z0-9]*\b/.test(inner) && !strippedText && !/\{[a-zA-Z0-9_?.]+\}/.test(inner)
            if (hasIconOnly && !hasAccessibleAttr) unlabelledIconButtons++
          }
        }
      }
    }
  }

  for (const ref of undefinedRefs) {
    issues.push({ severity: 'WARN', file: ref.split(':')[0], message: ref })
  }

  // Check build bundle sizes if dist exists
  const distAssetsDir = path.join(CLIENT_DIR, 'dist', 'assets')
  let bundleStats = []
  if (fs.existsSync(distAssetsDir)) {
    for (const file of fs.readdirSync(distAssetsDir)) {
      const full = path.join(distAssetsDir, file)
      const stat = fs.statSync(full)
      bundleStats.push({
        file,
        sizeKB: Number((stat.size / 1024).toFixed(2)),
      })
    }
    bundleStats.sort((a, b) => b.sizeKB - a.sizeKB)
    const largestJs = bundleStats.find((b) => b.file.endsWith('.js'))
    if (largestJs && largestJs.sizeKB > 500) {
      issues.push({
        severity: 'WARN',
        file: 'client/src/App.jsx',
        message: `Main JS bundle (${largestJs.file}) is ${largestJs.sizeKB} KB (> 500 KB). Routes are statically imported instead of React.lazy().`,
      })
    }
  }

  // Check Landing mobile demo button visibility
  const landingPath = path.join(CLIENT_DIR, 'src', 'pages', 'Landing.jsx')
  if (fs.existsSync(landingPath)) {
    const landingCode = fs.readFileSync(landingPath, 'utf8')
    if (landingCode.includes('hidden md:inline-flex') && landingCode.includes("loginAsDemo('student')")) {
      issues.push({
        severity: 'INFO',
        file: 'client/src/pages/Landing.jsx',
        message: 'Top-bar Demo Student/Faculty/PhD buttons use "hidden md:inline-flex" (mobile users rely on bottom Summit section Launch buttons).',
      })
    }
  }

  return {
    filesScanned: srcFiles.length,
    totalButtonsFoundInCode: totalButtons,
    noopHandlers,
    placeholderLinks,
    unlabelledIconButtonsHeuristic: unlabelledIconButtons,
    bundleStats: bundleStats.slice(0, 8),
    issues,
  }
}

async function runApiChecks(apiUrl) {
  const endpoints = [
    { path: '/health', method: 'GET', expectStatus: 200, runs: 5 },
    { path: '/api/parse-url', method: 'POST', body: { url: 'https://leetcode.com/problems/two-sum/' }, expectStatus: 401, runs: 3 },
    { path: '/api/ai/analyze', method: 'POST', body: {}, expectStatus: 401, runs: 3 },
    { path: '/api/ai/interview-brief', method: 'POST', body: {}, expectStatus: 401, runs: 3 },
    { path: '/api/ai/explain-topic', method: 'POST', body: { topicName: 'Binary Search' }, expectStatus: 401, runs: 3 },
    { path: '/api/ai/chat', method: 'POST', body: { messages: [] }, expectStatus: 401, runs: 3 },
    { path: '/api/execute/java', method: 'POST', body: { code: '' }, expectStatus: 401, runs: 3 },
    { path: '/api/execute/verilog', method: 'POST', body: { code: '' }, expectStatus: 401, runs: 3 },
    { path: '/api/library/upload', method: 'POST', body: {}, expectStatus: 401, runs: 3 },
    { path: '/api/assessments/evaluate', method: 'POST', body: {}, expectStatus: 401, runs: 3 },
  ]

  const endpointResults = []
  for (const ep of endpoints) {
    const res = await measureFetch(
      `${apiUrl}${ep.path}`,
      {
        method: ep.method,
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:5173',
        },
        body: ep.body ? JSON.stringify(ep.body) : undefined,
      },
      ep.runs
    )
    endpointResults.push({
      ...res,
      expectedStatus: ep.expectStatus,
      passed: !res.error && res.status === ep.expectStatus,
    })
  }

  // Test invalid Bearer token rejection speed
  const invalidTokenCheck = await measureFetch(
    `${apiUrl}/api/ai/chat`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer invalid.jwt.token',
      },
      body: JSON.stringify({ messages: [] }),
    },
    2
  )

  // Socket.IO connection & real-time event round-trip latency
  const socketResult = await testSocketRealtime(apiUrl)

  return {
    apiUrl,
    endpoints: endpointResults,
    invalidTokenAuthGuard: {
      ...invalidTokenCheck,
      passed: invalidTokenCheck.status === 401,
    },
    socketRealtime: socketResult,
  }
}

function testSocketRealtime(apiUrl) {
  return new Promise((resolve) => {
    const t0 = performance.now()
    const clientA = ioClient(apiUrl, { transports: ['websocket'], timeout: 6000 })
    const clientB = ioClient(apiUrl, { transports: ['websocket'], timeout: 6000 })
    let resolved = false

    const finish = (payload) => {
      if (resolved) return
      resolved = true
      try { clientA.disconnect() } catch {}
      try { clientB.disconnect() } catch {}
      resolve(payload)
    }

    const timer = setTimeout(() => {
      finish({ passed: false, error: 'Socket.IO test timed out after 6s' })
    }, 6000)

    let connectedCount = 0
    let connectLatencyMs = null

    const onConnect = () => {
      connectedCount++
      if (connectedCount < 2) return
      connectLatencyMs = Number((performance.now() - t0).toFixed(2))

      clientA.emit('register', { uid: 'check_user_a', email: 'a@check.local' })
      clientB.emit('register', { uid: 'check_user_b', email: 'b@check.local' })

      const roomId = 'check-room-101'
      clientA.emit('notebook-join', { roomId, user: { uid: 'check_user_a', name: 'Checker A' } })
      clientB.emit('notebook-join', { roomId, user: { uid: 'check_user_b', name: 'Checker B' } })

      let inviteMs = null
      let notebookSyncMs = null
      let tInvite = 0
      let tSync = 0

      clientB.once('receive-invite', () => {
        inviteMs = Number((performance.now() - tInvite).toFixed(2))
        if (notebookSyncMs !== null) {
          clearTimeout(timer)
          finish({
            passed: true,
            connectLatencyMs,
            inviteRoundTripMs: inviteMs,
            notebookSyncRoundTripMs: notebookSyncMs,
          })
        }
      })

      clientB.once('notebook-updated', () => {
        notebookSyncMs = Number((performance.now() - tSync).toFixed(2))
        if (inviteMs !== null) {
          clearTimeout(timer)
          finish({
            passed: true,
            connectLatencyMs,
            inviteRoundTripMs: inviteMs,
            notebookSyncRoundTripMs: notebookSyncMs,
          })
        }
      })

      setTimeout(() => {
        tInvite = performance.now()
        clientA.emit('send-invite', {
          toUid: 'check_user_b',
          toEmail: 'b@check.local',
          fromName: 'Checker A',
          roomId,
          title: 'Latency Test',
        })

        tSync = performance.now()
        clientA.emit('notebook-sync', {
          roomId,
          notebook: { id: roomId, title: 'Feature Check Notebook', pages: [] },
          sender: 'check_user_a',
        })
      }, 150)
    }

    clientA.on('connect', onConnect)
    clientB.on('connect', onConnect)
    clientA.on('connect_error', (err) => {
      clearTimeout(timer)
      finish({ passed: false, error: err.message })
    })
    clientB.on('connect_error', (err) => {
      clearTimeout(timer)
      finish({ passed: false, error: err.message })
    })
  })
}

async function inspectPageButtons(page) {
  return page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll('button, [role="button"], a[href]'))
    const visibleButtons = []
    const disabledButtons = []
    const missingLabelButtons = []
    const overlappedButtons = []

    for (const el of buttons) {
      const style = window.getComputedStyle(el)
      const rect = el.getBoundingClientRect()
      const isVisible =
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        parseFloat(style.opacity || '1') > 0 &&
        rect.width > 0 &&
        rect.height > 0

      if (!isVisible) continue

      const label = (
        el.innerText ||
        el.getAttribute('aria-label') ||
        el.getAttribute('title') ||
        ''
      )
        .replace(/\s+/g, ' ')
        .trim()

      const tag = el.tagName.toLowerCase()
      const isDisabled = Boolean(el.disabled || el.getAttribute('aria-disabled') === 'true')

      visibleButtons.push({ tag, label: label.slice(0, 60), disabled: isDisabled })
      if (isDisabled) disabledButtons.push(label || `<${tag}>`)
      if (!label) {
        missingLabelButtons.push({
          tag,
          className: String(el.className || '').slice(0, 60),
        })
      }

      // Hit-test center of visible button inside viewport
      if (
        rect.top >= 0 &&
        rect.left >= 0 &&
        rect.bottom <= window.innerHeight &&
        rect.right <= window.innerWidth
      ) {
        const cx = rect.left + rect.width / 2
        const cy = rect.top + rect.height / 2
        const topEl = document.elementFromPoint(cx, cy)
        if (topEl && topEl !== el && !el.contains(topEl) && !topEl.contains(el)) {
          overlappedButtons.push({
            label: label || `<${tag}>`,
            blockedBy: `${topEl.tagName.toLowerCase()}.${String(topEl.className || '').slice(0, 40)}`,
          })
        }
      }
    }

    return {
      totalVisibleInteractive: visibleButtons.length,
      disabledCount: disabledButtons.length,
      disabledButtons,
      missingLabelCount: missingLabelButtons.length,
      missingLabelButtons: missingLabelButtons.slice(0, 10),
      overlappedCount: overlappedButtons.length,
      overlappedButtons: overlappedButtons.slice(0, 10),
      horizontalOverflowPx: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
    }
  })
}

async function runBrowserChecks(clientUrl) {
  const executablePath = findBrowserExecutable()
  if (!executablePath) {
    throw new Error('Could not find Microsoft Edge or Chrome executable on this machine.')
  }

  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--disable-gpu', '--no-sandbox'],
  })

  const consoleErrors = []
  const pageErrors = []
  const failedRequests = []
  const httpErrors = []

  const attachListeners = (page, contextTag) => {
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push({ context: contextTag(), text: msg.text() })
      }
    })
    page.on('pageerror', (err) => {
      pageErrors.push({ context: contextTag(), message: err.message })
    })
    page.on('requestfailed', (req) => {
      failedRequests.push({
        context: contextTag(),
        url: req.url(),
        reason: req.failure()?.errorText || 'failed',
      })
    })
    page.on('response', (res) => {
      if (res.status() >= 400) {
        httpErrors.push({ context: contextTag(), url: res.url(), status: res.status() })
      }
    })
  }

  try {
    let currentTag = 'landing-desktop'
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    page.setDefaultTimeout(6000)
    attachListeners(page, () => currentTag)

    console.log('[3/5] Checking Landing page (desktop & mobile)...')
    // 1. Landing Page Cold Load + Performance Timing
    const tNav0 = performance.now()
    await page.goto(clientUrl, { waitUntil: 'load', timeout: 30000 })
    await page.waitForSelector('button:has-text("Demo Student")', { timeout: 15000 })
    await page.waitForTimeout(300)
    const coldLoadMs = Number((performance.now() - tNav0).toFixed(2))

    const perfMetrics = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0]
      const paints = performance.getEntriesByType('paint')
      const fcp = paints.find((p) => p.name === 'first-contentful-paint')
      const fp = paints.find((p) => p.name === 'first-paint')
      const resources = performance.getEntriesByType('resource')
      const totalTransferKB = resources.reduce((sum, r) => sum + (r.transferSize || 0), 0) / 1024
      return {
        ttfbMs: nav ? Number((nav.responseStart - nav.requestStart).toFixed(2)) : null,
        domContentLoadedMs: nav ? Number(nav.domContentLoadedEventEnd.toFixed(2)) : null,
        loadEventMs: nav ? Number(nav.loadEventEnd.toFixed(2)) : null,
        firstPaintMs: fp ? Number(fp.startTime.toFixed(2)) : null,
        firstContentfulPaintMs: fcp ? Number(fcp.startTime.toFixed(2)) : null,
        resourceCount: resources.length,
        totalTransferKB: Number(totalTransferKB.toFixed(2)),
      }
    })

    // Warm reload measurement
    const tWarm0 = performance.now()
    await page.reload({ waitUntil: 'load', timeout: 30000 })
    await page.waitForSelector('button:has-text("Demo Student")', { timeout: 15000 })
    const warmReloadMs = Number((performance.now() - tWarm0).toFixed(2))

    const landingButtonsAudit = await inspectPageButtons(page)

    // Test Landing page interactive buttons (pillar navigation + jump pills)
    const landingActions = []
    for (const btnText of ['1. Student Placement Suite', '2. Faculty Syllabus & Grades', '3. PhD Research Pipeline']) {
      const loc = page.getByRole('button', { name: btnText }).first()
      const t0 = performance.now()
      const visible = await loc.isVisible().catch(() => false)
      if (visible) {
        await loc.click()
        await page.waitForTimeout(150)
      }
      landingActions.push({
        button: btnText,
        visible,
        clickResponseMs: Number((performance.now() - t0).toFixed(2)),
      })
    }

    // Check Mobile Viewport Landing
    currentTag = 'landing-mobile'
    const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const mobilePage = await mobileContext.newPage()
    mobilePage.setDefaultTimeout(6000)
    attachListeners(mobilePage, () => currentTag)
    await mobilePage.goto(clientUrl, { waitUntil: 'load', timeout: 30000 })
    await mobilePage.waitForSelector('button:has-text("Launch as Student")', { timeout: 15000 })
    await mobilePage.waitForTimeout(300)
    const mobileLandingAudit = await inspectPageButtons(mobilePage)
    const mobileTopDemoVisible = await mobilePage.getByRole('button', { name: 'Demo Student' }).isVisible().catch(() => false)
    const mobileSummitDemoVisible = await mobilePage.getByRole('button', { name: 'Launch as Student' }).isVisible().catch(() => false)
    await mobileContext.close()

    // 2. Demo Student Login & Full Route + Button Audit
    console.log('[4/5] Checking Student mode drawers, routes, and buttons...')
    currentTag = 'demo-student-login'
    await page.evaluate(() => window.scrollTo(0, 0))
    const demoStudentBtn = page.getByRole('button', { name: 'Demo Student' }).first()
    const tLogin0 = performance.now()
    await demoStudentBtn.click()
    await page.waitForURL('**/dashboard', { timeout: 10000 })
    await page.waitForSelector('.placify-dashboard-refresh, .pnew-dashboard-shell', { timeout: 10000 })
    const studentLoginMs = Number((performance.now() - tLogin0).toFixed(2))

    // Test Student Dashboard buttons & drawers/modals
    const dashboardInteractions = []
    const testDrawerToggle = async (label, triggerSelector, closeSelector, expectedTextOrSelector) => {
      const t0 = performance.now()
      try {
        const trigger = page.locator(triggerSelector).first()
        await trigger.waitFor({ state: 'visible', timeout: 4000 })
        await trigger.click()
        await page.locator(expectedTextOrSelector).first().waitFor({ state: 'visible', timeout: 4000 })
        const openMs = Number((performance.now() - t0).toFixed(2))
        if (closeSelector) {
          const closer = page.locator(closeSelector).first()
          if (await closer.isVisible().catch(() => false)) {
            await closer.click()
          } else {
            await page.keyboard.press('Escape')
          }
        } else {
          await page.keyboard.press('Escape')
        }
        await page.waitForTimeout(200)
        dashboardInteractions.push({ feature: label, passed: true, responseMs: openMs })
      } catch (err) {
        dashboardInteractions.push({ feature: label, passed: false, responseMs: Number((performance.now() - t0).toFixed(2)), error: err.message })
      }
    }

    // Profile menu open/close
    await testDrawerToggle('Profile Menu Toggle', 'button[aria-label="Open profile menu"]', 'button[aria-label="Open profile menu"]', '.pnew-dashboard-profile-menu')
    // Mock Timer modal open/close
    await testDrawerToggle('Mock Timer Modal', 'button:has-text("Mock Timer")', 'button:has-text("Cancel"), button[aria-label="Close"]', 'text=/Mock|Timer|Duration|Focus/i')
    // AI Coach drawer open/close
    await testDrawerToggle('AI Coach Drawer', '.refresh-ai-coach', 'button[title="Close AI Panel"]', 'button[title="Open Full Page View"]')
    // Sticky Notes quick inline create
    await testDrawerToggle('Sticky Notes Inline Form', 'button[aria-label="Add a note"]', 'button:has-text("Cancel")', 'textarea[aria-label="New sticky note"]')
    // Invites drawer
    await testDrawerToggle('Notifications / Invites Drawer', 'button[aria-label="Open notifications"]', 'div.fixed.inset-0.bg-black\\/50', 'text=/Invite|Share|Notification/i')

    // Test Dock Rail hover tooltip response
    let dockTooltipResult = { passed: false }
    try {
      const tDock0 = performance.now()
      await page.locator('.pnew-dashboard-rail__button').first().hover()
      await page.locator('.pnew-dock-tooltip').waitFor({ state: 'visible', timeout: 2000 })
      const tooltipText = await page.locator('.pnew-dock-tooltip').innerText()
      dockTooltipResult = {
        passed: true,
        tooltipText,
        responseMs: Number((performance.now() - tDock0).toFixed(2)),
      }
    } catch (err) {
      dockTooltipResult = { passed: false, error: err.message }
    }

    // Navigate through all Student routes via client-side navigation (SPA clicks or pushState + verify render)
    const studentRoutes = [
      { path: '/dashboard', name: 'Student Dashboard', waitFor: 'h1' },
      { path: '/problems', name: 'Problem Log', waitFor: 'h1:has-text("Problem Log")', clickTests: ['button:has-text("Aptitude")', 'button:has-text("DSA")'] },
      { path: '/topics', name: 'Topic Mastery', waitFor: 'h1, h2' },
      { path: '/applications', name: 'Applications Kanban', waitFor: 'h1:has-text("Applications")', clickTests: ['button:has-text("Add Application")'] },
      { path: '/classroom', name: 'Classroom Vault', waitFor: 'h1, h2' },
      { path: '/courses', name: 'Course Vault', waitFor: 'h1, h2' },
      { path: '/dsa-lab', name: 'DSA 3D Lab', waitFor: 'h1, h2' },
      { path: '/dsa-courses', name: 'DSA Masterclass', waitFor: 'h1, h2' },
      { path: '/playground', name: 'Code Playground', waitFor: 'h1, h2, textarea, pre' },
      { path: '/library', name: 'Resource Library', waitFor: 'h1, h2' },
      { path: '/notes', name: 'Notes & Notebook', waitFor: 'h1, h2, button' },
      { path: '/bookmarks', name: 'Bookmarks', waitFor: 'h1, h2' },
      { path: '/shares', name: 'Shares & Invites', waitFor: 'h1, h2' },
      { path: '/community', name: 'Community Hub', waitFor: 'h1, h2' },
      { path: '/ai-coach', name: 'AI Placement Coach', waitFor: 'h1:has-text("Kai AI Coach")' },
    ]

    const routeResults = []
    for (const route of studentRoutes) {
      currentTag = `route:${route.path}`
      const tRoute0 = performance.now()
      let error = null
      let buttonAudit = null
      const clickResults = []

      try {
        if (route.path === '/ai-coach') {
          await page.locator('a[href="/ai-coach"]').first().click()
          await page.locator('button[title="Open Full Page View"]').waitFor({ state: 'visible', timeout: 4000 })
          await page.locator('button[title="Open Full Page View"]').click()
        } else {
          const navLink = page.locator(`a[href="${route.path}"]`).first()
          if (await navLink.isVisible().catch(() => false)) {
            await navLink.click()
          } else {
            await page.evaluate((targetPath) => {
              window.history.pushState({}, '', targetPath)
              window.dispatchEvent(new PopStateEvent('popstate'))
            }, route.path)
          }
        }
        await page.waitForSelector(route.waitFor, { timeout: 6000 })
        await page.evaluate(() => window.scrollTo(0, 0))
        await page.waitForTimeout(250)
      } catch (err) {
        error = err.message
      }

      const renderMs = Number((performance.now() - tRoute0).toFixed(2))
      buttonAudit = await inspectPageButtons(page).catch(() => null)

      if (route.clickTests && !error) {
        for (const sel of route.clickTests) {
          const tClick0 = performance.now()
          try {
            const el = page.locator(sel).first()
            if (await el.isVisible().catch(() => false)) {
              await el.click()
              await page.waitForTimeout(150)
              clickResults.push({ selector: sel, passed: true, responseMs: Number((performance.now() - tClick0).toFixed(2)) })
              // Close any dialog that may have opened
              await page.keyboard.press('Escape').catch(() => {})
            } else {
              clickResults.push({ selector: sel, passed: false, error: 'Not visible' })
            }
          } catch (err) {
            clickResults.push({ selector: sel, passed: false, error: err.message })
          }
        }
      }

      const bodyTextLen = await page.evaluate(() => document.body.innerText.trim().length)
      routeResults.push({
        path: route.path,
        name: route.name,
        passed: !error && bodyTextLen > 20,
        renderMs,
        bodyTextLen,
        error,
        buttonAudit,
        clickResults,
      })
    }

    // 2b. Check Demo Session Persistence across browser reload
    await page.locator('a[href="/dashboard"]').first().click()
    await page.waitForSelector('.placify-dashboard-refresh', { timeout: 6000 })
    await page.reload({ waitUntil: 'load', timeout: 15000 })
    await page.waitForTimeout(1800)
    const demoPersistedAfterReload = await page.locator('.placify-dashboard-refresh').isVisible().catch(() => false)

    // 3. Sign out (if still signed in) -> Test Demo Faculty (Teacher) Mode
    console.log('[5/5] Checking Teacher & PhD modes...')
    currentTag = 'demo-teacher'
    if (demoPersistedAfterReload) {
      await page.locator('button[aria-label="Open profile menu"]').click()
      await page.getByRole('button', { name: /Sign out/i }).click()
    }
    await page.waitForSelector('button:has-text("Demo Faculty")', { timeout: 8000 })

    const tTeacher0 = performance.now()
    await page.getByRole('button', { name: 'Demo Faculty' }).first().click()
    await page.waitForURL('**/dashboard', { timeout: 10000 })
    await page.waitForSelector('text=Courses & Rosters', { timeout: 10000 })
    const teacherLoadMs = Number((performance.now() - tTeacher0).toFixed(2))

    const teacherTabs = [
      'Courses & Rosters',
      'Syllabus Tracker & Pace',
      'Class Routine & Proxy',
      'Coding Assessments',
      'Research Manager',
      'Notices & Office Hours',
    ]
    const teacherTabResults = []
    for (const tab of teacherTabs) {
      currentTag = `teacher-tab:${tab}`
      const t0 = performance.now()
      try {
        await page.getByRole('button', { name: tab }).first().click()
        await page.waitForTimeout(200)
        const audit = await inspectPageButtons(page)
        teacherTabResults.push({
          tab,
          passed: true,
          responseMs: Number((performance.now() - t0).toFixed(2)),
          visibleButtons: audit.totalVisibleInteractive,
          overlappedButtons: audit.overlappedCount,
        })
      } catch (err) {
        teacherTabResults.push({
          tab,
          passed: false,
          responseMs: Number((performance.now() - t0).toFixed(2)),
          error: err.message,
        })
      }
    }

    // 4. Sign out -> Test Demo PhD Mode
    currentTag = 'demo-phd'
    await page.locator('button[aria-label="Open profile menu"]').click()
    await page.getByRole('button', { name: /Sign out/i }).click()
    await page.waitForSelector('button:has-text("Demo PhD")', { timeout: 8000 })

    const tPhd0 = performance.now()
    await page.getByRole('button', { name: 'Demo PhD' }).first().click()
    await page.waitForURL('**/dashboard', { timeout: 10000 })
    await page.waitForSelector('text=Dashboard Overview', { timeout: 10000 })
    const phdLoadMs = Number((performance.now() - tPhd0).toFixed(2))

    const phdTabs = [
      'Dashboard Overview',
      'TA Operations & Proctoring',
      'Supervisor Meeting Logbook',
      'Grants & Expense Tracker',
    ]
    const phdTabResults = []
    for (const tab of phdTabs) {
      currentTag = `phd-tab:${tab}`
      const t0 = performance.now()
      try {
        await page.getByRole('button', { name: tab }).first().click()
        await page.waitForTimeout(200)
        phdTabResults.push({
          tab,
          passed: true,
          responseMs: Number((performance.now() - t0).toFixed(2)),
        })
      } catch (err) {
        phdTabResults.push({
          tab,
          passed: false,
          responseMs: Number((performance.now() - t0).toFixed(2)),
          error: err.message,
        })
      }
    }

    // Test Add Research Paper modal on PhD overview
    await page.getByRole('button', { name: 'Dashboard Overview' }).first().click()
    let phdModalResult = { passed: false }
    try {
      const t0 = performance.now()
      await page.getByRole('button', { name: /Add Research Paper/i }).click()
      await page.waitForSelector('input[placeholder*="Paper" i], form button[type="submit"]', { timeout: 3000 })
      phdModalResult = { passed: true, responseMs: Number((performance.now() - t0).toFixed(2)) }
      await page.keyboard.press('Escape')
    } catch (err) {
      phdModalResult = { passed: false, error: err.message }
    }

    await context.close()

    return {
      clientUrl,
      browserExecutable: executablePath,
      landing: {
        coldLoadMs,
        warmReloadMs,
        perfMetrics,
        desktopButtons: landingButtonsAudit,
        landingActions,
        mobileButtons: mobileLandingAudit,
        mobileTopDemoVisible,
        mobileSummitDemoVisible,
      },
      student: {
        loginTransitionMs: studentLoginMs,
        demoPersistedAfterReload,
        dockTooltip: dockTooltipResult,
        drawersAndModals: dashboardInteractions,
        routes: routeResults,
      },
      teacher: {
        loginTransitionMs: teacherLoadMs,
        tabs: teacherTabResults,
      },
      phd: {
        loginTransitionMs: phdLoadMs,
        tabs: phdTabResults,
        addPaperModal: phdModalResult,
      },
      runtimeDiagnostics: {
        consoleErrorsCount: consoleErrors.length,
        consoleErrors: consoleErrors.slice(0, 25),
        pageErrorsCount: pageErrors.length,
        pageErrors: pageErrors.slice(0, 25),
        failedRequestsCount: failedRequests.length,
        failedRequests: failedRequests.slice(0, 25),
        httpErrorsCount: httpErrors.length,
        httpErrors: httpErrors.slice(0, 25),
      },
    }
  } finally {
    await browser.close()
  }
}

async function runServiceChecks() {
  const dotenv = require(path.join(SERVER_DIR, 'node_modules', 'dotenv'))
  const serverEnvPath = path.join(SERVER_DIR, '.env')
  if (fs.existsSync(serverEnvPath)) {
    dotenv.config({ path: serverEnvPath, override: false })
  }

  const results = {
    geminiKeyConfigured: Boolean(process.env.GEMINI_API_KEY),
    urlParser: null,
    geminiExplainTopic: null,
    geminiChat: null,
  }

  // 1. URL Parser (LeetCode GraphQL)
  const tUrl0 = performance.now()
  try {
    const { parseProblemUrl } = await import(pathToFileURL(path.join(SERVER_DIR, 'src', 'services', 'urlParser.js')).href)
    const parsed = await parseProblemUrl('https://leetcode.com/problems/two-sum/')
    results.urlParser = {
      passed: Boolean(parsed?.title && parsed?.platform === 'LeetCode'),
      responseMs: Number((performance.now() - tUrl0).toFixed(2)),
      sample: { title: parsed.title, platform: parsed.platform, difficulty: parsed.difficulty, tag: parsed.tag },
    }
  } catch (err) {
    results.urlParser = {
      passed: false,
      responseMs: Number((performance.now() - tUrl0).toFixed(2)),
      error: err.message,
    }
  }

  // 2. Gemini AI Service (if GEMINI_API_KEY is configured)
  if (process.env.GEMINI_API_KEY) {
    const geminiMod = await import(pathToFileURL(path.join(SERVER_DIR, 'src', 'services', 'geminiService.js')).href)

    const tExp0 = performance.now()
    try {
      const exp = await geminiMod.explainTopic('Binary Search')
      results.geminiExplainTopic = {
        passed: Array.isArray(exp?.bullets) && exp.bullets.length > 0,
        responseMs: Number((performance.now() - tExp0).toFixed(2)),
        bulletsCount: Array.isArray(exp?.bullets) ? exp.bullets.length : 0,
      }
    } catch (err) {
      results.geminiExplainTopic = {
        passed: false,
        responseMs: Number((performance.now() - tExp0).toFixed(2)),
        error: err.message,
      }
    }

    const tChat0 = performance.now()
    try {
      const chatRes = await geminiMod.chatWithGemini({
        messages: [{ role: 'user', content: 'Reply with one short sentence tip for practicing arrays.' }],
      })
      const replyText = typeof chatRes === 'string' ? chatRes : (chatRes?.reply || chatRes?.text || JSON.stringify(chatRes))
      results.geminiChat = {
        passed: Boolean(replyText && replyText.length > 5),
        responseMs: Number((performance.now() - tChat0).toFixed(2)),
        replyLength: replyText ? replyText.length : 0,
      }
    } catch (err) {
      results.geminiChat = {
        passed: false,
        responseMs: Number((performance.now() - tChat0).toFixed(2)),
        error: err.message,
      }
    }
  }

  return results
}

function buildMarkdownReport(report) {
  const lines = []
  lines.push(`# Placify Feature, Response Time & UI Check Report`)
  lines.push(`Generated: ${report.timestamp}`)
  lines.push('')

  // Environment & Boot Diagnostics
  lines.push(`## 0. Environment & Boot Diagnostics`)
  lines.push(`- **\`client/.env\` present:** ${report.environment.clientEnvExists ? 'Yes' : 'No (using test Firebase config for local check)'}`)
  lines.push(`- **\`server/.env\` present:** ${report.environment.serverEnvExists ? 'Yes' : 'No'}`)
  lines.push(`- **Client Check Mode:** ${report.environment.clientMode}`)
  if (report.environment.unconfiguredBuildError) {
    lines.push(`- **Unconfigured Build Boot Check:** FAIL — \`${report.environment.unconfiguredBuildError}\` (blank screen when \`VITE_FIREBASE_API_KEY\` is missing, even for Demo Mode)`)
  }
  lines.push('')

  // Static audit
  lines.push(`## 1. Static Code & Bundle Audit`)
  lines.push(`- **Source files scanned:** ${report.staticAudit.filesScanned}`)
  lines.push(`- **Button elements in JSX:** ${report.staticAudit.totalButtonsFoundInCode}`)
  lines.push(`- **Empty \`onClick={() => {}}\` handlers:** ${report.staticAudit.noopHandlers}`)
  lines.push(`- **Placeholder \`href="#"\` links:** ${report.staticAudit.placeholderLinks}`)
  lines.push(`- **Icon-only buttons possibly missing \`aria-label\`/\`title\`:** ${report.staticAudit.unlabelledIconButtonsHeuristic}`)
  if (report.staticAudit.bundleStats.length) {
    lines.push(`- **Top built assets:** ${report.staticAudit.bundleStats.map((b) => `\`${b.file}\` (${b.sizeKB} KB)`).join(', ')}`)
  }
  if (report.staticAudit.issues.length) {
    lines.push('')
    lines.push(`### Static Findings`)
    for (const iss of report.staticAudit.issues) {
      lines.push(`- **[${iss.severity}]** \`${iss.file}\`: ${iss.message}`)
    }
  }
  lines.push('')

  // API checks
  lines.push(`## 2. Backend API & Socket.IO Response Times (${report.api.apiUrl})`)
  lines.push(`| Endpoint | Method | Status | Avg (ms) | P95 (ms) | Result |`)
  lines.push(`|---|---|---:|---:|---:|:---:|`)
  for (const ep of report.api.endpoints) {
    lines.push(`| \`${ep.url.replace(report.api.apiUrl, '')}\` | ${ep.method} | ${ep.status ?? 'ERR'} | ${ep.avgMs} | ${ep.p95Ms} | ${ep.passed ? 'PASS' : 'FAIL'} |`)
  }
  lines.push('')
  lines.push(`- **Invalid Bearer Token Check:** HTTP ${report.api.invalidTokenAuthGuard.status} (${report.api.invalidTokenAuthGuard.avgMs} ms) — ${report.api.invalidTokenAuthGuard.passed ? 'PASS' : 'FAIL'}`)
  lines.push(`- **Socket.IO Real-Time:** ${report.api.socketRealtime.passed ? `PASS (Connect: ${report.api.socketRealtime.connectLatencyMs} ms, Invite RT: ${report.api.socketRealtime.inviteRoundTripMs} ms, Notebook Sync RT: ${report.api.socketRealtime.notebookSyncRoundTripMs} ms)` : `FAIL (${report.api.socketRealtime.error})`}`)
  if (report.services) {
    lines.push('')
    lines.push(`### Backend Service Checks`)
    if (report.services.urlParser) {
      const up = report.services.urlParser
      lines.push(`- **URL Parser (LeetCode GraphQL):** ${up.passed ? `PASS (${up.responseMs} ms — "${up.sample?.title}", ${up.sample?.difficulty}, ${up.sample?.tag})` : `FAIL (${up.responseMs} ms — ${up.error})`}`)
    }
    if (report.services.geminiKeyConfigured) {
      const ge = report.services.geminiExplainTopic
      const gc = report.services.geminiChat
      lines.push(`- **Gemini AI \`explainTopic\`:** ${ge?.passed ? `PASS (${ge.responseMs} ms, ${ge.bulletsCount} bullets)` : `FAIL (${ge?.responseMs} ms — ${ge?.error})`}`)
      lines.push(`- **Gemini AI \`chatWithGemini\`:** ${gc?.passed ? `PASS (${gc.responseMs} ms, ${gc.replyLength} chars)` : `FAIL (${gc?.responseMs} ms — ${gc?.error})`}`)
    } else {
      lines.push(`- **Gemini AI Services:** SKIPPED (\`GEMINI_API_KEY\` not configured)`)
    }
  }
  lines.push('')

  // Browser checks
  const br = report.browser
  lines.push(`## 3. Frontend Performance & Landing Page (${br.clientUrl})`)
  lines.push(`- **Cold Load Time:** ${br.landing.coldLoadMs} ms | **Warm Reload:** ${br.landing.warmReloadMs} ms`)
  lines.push(`- **TTFB:** ${br.landing.perfMetrics.ttfbMs} ms | **DOMContentLoaded:** ${br.landing.perfMetrics.domContentLoadedMs} ms | **First Contentful Paint:** ${br.landing.perfMetrics.firstContentfulPaintMs} ms`)
  lines.push(`- **Resources Loaded:** ${br.landing.perfMetrics.resourceCount} (${br.landing.perfMetrics.totalTransferKB} KB transferred)`)
  lines.push(`- **Desktop Visible Interactive Controls:** ${br.landing.desktopButtons.totalVisibleInteractive} (Disabled: ${br.landing.desktopButtons.disabledCount}, Overlapped: ${br.landing.desktopButtons.overlappedCount}, Missing Labels: ${br.landing.desktopButtons.missingLabelCount}, Horizontal Overflow: ${br.landing.desktopButtons.horizontalOverflowPx}px)`)
  lines.push(`- **Mobile (390x844) Overflow:** ${br.landing.mobileButtons.horizontalOverflowPx}px | Top-bar Demo visible: ${br.landing.mobileTopDemoVisible} | Summit Launch visible: ${br.landing.mobileSummitDemoVisible}`)
  lines.push('')

  lines.push(`## 4. Student Mode Routes & Interactive Controls`)
  lines.push(`- **Demo Student Login Transition:** ${br.student.loginTransitionMs} ms`)
  lines.push(`- **Demo Session Survives Browser Reload:** ${br.student.demoPersistedAfterReload ? 'PASS' : 'FAIL (onAuthStateChanged wipes demo localStorage on reload)'}`)
  lines.push(`- **Dock Rail Hover Tooltip:** ${br.student.dockTooltip.passed ? `PASS (${br.student.dockTooltip.responseMs} ms, "${br.student.dockTooltip.tooltipText}")` : `FAIL (${br.student.dockTooltip.error})`}`)
  lines.push('')
  lines.push(`### Drawers & Modals`)
  for (const d of br.student.drawersAndModals) {
    lines.push(`- **${d.feature}:** ${d.passed ? `PASS (${d.responseMs} ms)` : `FAIL (${d.error})`}`)
  }
  lines.push('')
  lines.push(`### Route Render Times & Button Audit`)
  lines.push(`| Route | Page | Render (ms) | Visible Buttons | Overlapped | Missing Labels | Overflow (px) | Status |`)
  lines.push(`|---|---|---:|---:|---:|---:|---:|:---:|`)
  for (const r of br.student.routes) {
    const ba = r.buttonAudit || {}
    lines.push(`| \`${r.path}\` | ${r.name} | ${r.renderMs} | ${ba.totalVisibleInteractive ?? '-'} | ${ba.overlappedCount ?? '-'} | ${ba.missingLabelCount ?? '-'} | ${ba.horizontalOverflowPx ?? '-'} | ${r.passed ? 'PASS' : 'FAIL'} |`)
  }
  const routesWithOverlaps = br.student.routes.filter((r) => (r.buttonAudit?.overlappedCount || 0) > 0)
  if (routesWithOverlaps.length) {
    lines.push('')
    lines.push(`### Overlapping Buttons Detected`)
    for (const r of routesWithOverlaps) {
      for (const ob of r.buttonAudit.overlappedButtons) {
        lines.push(`- \`${r.path}\`: **${ob.label}** intercepted by \`${ob.blockedBy}\``)
      }
    }
  }
  lines.push('')

  lines.push(`## 5. Teacher & PhD Modes`)
  lines.push(`- **Demo Faculty Login Transition:** ${br.teacher.loginTransitionMs} ms`)
  for (const t of br.teacher.tabs) {
    lines.push(`  - Tab **${t.tab}**: ${t.passed ? `PASS (${t.responseMs} ms, ${t.visibleButtons} buttons, ${t.overlappedButtons} overlapped)` : `FAIL (${t.error})`}`)
  }
  lines.push(`- **Demo PhD Login Transition:** ${br.phd.loginTransitionMs} ms`)
  for (const t of br.phd.tabs) {
    lines.push(`  - Tab **${t.tab}**: ${t.passed ? `PASS (${t.responseMs} ms)` : `FAIL (${t.error})`}`)
  }
  lines.push(`  - Modal **Add Research Paper**: ${br.phd.addPaperModal.passed ? `PASS (${br.phd.addPaperModal.responseMs} ms)` : `FAIL (${br.phd.addPaperModal.error})`}`)
  lines.push('')

  lines.push(`## 6. Runtime Console & Network Diagnostics`)
  lines.push(`- **Page Uncaught Errors:** ${br.runtimeDiagnostics.pageErrorsCount}`)
  lines.push(`- **Console Errors:** ${br.runtimeDiagnostics.consoleErrorsCount}`)
  lines.push(`- **Failed Network Requests:** ${br.runtimeDiagnostics.failedRequestsCount}`)
  lines.push(`- **HTTP >= 400 Responses:** ${br.runtimeDiagnostics.httpErrorsCount}`)
  if (br.runtimeDiagnostics.pageErrors.length) {
    lines.push('### Page Errors')
    for (const e of br.runtimeDiagnostics.pageErrors) lines.push(`- [${e.context}] ${e.message}`)
  }
  if (br.runtimeDiagnostics.consoleErrors.length) {
    lines.push('### Console Errors (sample)')
    for (const e of br.runtimeDiagnostics.consoleErrors.slice(0, 10)) lines.push(`- [${e.context}] ${e.text}`)
  }

  return lines.join('\n')
}

async function probeUnconfiguredDist(distUrl) {
  const executablePath = findBrowserExecutable()
  if (!executablePath) return null
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--disable-gpu', '--no-sandbox'],
  })
  try {
    const page = await browser.newPage()
    let errMsg = null
    page.on('pageerror', (err) => {
      if (!errMsg) errMsg = err.message
    })
    await page.goto(distUrl, { waitUntil: 'load', timeout: 15000 })
    await page.waitForTimeout(500)
    const bodyLen = await page.evaluate(() => document.body.innerText.trim().length)
    return bodyLen === 0 ? (errMsg || 'Blank screen rendered') : null
  } finally {
    await browser.close()
  }
}

async function main() {
  const spawned = []
  let apiUrl = EXTERNAL_API_URL
  let clientUrl = EXTERNAL_CLIENT_URL
  const clientEnvExists = fs.existsSync(path.join(CLIENT_DIR, '.env')) || fs.existsSync(path.join(CLIENT_DIR, '.env.local'))
  const serverEnvExists = fs.existsSync(path.join(SERVER_DIR, '.env'))
  let clientMode = EXTERNAL_CLIENT_URL ? 'external-url' : (clientEnvExists ? 'vite-preview' : 'vite-dev (fallback test Firebase config)')
  let unconfiguredBuildError = null

  try {
    if (!apiUrl) {
      apiUrl = `http://127.0.0.1:${DEFAULT_API_PORT}`
      const serverProc = spawn(process.execPath, ['src/index.js'], {
        cwd: SERVER_DIR,
        env: { ...process.env, PORT: String(DEFAULT_API_PORT), CLIENT_URL: `http://127.0.0.1:${DEFAULT_CLIENT_PORT}` },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      spawned.push(serverProc)
      await waitForHttp(`${apiUrl}/health`, 15000)
    }

    if (!clientUrl) {
      const viteBin = path.join(CLIENT_DIR, 'node_modules', 'vite', 'bin', 'vite.js')
      const distIndex = path.join(CLIENT_DIR, 'dist', 'index.html')

      if (!clientEnvExists && fs.existsSync(distIndex)) {
        const previewProc = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(DEFAULT_CLIENT_PORT + 1), '--strictPort'], {
          cwd: CLIENT_DIR,
          stdio: ['ignore', 'pipe', 'pipe'],
        })
        spawned.push(previewProc)
        const probeUrl = `http://127.0.0.1:${DEFAULT_CLIENT_PORT + 1}`
        await waitForHttp(probeUrl, 15000)
        unconfiguredBuildError = await probeUnconfiguredDist(probeUrl)
        try { previewProc.kill() } catch {}
      }

      clientUrl = `http://127.0.0.1:${DEFAULT_CLIENT_PORT}`
      if (clientEnvExists && fs.existsSync(distIndex)) {
        const clientProc = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(DEFAULT_CLIENT_PORT), '--strictPort'], {
          cwd: CLIENT_DIR,
          stdio: ['ignore', 'pipe', 'pipe'],
        })
        spawned.push(clientProc)
      } else {
        const testEnv = {
          ...process.env,
          VITE_FIREBASE_API_KEY: 'AIzaSyDummyKeyForLocalFeatureCheck12345',
          VITE_FIREBASE_AUTH_DOMAIN: 'placement-tracker-5acc4.firebaseapp.com',
          VITE_FIREBASE_PROJECT_ID: 'placement-tracker-5acc4',
          VITE_FIREBASE_STORAGE_BUCKET: 'placement-tracker-5acc4.firebasestorage.app',
          VITE_FIREBASE_MESSAGING_SENDER_ID: '123456789012',
          VITE_FIREBASE_APP_ID: '1:123456789012:web:abcdef123456',
          VITE_API_URL: apiUrl,
        }
        const clientProc = spawn(process.execPath, [viteBin, '--host', '127.0.0.1', '--port', String(DEFAULT_CLIENT_PORT), '--strictPort'], {
          cwd: CLIENT_DIR,
          env: testEnv,
          stdio: ['ignore', 'pipe', 'pipe'],
        })
        spawned.push(clientProc)
      }
      await waitForHttp(clientUrl, 20000)
    }

    console.log(`Running Placify feature check against:\n  Client: ${clientUrl} (${clientMode})\n  Server: ${apiUrl}\n`)

    console.log('[1/5] Running static code & bundle audit...')
    const staticAudit = runStaticAudit()
    console.log('[2/5] Running backend API, Socket.IO & service checks...')
    const apiReport = await runApiChecks(apiUrl)
    const servicesReport = await runServiceChecks()
    const browserReport = await runBrowserChecks(clientUrl)

    const report = {
      timestamp: new Date().toISOString(),
      environment: {
        clientEnvExists,
        serverEnvExists,
        clientMode,
        unconfiguredBuildError,
      },
      staticAudit,
      api: apiReport,
      services: servicesReport,
      browser: browserReport,
    }

    fs.writeFileSync(path.join(__dirname, 'report.json'), JSON.stringify(report, null, 2))
    const md = buildMarkdownReport(report)
    fs.writeFileSync(path.join(__dirname, 'report.md'), md)

    console.log(md)
    console.log(`\nSaved reports to:\n  ${path.join(__dirname, 'report.md')}\n  ${path.join(__dirname, 'report.json')}`)
  } finally {
    for (const proc of spawned) {
      try { proc.kill() } catch {}
    }
  }
}

main().catch((err) => {
  console.error('Feature check failed:', err)
  process.exit(1)
})
