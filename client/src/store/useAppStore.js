import { create } from 'zustand'

function safeGetStorage(key) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function safeSetStorage(key, value) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Ignore storage unavailable or quota exceeded errors
  }
}

const getInitialTheme = () => {
  const version = safeGetStorage('placify_palette_version')
  if (version !== 'v2') {
    safeSetStorage('placify_palette_version', 'v2')
    safeSetStorage('placify_theme', 'light')
    return 'light'
  }
  const saved = safeGetStorage('placify_theme')
  if (saved) return saved
  return 'light'
}

export const useAppStore = create((set) => ({
  sidebarCollapsed: true, // Default to compact icon sidebar for clean spacious layout
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
  isOffline: !navigator.onLine,
  setOffline: (value) => set({ isOffline: value }),
  
  // Theme State (Dark / Light)
  theme: getInitialTheme(),
  toggleTheme: () => set((s) => {
    const nextTheme = s.theme === 'dark' ? 'light' : 'dark'
    safeSetStorage('placify_theme', nextTheme)
    if (nextTheme === 'dark') {
      document.documentElement.classList.add('dark')
      document.documentElement.classList.remove('light')
    } else {
      document.documentElement.classList.add('light')
      document.documentElement.classList.remove('dark')
    }
    return { theme: nextTheme }
  }),

  // Right Slide-Over AI Coach Panel State
  aiCoachOpen: false,
  openAICoach: () => set({ aiCoachOpen: true, sidebarCollapsed: true }),
  closeAICoach: () => set({ aiCoachOpen: false }),
  toggleAICoach: () => set((s) => ({ aiCoachOpen: !s.aiCoachOpen, sidebarCollapsed: true })),

  // Top Sticky Floating Assessment Timer Capsule State
  assessmentTimerOpen: false,
  timerSetupModalOpen: false,
  activeTimerSeconds: 45 * 60, // Default 45 mins
  openTimerSetup: () => set({ timerSetupModalOpen: true }),
  closeTimerSetup: () => set({ timerSetupModalOpen: false }),
  openAssessmentTimer: () => set({ assessmentTimerOpen: true }),
  closeAssessmentTimer: () => set({ assessmentTimerOpen: false }),
  toggleAssessmentTimer: () => set((s) => ({ assessmentTimerOpen: !s.assessmentTimerOpen })),
  startTimerWithDuration: (seconds) => {
    set({
      activeTimerSeconds: seconds,
      timerSetupModalOpen: false,
      assessmentTimerOpen: true,
    })
  },

  // Right Slide-Over Notes & Notebooks Drawer State
  stickyNotesOpen: false,
  notesDrawerTab: 'notebooks', // 'notebooks' | 'stickies'
  activeNotebookId: null,
  notebookExpanded: false,
  setNotesDrawerTab: (tab) => set({ notesDrawerTab: tab }),
  setActiveNotebookId: (id) => set({ activeNotebookId: id }),
  toggleNotebookExpanded: () => set((s) => ({ notebookExpanded: !s.notebookExpanded })),
  setNotebookExpanded: (expanded) => set({ notebookExpanded: expanded }),
  openStickyNotes: () => set({ stickyNotesOpen: true, notesDrawerTab: 'stickies', sidebarCollapsed: true }),
  openNotebooks: (notebookId = null) => set({
    stickyNotesOpen: true,
    notesDrawerTab: 'notebooks',
    activeNotebookId: notebookId,
    sidebarCollapsed: true
  }),
  closeStickyNotes: () => set({ stickyNotesOpen: false }),
  toggleStickyNotes: () => set((s) => ({ stickyNotesOpen: !s.stickyNotesOpen, sidebarCollapsed: true })),

  // Group Study Modal State
  groupStudyOpen: false,
  activeStudyRoomId: null,
  openGroupStudy: (roomId = null) => {
    const finalRoomId = roomId || `room-${Date.now().toString(36).slice(-4)}-${Math.random().toString(36).substring(2, 6)}`
    set({ groupStudyOpen: true, activeStudyRoomId: finalRoomId })
  },
  closeGroupStudy: () => set({ groupStudyOpen: false, activeStudyRoomId: null }),

  // Pending Invites State
  pendingInvites: [],
  invitesDrawerOpen: false,
  toggleInvitesDrawer: () => set(s => ({ invitesDrawerOpen: !s.invitesDrawerOpen, sidebarCollapsed: true })),
  closeInvitesDrawer: () => set({ invitesDrawerOpen: false }),
  addInvite: (invite) => set((s) => ({ pendingInvites: [...s.pendingInvites, invite] })),
  removeInvite: (roomId) => set((s) => ({ pendingInvites: s.pendingInvites.filter(i => i.roomId !== roomId) })),
}))

