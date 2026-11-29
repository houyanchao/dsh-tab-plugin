import type { Context } from '@deepseek-ai/cordis'

export const EMPTY_PANEL_ID = 'dsh-tab-plugin-empty'
const STORAGE_KEY = 'dsh-tab-plugin.window.v1'

export interface SessionTab {
  readonly id: string
  readonly title: string
  readonly running: boolean
  readonly workspaceId: string
}

export interface TabWorkspace {
  readonly id: string
  readonly name: string
  readonly path: string
}

export interface TabSnapshot {
  readonly tabs: readonly SessionTab[]
  readonly activeId: string | null
  readonly creating: boolean
  readonly scope: string | null
  readonly workspaces: readonly TabWorkspace[]
  readonly hasUngrouped: boolean
  readonly createWorkspaceName: string | null
}

export interface TabController {
  subscribe(notify: () => void): () => void
  getSnapshot(): TabSnapshot
  observePanel(id: string | null): void
  open(id: string): void
  close(id: string): void
  move(id: string, toIndex: number): void
  setScope(scope: string | null): void
  create(): Promise<void>
  dispose(): void
}

interface Observable<T> {
  getSnapshot(): T
  subscribe(notify: () => void): () => void
}

interface SessionRow {
  id: string
  title?: string
  displayTitle?: string
  blank?: boolean
  running?: boolean
  cwd?: string
  parentId?: string
  origin?: string
  updatedAt: number
  retainedBy?: { mainView?: number }
}

interface SessionList {
  phase: string
  current?: string
  byId: Record<string, SessionRow>
}

interface Workspace {
  workspaceId: string
  title?: string
  path: string
  createdAt: string
  sessionIds: readonly string[]
}

// DSH 0.1 exposes the selected id and clear(). In 0.2 the workspace owns
// the main view reference. Both generations navigate via uiWorkspace.openSession.
interface Host {
  sessions: {
    list: Observable<SessionList>
    clear?(): void
    create(options: { workspaceId?: string; cwd?: string }): Promise<string>
    retain?(id: string, options: { source: string }): {
      ready: Promise<unknown>
      release(): void
    }
  }
  workspaces: {
    list: Observable<{ items: readonly Workspace[]; archivedSessionIds: readonly string[]; phase?: string }>
  }
  uiWorkspace: {
    openSession(id: string): void
  }
  layout: {
    selectPanel(id: string | null): void
    panelInfo?: Observable<{ activePanelId: string | null }>
    beginNavigation(): AbortSignal
  }
}

interface SavedWindow {
  ids: string[]
  empty: boolean
  scope: string | null
  recent: string[]
  pendingOwners: Map<string, string>
}

function readWindow(): SavedWindow {
  try {
    const saved = sessionStorage.getItem(STORAGE_KEY)
    const value: unknown = JSON.parse(saved ?? 'null')
    if (value && typeof value === 'object' && 'ids' in value && Array.isArray(value.ids)) {
      const ids = [...new Set(value.ids.filter((id): id is string => typeof id === 'string' && id !== ''))]
      const scope = 'scope' in value && typeof value.scope === 'string' ? value.scope : null
      const recent = 'recent' in value && Array.isArray(value.recent)
        ? [...new Set(value.recent.filter((id): id is string => ids.includes(id)))] : []
      const pendingOwners = new Map<string, string>()
      if ('pendingOwners' in value && Array.isArray(value.pendingOwners)) {
        for (const entry of value.pendingOwners) {
          if (Array.isArray(entry) && ids.includes(entry[0]) && typeof entry[1] === 'string' && entry[1]) {
            pendingOwners.set(entry[0], entry[1])
          }
        }
      }
      return { ids, empty: 'empty' in value && value.empty === true, scope, recent, pendingOwners }
    }
  } catch { /* Window storage may be unavailable. */ }
  return { ids: [], empty: false, scope: null, recent: [], pendingOwners: new Map() }
}

function currentSession(list: SessionList, previous: string | null): string | null {
  if ('current' in list) return list.current ?? null
  // The host acquires the next main reference before releasing its predecessor.
  if (previous && list.byId[previous]?.retainedBy?.mainView) return previous
  return Object.values(list.byId).find(row => row.retainedBy?.mainView)?.id ?? null
}

function recentWorkspace(items: readonly Workspace[], list: SessionList): Workspace | undefined {
  let latest: Workspace | undefined
  let latestTime = -Infinity
  for (const item of items) {
    let time = -Infinity
    for (const id of item.sessionIds) {
      const row = list.byId[id]
      if (row) time = Math.max(time, row.updatedAt)
    }
    if (time === -Infinity) time = Date.parse(item.createdAt)
    if (!latest || time > latestTime) {
      latest = item
      latestTime = time
    }
  }
  return latest
}

export function createTabController(ctx: Context): TabController {
  const { sessions, workspaces, uiWorkspace, layout } = ctx as unknown as Host
  const saved = readWindow()
  let { ids, empty, scope, recent } = saved
  const { pendingOwners } = saved
  let restoring = scope !== null
  let restoreEmpty = empty
  let hostActive: string | null = null
  let observedPanel: string | null | undefined = empty ? EMPTY_PANEL_ID : undefined
  let lastOwner: string | undefined
  let lastLooseCwd: string | undefined
  let disposed = false
  let queued = false
  let request: Promise<void> | null = null
  let stored: string | undefined
  const listeners = new Set<() => void>()
  const references = new Map<string, { release(): void }>()
  let sourceItems: readonly Workspace[] | undefined
  const owners = new Map<string, string>()
  let choices: TabWorkspace[] = []
  let snapshot: TabSnapshot = {
    tabs: [], activeId: null, creating: false, scope, workspaces: choices,
    hasUngrouped: false, createWorkspaceName: null,
  }

  function indexWorkspaces(items: readonly Workspace[]): void {
    if (items === sourceItems) return
    sourceItems = items
    owners.clear()
    for (const workspace of items) {
      for (const id of workspace.sessionIds) {
        if (!owners.has(id)) owners.set(id, workspace.workspaceId)
      }
    }
    const next = items.map(({ workspaceId: id, title, path }) => ({
      id, name: title?.trim() || path.split(/[/\\]/).filter(Boolean).pop() || path, path,
    }))
    if (next.length !== choices.length || next.some((item, index) => {
      const other = choices[index]
      return other?.id !== item.id || other.name !== item.name || other.path !== item.path
    })) choices = next
  }

  function ownerOf(id: string, list: SessionList): string {
    // Only explicit registry members belong to a workspace. A catalog subagent
    // is reached through its parent. An ordinary fork has its own membership.
    let key: string | undefined = id
    let visited: Set<string> | undefined
    while (key) {
      const owner = owners.get(key) ?? pendingOwners.get(key)
      if (owner !== undefined) return owner
      const row: SessionRow | undefined = list.byId[key]
      if (row?.origin !== 'subagent' || visited?.has(key)) break
      visited ??= new Set()
      visited.add(key)
      key = row.parentId
    }
    return ''
  }

  function choose(eligible: readonly string[], selected: string | null): string | null {
    if (selected && eligible.includes(selected)) return selected
    return recent.find(id => eligible.includes(id)) ?? eligible[0] ?? null
  }

  function navigate(id: string | null): void {
    if (id !== null) {
      uiWorkspace.openSession(id)
      observedPanel = null
      empty = false
    } else {
      layout.selectPanel(EMPTY_PANEL_ID)
      observedPanel = EMPTY_PANEL_ID
      empty = true
      sessions.clear?.()
    }
  }

  function creationLocation(list: SessionList, items: readonly Workspace[], selected: string | null) {
    const owner = scope ?? (selected ? ownerOf(selected, list) : lastOwner)
    if (owner) return { workspaceId: owner }
    if (owner === '') {
      const recentLoose = recent.find(id => ownerOf(id, list) === '' && list.byId[id]?.cwd)
      const cwd = (selected && ownerOf(selected, list) === '' ? list.byId[selected]?.cwd : undefined)
        ?? (recentLoose ? list.byId[recentLoose]?.cwd : undefined) ?? lastLooseCwd
      return cwd ? { cwd } : {}
    }
    const workspace = recentWorkspace(items, list)
    return workspace ? { workspaceId: workspace.workspaceId } : {}
  }

  function sync(): void {
    if (disposed) return
    const list = sessions.list.getSnapshot()
    const work = workspaces.list.getSnapshot()
    const workspaceReady = work.phase === undefined || work.phase === 'ready'
    const ready = list.phase === 'ready' && workspaceReady
    indexWorkspaces(work.items)
    const removedScope = Boolean(scope && workspaceReady && !choices.some(item => item.id === scope))
    if (removedScope) scope = null
    if (lastOwner && workspaceReady && !choices.some(item => item.id === lastOwner)) lastOwner = undefined

    const archived = new Set(work.archivedSessionIds)
    if (list.phase === 'ready') ids = ids.filter(id => list.byId[id] && !archived.has(id))
    const openIds = new Set(ids)
    recent = recent.filter(id => openIds.has(id))
    for (const [id, owner] of pendingOwners) {
      if (owners.has(id) || !openIds.has(id) || (workspaceReady && !choices.some(item => item.id === owner))) {
        pendingOwners.delete(id)
      }
    }
    const current = currentSession(list, hostActive)
    hostActive = current
    const panel = layout.panelInfo ? layout.panelInfo.getSnapshot().activePanelId : observedPanel
    if (empty && current && panel === null) empty = false
    const selected = !empty && current && list.byId[current] && !archived.has(current) ? current : null

    const lostSelection = scope !== null && !empty && !selected && snapshot.activeId && !openIds.has(snapshot.activeId)
    if (ready && (restoring || removedScope || lostSelection)) {
      const keepEmpty = restoring && restoreEmpty && empty && !removedScope
      restoring = false
      if (!keepEmpty) {
        const eligible = scope === null ? ids : ids.filter(id => ownerOf(id, list) === scope)
        const next = selected && (scope === null || ownerOf(selected, list) === scope)
          ? selected : choose(eligible, null)
        if (next !== selected || (!next && !empty)) {
          navigate(next)
          sync()
          return
        }
      }
    }

    if (selected && !restoring) {
      const owner = ownerOf(selected, list)
      if (scope !== null && workspaceReady) scope = owner
      if (!openIds.has(selected)) {
        ids.push(selected)
        openIds.add(selected)
      }
      if (recent[0] !== selected) recent = [selected, ...recent.filter(id => id !== selected)]
      lastOwner = owner
      if (!owner && list.byId[selected]?.cwd) lastLooseCwd = list.byId[selected]!.cwd
    }

    if (selected && sessions.retain && !references.has(selected)) {
      const ref = sessions.retain(selected, { source: 'dsh-tab-plugin' })
      references.set(selected, ref)
      void ref.ready.catch(() => { /* The host shows the conversation load error. */ })
    }
    for (const [id, ref] of references) {
      if (!openIds.has(id)) {
        references.delete(id)
        ref.release()
      }
    }

    const serialized = JSON.stringify({
      ids, empty, ...(scope !== null && { scope }), ...(recent.length && { recent }),
      ...(pendingOwners.size && { pendingOwners: [...pendingOwners] }),
    })
    if (serialized !== stored) {
      stored = serialized
      try { sessionStorage.setItem(STORAGE_KEY, serialized) } catch { /* Keep the in-memory tabs. */ }
    }

    let hasUngrouped = false
    const tabs: SessionTab[] = []
    for (const id of ids) {
      const owner = ownerOf(id, list)
      if (owner === '') hasUngrouped = true
      if (scope !== null && owner !== scope) continue
      const row = list.byId[id]
      const title = row?.title?.trim() || (!row?.blank && row?.displayTitle !== id ? row?.displayTitle ?? '' : '')
      tabs.push({ id, title, workspaceId: owner, running: row?.running === true })
    }
    const activeId = selected && (scope === null || ownerOf(selected, list) === scope) ? selected : null
    const target = creationLocation(list, work.items, activeId)
    const createWorkspaceName = target.workspaceId ? choices.find(item => item.id === target.workspaceId)?.name ?? null : null
    const creating = request !== null
    const sameTabs = tabs.length === snapshot.tabs.length && tabs.every((tab, index) => {
      const previous = snapshot.tabs[index]
      return previous?.id === tab.id && previous.title === tab.title && previous.running === tab.running
        && previous.workspaceId === tab.workspaceId
    })
    if (sameTabs && snapshot.activeId === activeId && snapshot.creating === creating && snapshot.scope === scope
      && snapshot.workspaces === choices && snapshot.createWorkspaceName === createWorkspaceName
      && snapshot.hasUngrouped === hasUngrouped) return
    snapshot = {
      tabs: sameTabs ? snapshot.tabs : tabs, activeId, creating, scope, workspaces: choices,
      hasUngrouped, createWorkspaceName,
    }
    for (const notify of listeners) notify()
  }

  function schedule(): void {
    if (queued || disposed) return
    queued = true
    queueMicrotask(() => { queued = false; sync() })
  }

  const stops = [sessions.list.subscribe(schedule), workspaces.list.subscribe(schedule)]
  if (layout.panelInfo) stops.push(layout.panelInfo.subscribe(schedule))
  if (empty) navigate(null)
  sync()

  function open(id: string): void {
    if (disposed) return
    navigate(id)
    sync()
  }

  function setScope(next: string | null): void {
    if (disposed) return
    sync()
    if (scope === next || (next && !choices.some(item => item.id === next))) return
    const list = sessions.list.getSnapshot()
    // Even if the old selection stays visible, a pending + must not steal focus.
    layout.beginNavigation()
    const phase = workspaces.list.getSnapshot().phase
    if (list.phase !== 'ready' || (phase !== undefined && phase !== 'ready')) {
      // Saved tabs can be visible before the host is able to navigate to them.
      scope = next
      restoring = true
      restoreEmpty = false
      sync()
      return
    }
    const eligible = next === null ? ids : ids.filter(id => ownerOf(id, list) === next)
    const target = choose(eligible, snapshot.activeId)
    if (target !== snapshot.activeId || (!target && !empty)) navigate(target)
    scope = next
    restoring = false
    sync()
  }

  function close(id: string): void {
    if (disposed) return
    sync()
    const visible = snapshot.tabs
    const index = visible.findIndex(tab => tab.id === id)
    if (index < 0) return
    if (id === snapshot.activeId || visible.length === 1) {
      navigate(visible[index + 1]?.id ?? visible[index - 1]?.id ?? null)
    }
    ids = ids.filter(candidate => candidate !== id)
    sync()
  }

  function move(id: string, toIndex: number): void {
    if (disposed || !Number.isInteger(toIndex)) return
    sync()
    const visible = snapshot.tabs.map(tab => tab.id)
    const from = visible.indexOf(id)
    const to = Math.max(0, Math.min(visible.length - 1, toIndex))
    if (from < 0 || from === to) return
    const slots = new Set(visible)
    visible.splice(from, 1)
    visible.splice(to, 0, id)
    let index = 0
    ids = ids.map(key => slots.has(key) ? visible[index++]! : key)
    sync()
  }

  async function createSession(signal: AbortSignal): Promise<void> {
    const location = creationLocation(sessions.list.getSnapshot(), workspaces.list.getSnapshot().items, snapshot.activeId)
    const id = await sessions.create(location)
    if (disposed) return
    if (!ids.includes(id)) ids.push(id)
    // The Session command has succeeded, but Workspace membership travels on
    // a different feed. Bridge only the confirmed destination until it arrives.
    if (location.workspaceId) pendingOwners.set(id, location.workspaceId)
    if (!signal.aborted) navigate(id)
    sync()
  }

  return {
    getSnapshot: () => snapshot,
    subscribe: notify => {
      if (disposed) return () => {}
      listeners.add(notify)
      return () => { listeners.delete(notify) }
    },
    observePanel(id) {
      if (layout.panelInfo || observedPanel === id) return
      observedPanel = id
      schedule()
    },
    open, close, move, setScope,
    create() {
      if (disposed) return Promise.resolve()
      if (request) return request
      sync()
      request = createSession(layout.beginNavigation()).finally(() => { request = null; sync() })
      sync()
      return request
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const stop of stops) stop()
      listeners.clear()
      for (const ref of references.values()) ref.release()
      references.clear()
    },
  }
}
