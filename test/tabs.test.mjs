import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTabController, EMPTY_PANEL_ID } from '../src/client/controller.ts'

function store(initial) {
  let value = initial
  const listeners = new Set()
  return {
    getSnapshot: () => value,
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn) },
    set(next) { value = next; for (const fn of listeners) fn() },
    listenerCount: () => listeners.size,
  }
}

function workspace(id, sessionIds = []) {
  return { workspaceId: id, path: '/' + id, sessionIds, createdAt: '2026-01-01T00:00:00Z' }
}

// Model the published host navigation semantics. In 0.2 a new main lease is
// acquired first, then the previous main lease is released, then the panel opens.
function host(modern, initial = ['a', 'b', 'c'], items = [workspace('project', initial)]) {
  const data = new Map()
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: { getItem: key => data.get(key) ?? null, setItem: (key, v) => data.set(key, v) },
  })
  const byId = Object.fromEntries(initial.map(id => [id, { id, updatedAt: 0, title: id.toUpperCase(), retainedBy: {} }]))
  const list = store({ phase: 'ready', byId, ...(!modern ? { current: undefined } : {}) })
  const wsList = store({ phase: 'ready', items, archivedSessionIds: [] })
  const panel = store({ activePanelId: null })
  let current
  let nav = new AbortController()
  let counter = 0
  const createCalls = []
  const retainCounts = new Map()
  function row(id, patch) {
    const state = list.getSnapshot()
    list.set({ ...state, byId: { ...state.byId, [id]: { ...state.byId[id], ...patch } } })
  }
  function selectPanel(id) { nav.abort(); panel.set({ activePanelId: id }) }
  function open(id) {
    if (!list.getSnapshot().byId[id]) throw new Error('unknown session')
    if (modern) {
      row(id, { retainedBy: { mainView: id === current ? 2 : 1 } })
      if (current) row(current, { retainedBy: current === id ? { mainView: 1 } : {} })
    } else {
      list.set({ ...list.getSnapshot(), current: id })
    }
    current = id
    selectPanel(null)
  }
  const sessions = {
    list,
    async create(opts) {
      createCalls.push(opts)
      const id = 'new-' + ++counter
      row(id, { id, cwd: opts.cwd, blank: true, updatedAt: counter, retainedBy: {} })
      if (opts.workspaceId) {
        const work = wsList.getSnapshot()
        wsList.set({ ...work, items: work.items.map(item => item.workspaceId === opts.workspaceId
          ? { ...item, sessionIds: [...item.sessionIds, id] }
          : item) })
      }
      return id
    },
  }
  if (modern) sessions.retain = (id, { source }) => {
    assert.equal(source, 'dsh-tab-plugin')
    retainCounts.set(id, (retainCounts.get(id) ?? 0) + 1)
    return { ready: Promise.resolve(), release: () => retainCounts.set(id, retainCounts.get(id) - 1) }
  }
  else sessions.clear = () => { current = undefined; list.set({ ...list.getSnapshot(), current: undefined }) }
  return {
    ctx: {
      sessions,
      layout: { selectPanel, beginNavigation() { nav.abort(); nav = new AbortController(); return nav.signal }, ...(modern ? { panelInfo: panel } : {}) },
      workspaces: { list: wsList },
      uiWorkspace: { openSession: open },
    },
    list, wsList, panel, data, createCalls, open, row, retainCounts,
  }
}

function mount(h) {
  const c = createTabController(h.ctx)
  const report = () => c.observePanel(h.panel.getSnapshot().activePanelId)
  const off = h.panel.subscribe(report)
  report()
  return { ...c, dispose() { off(); c.dispose() } }
}

const flush = () => Promise.resolve()
const ids = c => c.getSnapshot().tabs.map(t => t.id)

function addDraftInputs(h, structured = false) {
  const inputs = new Map()
  const fileOwners = new Map()
  function inputFor({ id }) {
    let input = inputs.get(id)
    if (input) return input
    const state = store({ draft: '', phase: 'plain', queue: [], attachmentIds: [] })
    const update = patch => state.set({ ...state.getSnapshot(), ...patch })
    let draftSnapshot = { text: '', references: [] }
    input = {
      state, update,
      setDraft(draft) {
        if (!structured) {
          assert.equal(typeof draft, 'string')
          update({ draft })
          return
        }
        draftSnapshot = typeof draft === 'string' ? { text: draft, references: [] } : draft
        update({ draft: draftSnapshot.text, occurrences: draftSnapshot.references })
      },
      addAttachments(attachmentIds) { update({ attachmentIds: [...state.getSnapshot().attachmentIds, ...attachmentIds] }); return true },
      removeAttachment(id) { update({ attachmentIds: state.getSnapshot().attachmentIds.filter(item => item !== id) }) },
    }
    if (structured) Object.defineProperty(input, 'draftSnapshot', { get: () => draftSnapshot })
    inputs.set(id, input)
    return input
  }
  h.ctx.sessions.scope = id => h.list.getSnapshot().byId[id] ? { id } : undefined
  h.ctx.sessions.sessionOf = ({ id }) => ({ getSnapshot: () => h.list.getSnapshot().byId[id] })
  h.ctx.conversation = {
    input: { for: inputFor },
    rebindDraftFiles(id, files) { for (const file of files) fileOwners.set(file, id) },
  }
  return { inputFor, fileOwners }
}

function addRefreshTargets(h) {
  const calls = []
  const targets = new Map(Object.keys(h.list.getSnapshot().byId).map(id => {
    const state = store({ blank: false, running: false, openState: 'open' })
    const session = {
      getSnapshot: state.getSnapshot,
      subscribe: state.subscribe,
      async resync() {
        assert.equal(this, session)
        calls.push(id)
      },
    }
    return [id, { ctx: { id }, session, state }]
  }))
  h.ctx.sessions.binding = id => targets.get(id)
  return { calls, targets }
}

test('refresh deduplicates the active session without navigating or changing its draft', async () => {
  const h = host(true, ['a', 'b'])
  const drafts = addDraftInputs(h)
  const { calls, targets } = addRefreshTargets(h)
  const target = targets.get('a')
  const resync = target.session.resync
  let finish
  const gate = new Promise(resolve => { finish = resolve })
  target.session.resync = async function () {
    await resync.call(this)
    await gate
  }
  const c = mount(h)
  c.open('b')
  c.open('a')
  const order = ids(c)
  const draft = drafts.inputFor(target.ctx)
  draft.update({ draft: 'Unsent text', attachmentIds: ['draft-file'] })

  assert.equal(c.canRefresh('a'), true)
  assert.equal(c.canRefresh('b'), false)
  const first = c.refresh('a')
  assert.equal(c.refresh('a'), first)
  await flush()
  assert.deepEqual(calls, ['a'])
  assert.equal(c.getSnapshot().activeId, 'a')
  assert.equal(c.canRefresh('a'), false)

  c.open('b')
  assert.equal(c.refresh('a'), first)
  finish()
  await first
  assert.equal(c.getSnapshot().activeId, 'b')
  assert.deepEqual(ids(c), order)
  assert.deepEqual(calls, ['a'])
  assert.equal(draft.state.getSnapshot().draft, 'Unsent text')
  assert.deepEqual(draft.state.getSnapshot().attachmentIds, ['draft-file'])
  assert.equal(h.retainCounts.get('a'), 1)
  c.dispose()
})

test('refresh rechecks host capability, selection, loading, and sending before rebuilding history', async () => {
  const h = host(false, ['a', 'b'])
  const drafts = addDraftInputs(h)
  const { calls, targets } = addRefreshTargets(h)
  const target = targets.get('a')
  const state = target.state.getSnapshot()
  const c = mount(h)
  c.open('a')

  await assert.rejects(c.refresh('b'), /unavailable/)
  h.ctx.layout.selectPanel('settings')
  assert.equal(c.canRefresh('a'), false)
  await assert.rejects(c.refresh('a'), /unavailable/)
  h.ctx.layout.selectPanel(null)
  h.row('a', { running: true })
  assert.equal(c.canRefresh('a'), false)
  await assert.rejects(c.refresh('a'), /unavailable/)
  h.row('a', { running: false })

  for (const patch of [
    { openState: 'cold' }, { openState: 'loading' }, { running: true },
    { removed: true }, { awaitingFirstTurn: true }, { pendingSubmissions: [{}] },
  ]) {
    target.state.set({ ...state, ...patch })
    assert.equal(c.canRefresh('a'), false)
    await assert.rejects(c.refresh('a'), /unavailable/)
  }
  target.state.set(state)
  drafts.inputFor(target.ctx).update({ phase: 'sending' })
  assert.equal(c.canRefresh('a'), false)
  await assert.rejects(c.refresh('a'), /unavailable/)
  drafts.inputFor(target.ctx).update({ phase: 'plain' })
  delete target.session.resync
  assert.equal(c.canRefresh('a'), false)
  await assert.rejects(c.refresh('a'), /unavailable/)
  assert.deepEqual(calls, [])
  c.dispose()
})

test('active refresh availability follows the session and input without changing the selected tab', async () => {
  const h = host(true, ['a', 'b'])
  const drafts = addDraftInputs(h)
  const { targets } = addRefreshTargets(h)
  const a = targets.get('a')
  const b = targets.get('b')
  const input = drafts.inputFor(a.ctx)
  const ready = a.state.getSnapshot()
  a.state.set({ ...ready, openState: 'loading' })
  const c = mount(h)
  c.open('a')
  assert.equal(c.getSnapshot().refreshableId, null)
  assert.equal(a.state.listenerCount(), 1)
  assert.equal(input.state.listenerCount(), 1)
  const refreshableIds = []
  const stop = c.subscribe(() => refreshableIds.push(c.getSnapshot().refreshableId))

  a.state.set(ready)
  await flush()
  input.update({ draft: 'Unsent draft' })
  await flush()
  input.update({ phase: 'adjudicating' })
  await flush()
  input.update({ phase: 'plain' })
  await flush()
  assert.deepEqual(refreshableIds, ['a', null, 'a'])
  assert.equal(c.getSnapshot().activeId, 'a')
  assert.equal(input.state.getSnapshot().draft, 'Unsent draft')

  c.open('b')
  assert.equal(c.getSnapshot().refreshableId, 'b')
  assert.equal(a.state.listenerCount(), 0)
  assert.equal(input.state.listenerCount(), 0)
  assert.equal(b.state.listenerCount(), 1)
  stop()
  c.dispose()
  assert.equal(b.state.listenerCount(), 0)
})

test('refresh rejects history errors in the host snapshot and remains retryable', async () => {
  const h = host(true, ['a'])
  const { calls, targets } = addRefreshTargets(h)
  const target = targets.get('a')
  const state = target.state.getSnapshot()
  const resync = target.session.resync
  target.session.resync = async () => { target.state.set({ ...state, openState: 'error' }) }
  const c = mount(h)
  c.open('a')

  await assert.rejects(c.refresh('a'), /Could not refresh/)
  assert.equal(c.canRefresh('a'), true)
  target.session.resync = async function () {
    await resync.call(this)
    target.state.set(state)
  }
  await c.refresh('a')
  assert.deepEqual(calls, ['a'])
  assert.equal(c.getSnapshot().activeId, 'a')
  c.dispose()
})

test('moving a blank tab changes its workspace and transfers its draft and attachment', async () => {
  const h = host(true, ['a', 'c'], [workspace('source', ['a']), workspace('target', ['c'])])
  const drafts = addDraftInputs(h)
  h.row('a', { blank: true })
  const c = mount(h)
  c.open('c')
  c.open('a')
  drafts.inputFor({ id: 'a' }).update({ draft: 'Unsent text', attachmentIds: ['draft-file'] })
  assert.equal(c.canMoveBlank('a', 'source'), false)
  assert.equal(c.canMoveBlank('a', 'missing'), false)
  assert.equal(c.canMoveBlank('a', 'target'), true)

  let measured = false
  await c.moveBlank('a', 'target', targetId => {
    measured = true
    assert.equal(targetId, 'new-1')
    assert.equal(c.getSnapshot().activeId, 'a')
    assert.deepEqual(ids(c), ['a', 'c'])
  })
  assert.equal(measured, true)

  const next = c.getSnapshot().activeId
  assert.equal(next, 'new-1')
  assert.deepEqual(ids(c), ['c', 'new-1'])
  assert.equal(c.getSnapshot().tabs[1].workspaceId, 'target')
  assert.deepEqual(h.createCalls, [{ workspaceId: 'target' }])
  assert.equal(drafts.inputFor({ id: next }).state.getSnapshot().draft, 'Unsent text')
  assert.deepEqual(drafts.inputFor({ id: next }).state.getSnapshot().attachmentIds, ['draft-file'])
  assert.equal(drafts.fileOwners.get('draft-file'), next)
  assert.equal(drafts.inputFor({ id: 'a' }).state.getSnapshot().draft, '')
  assert.deepEqual(drafts.inputFor({ id: 'a' }).state.getSnapshot().attachmentIds, [])
  c.dispose()
})

test('moving a blank tab preserves its structured editor document', async () => {
  const h = host(true, ['a'], [workspace('source', ['a']), workspace('target')])
  const drafts = addDraftInputs(h, true)
  h.row('a', { blank: true })
  const c = mount(h)
  c.open('a')
  const source = drafts.inputFor({ id: 'a' })
  const draft = {
    text: '/file @controller.ts\n> Context',
    references: [{ source: 'files', ref: '/source/controller.ts', offset: 6, length: 14, label: 'controller.ts', clipboardText: '@controller.ts', appearance: 'file' }],
    command: { token: '/file ' },
    quotes: [{ offset: 21, length: 9, text: 'Context' }],
  }
  source.setDraft(draft)

  await c.moveBlank('a', 'target')

  const target = drafts.inputFor({ id: 'new-1' })
  assert.equal(c.getSnapshot().activeId, 'new-1')
  assert.deepEqual(target.draftSnapshot, draft)
  assert.deepEqual(source.draftSnapshot, { text: '', references: [] })
  c.dispose()
})

test('moves a structure-only draft and protects a destination with structure and no text', async () => {
  const h = host(true, ['a'], [workspace('source', ['a']), workspace('target')])
  const drafts = addDraftInputs(h, true)
  h.row('a', { blank: true })
  const c = mount(h)
  c.open('a')
  const source = drafts.inputFor({ id: 'a' })
  const firstTarget = drafts.inputFor({ id: 'new-1' })
  const sourceDraft = { text: '', references: [], command: { token: '/file ' } }
  const targetDraft = { text: '', references: [], command: { token: '/goal ' } }
  source.setDraft(sourceDraft)
  firstTarget.setDraft(targetDraft)

  await assert.rejects(c.moveBlank('a', 'target'), /destination already has a draft/)
  assert.deepEqual(ids(c), ['a'])
  assert.deepEqual(source.draftSnapshot, sourceDraft)
  assert.deepEqual(firstTarget.draftSnapshot, targetDraft)

  await c.moveBlank('a', 'target')
  assert.deepEqual(drafts.inputFor({ id: 'new-2' }).draftSnapshot, sourceDraft)
  assert.deepEqual(source.draftSnapshot, { text: '', references: [] })
  c.dispose()
})

test('leaves a structured draft and its attachments in the source after failed destination navigation', async () => {
  const h = host(true, ['a'], [workspace('source', ['a']), workspace('target')])
  const drafts = addDraftInputs(h, true)
  h.row('a', { blank: true })
  const c = mount(h)
  c.open('a')
  const source = drafts.inputFor({ id: 'a' })
  const draft = { text: '> Context', references: [], quotes: [{ offset: 0, length: 9, text: 'Context' }] }
  source.setDraft(draft)
  source.addAttachments(['draft-file'])
  h.ctx.conversation.rebindDraftFiles('a', ['draft-file'])
  h.ctx.uiWorkspace.openSession = () => { throw new Error('Destination unavailable') }

  await assert.rejects(c.moveBlank('a', 'target'), /Destination unavailable/)

  const target = drafts.inputFor({ id: 'new-1' })
  assert.deepEqual(ids(c), ['a'])
  assert.deepEqual(source.draftSnapshot, draft)
  assert.deepEqual(source.state.getSnapshot().attachmentIds, ['draft-file'])
  assert.deepEqual(target.draftSnapshot, { text: '', references: [] })
  assert.deepEqual(target.state.getSnapshot().attachmentIds, [])
  assert.equal(drafts.fileOwners.get('draft-file'), 'a')
  c.dispose()
})

test('keeps a draft with references on a host that only accepts plain text', async () => {
  const h = host(false, ['a'], [workspace('source', ['a']), workspace('target')])
  const drafts = addDraftInputs(h)
  h.row('a', { blank: true })
  const c = mount(h)
  c.open('a')
  const source = drafts.inputFor({ id: 'a' })
  const occurrences = [{ source: 'files', ref: '/source/controller.ts', occurrenceId: 1 }]
  source.update({ draft: '@controller.ts', occurrences })

  await assert.rejects(c.moveBlank('a', 'target'), /cannot transfer a structured draft/)

  assert.deepEqual(ids(c), ['a'])
  assert.deepEqual(h.createCalls, [])
  assert.equal(source.state.getSnapshot().draft, '@controller.ts')
  assert.deepEqual(source.state.getSnapshot().occurrences, occurrences)
  c.dispose()
})

for (const [before, order] of [['c', ['b', 'new-1', 'c']], [null, ['b', 'c', 'new-1']]]) {
  test('moving a blank tab honors the previewed destination ' + (before ?? 'end'), async () => {
    const h = host(true, ['a', 'b', 'c'], [workspace('source', ['a']), workspace('target', ['b', 'c'])])
    addDraftInputs(h)
    h.row('a', { blank: true })
    const c = mount(h)
    for (const id of ['a', 'b', 'c', 'a']) c.open(id)
    await c.moveBlank('a', 'target', undefined, before)
    assert.deepEqual(ids(c), order)
    c.dispose()
  })
}

test('leaves the original tab when the source is sending or destination creation fails', async () => {
  const h = host(false, ['a'], [workspace('source', ['a']), workspace('target')])
  const drafts = addDraftInputs(h)
  h.row('a', { blank: true })
  const c = mount(h)
  c.open('a')
  drafts.inputFor({ id: 'a' }).update({ phase: 'sending', draft: 'Still here' })
  await assert.rejects(c.moveBlank('a', 'target'), /blank draft/)
  assert.deepEqual(h.createCalls, [])
  drafts.inputFor({ id: 'a' }).update({ phase: 'plain' })
  h.ctx.sessions.create = async () => { throw new Error('Unavailable workspace') }
  await assert.rejects(c.moveBlank('a', 'target'), /Unavailable workspace/)
  assert.deepEqual(ids(c), ['a'])
  assert.equal(drafts.inputFor({ id: 'a' }).state.getSnapshot().draft, 'Still here')
  c.dispose()
})

test('rechecks that the original is blank when a move races with the first message', async () => {
  const h = host(false, ['a'], [workspace('source', ['a']), workspace('target')])
  const drafts = addDraftInputs(h)
  h.row('a', { blank: true })
  const c = mount(h)
  c.open('a')
  const draft = drafts.inputFor({ id: 'a' })
  draft.setDraft('Unsent text')
  const create = h.ctx.sessions.create
  h.ctx.sessions.create = async options => {
    const id = await create(options)
    h.row('a', { blank: false })
    return id
  }

  await c.moveBlank('a', 'target')

  assert.deepEqual(ids(c), ['a'])
  assert.equal(draft.state.getSnapshot().draft, 'Unsent text')
  assert.equal(drafts.inputFor({ id: 'new-1' }).state.getSnapshot().draft, '')
  c.dispose()
})

test('group colors follow the strip from left to right and count only groups with open tabs', async () => {
  const h = projectWindow(true)
  const extra = { ...workspace('extra', ['spare']), path: '/projects/extra' }
  h.wsList.set({ ...h.wsList.getSnapshot(), items: [extra, ...h.wsList.getSnapshot().items] })
  h.row('spare', { title: 'Spare' })
  const c = mount(h)
  c.open('chart')
  assert.deepEqual([...c.getSnapshot().workspaceColorSlots], [['board', 0]])
  c.open('api')
  assert.deepEqual([...c.getSnapshot().workspaceColorSlots], [['site', 0], ['board', 1]])
  const before = c.getSnapshot().workspaceColorSlots
  c.open('loose')
  c.toggleGroup('site')
  assert.equal(c.getSnapshot().workspaceColorSlots, before)
  c.close('api')
  assert.deepEqual([...c.getSnapshot().workspaceColorSlots], [['board', 0]])
  c.dispose()
})

for (const modern of [false, true]) {
  const version = modern ? '0.2' : '0.1'
  test(version + ' observes navigation, closes a neighbor, and reopens the last tab from the sidebar', async () => {
    const h = host(modern)
    const c = mount(h)
    for (const id of ['a','b','c','b']) { h.open(id); await flush() }
    assert.deepEqual(ids(c), ['a','b','c'])
    c.close('a')
    assert.equal(c.getSnapshot().activeId, 'b')
    c.close('b')
    assert.equal(c.getSnapshot().activeId, 'c')
    c.close('c')
    assert.deepEqual(ids(c), [])
    assert.equal(c.getSnapshot().activeId, null)
    assert.equal(h.panel.getSnapshot().activePanelId, EMPTY_PANEL_ID)
    h.row('c', { title:'Renamed while closed' })
    await flush()
    assert.deepEqual(ids(c), [])
    h.open('c')
    await flush()
    assert.deepEqual(c.getSnapshot().tabs, [{ id: 'c', title: 'Renamed while closed', running: false, workspaceId: 'project' }])
    assert.deepEqual(Object.keys(h.list.getSnapshot().byId), ['a','b','c'])
    c.dispose()
    assert.equal(h.list.listenerCount(), 0)
    assert.equal(h.wsList.listenerCount(), 0)
    assert.equal(h.panel.listenerCount(), 0)
    for (const value of h.retainCounts.values()) assert.equal(value, 0)
  })

  test(version + ' keeps the global page selected while closing its underlying conversation tabs', () => {
    const h = host(modern)
    const c = mount(h)
    for (const id of ['a', 'b', 'c']) c.open(id)
    h.ctx.layout.selectPanel('plugins')
    c.close('c')
    assert.equal(h.panel.getSnapshot().activePanelId, 'plugins')
    assert.equal(c.getSnapshot().activeId, 'b')
    assert.deepEqual(ids(c), ['a', 'b'])
    c.closeToRight('a', false)
    assert.equal(h.panel.getSnapshot().activePanelId, 'plugins')
    assert.equal(c.getSnapshot().activeId, 'a')
    c.close('a')
    assert.equal(h.panel.getSnapshot().activePanelId, 'plugins')
    assert.deepEqual(ids(c), [])
    c.dispose()
  })

  test(version + ' restores tab order after startup, follows renames and archives, and preserves an empty strip', async () => {
    const h = host(modern)
    let c = mount(h)
    c.open('c'); c.open('a')
    const loaded = h.list.getSnapshot()
    c.dispose()
    h.list.set({ ...loaded, current: undefined, phase: 'pending', byId: {} })
    c = mount(h)
    assert.deepEqual(ids(c), ['c','a'])
    h.list.set(loaded); h.row('a', { title:'Renamed' })
    await flush()
    assert.equal(c.getSnapshot().tabs[1].title,'Renamed')
    h.wsList.set({ ...h.wsList.getSnapshot(), archivedSessionIds:['c'] })
    await flush()
    assert.deepEqual(ids(c), ['a'])
    c.close('a')
    c.dispose()
    c = mount(h)
    assert.deepEqual(ids(c), [])
    h.open('a')
    await flush()
    assert.deepEqual(ids(c), ['a'])
    c.dispose()
  })

  test(version + ' makes a fresh blank for every click even when the current session is blank', async () => {
    const h = host(modern)
    const c = mount(h)
    c.open('a')
    c.open('b')
    h.row('b', { blank: true })
    await Promise.all([c.create(), c.create()])
    assert.deepEqual(ids(c), ['a', 'b', 'new-1', 'new-2'])
    assert.deepEqual(h.createCalls, [{ workspaceId: 'project' }, { workspaceId: 'project' }])
    assert.equal(h.panel.getSnapshot().activePanelId, null)
    assert.equal(c.getSnapshot().activeId, 'new-2')
    c.dispose()
  })
}

test('restores valid tab IDs in order from partially invalid window state', () => {
  const h = host(true)
  const key = 'dsh-tab-plugin.window.v1'
  h.data.set(key, JSON.stringify({ ids: ['b', '', null, 'b', 'a'], recent: ['a', 'missing', 'a'] }))
  const c = mount(h)
  assert.deepEqual(ids(c), ['b', 'a'])
  const saved = JSON.parse(h.data.get(key))
  assert.deepEqual(saved.ids, ['b', 'a'])
  assert.equal(saved.empty, false)
  assert.deepEqual(saved.recent, ['a'])
  c.dispose()
})

test('keeps saved collapse preferences while workspaces load and drops removed workspaces when ready', async () => {
  const h = projectWindow(true)
  const key = 'dsh-tab-plugin.window.v1'
  h.data.set(key, JSON.stringify({
    ids: ['api', 'loose'], collapsedWorkspaceIds: ['site', '', 'site', 34, 'removed'],
  }))
  const ready = h.wsList.getSnapshot()
  h.wsList.set({ ...ready, phase: 'pending', items: [] })
  const c = mount(h)
  assert.deepEqual(c.getSnapshot().collapsedWorkspaceIds, ['site', 'removed'])
  h.wsList.set(ready)
  await flush()
  assert.deepEqual(c.getSnapshot().collapsedWorkspaceIds, ['site'])
  assert.deepEqual(JSON.parse(h.data.get(key)).collapsedWorkspaceIds, ['site'])
  c.dispose()
})

test('moving a tab preserves the selected session and restores the new order after refresh', () => {
  const h = host(true)
  let c = mount(h)
  for (const id of ['a', 'b', 'c']) c.open(id)
  c.move('a', 2)
  c.move('c', 0)
  c.move('missing', 1)
  assert.deepEqual(ids(c), ['c', 'b', 'a'])
  assert.equal(c.getSnapshot().activeId, 'c')
  c.dispose()
  c = mount(h)
  assert.deepEqual(ids(c), ['c', 'b', 'a'])
  c.close('c')
  assert.equal(c.getSnapshot().activeId, 'b')
  c.dispose()
})

test('closing the active tab skips a neighbor that the sidebar just archived', () => {
  const h = host(false)
  const c = mount(h)
  for (const id of ['a', 'b', 'c', 'a']) c.open(id)
  h.wsList.set({ ...h.wsList.getSnapshot(), archivedSessionIds: ['b'] })
  c.close('a')
  assert.deepEqual(ids(c), ['c'])
  assert.equal(c.getSnapshot().activeId, 'c')
  c.dispose()
})

test('a background run that finishes stays unread until its tab is opened, and survives a refresh', async () => {
  const h = host(true)
  const c = mount(h)
  for (const id of ['a', 'b', 'c']) c.open(id)
  const unread = () => c.getSnapshot().tabs.filter(tab => tab.unread).map(tab => [tab.id, tab.unread])
  h.row('a', { running: true })
  h.row('c', { running: true })
  await flush()
  assert.deepEqual(unread(), [])
  h.row('a', { running: false })
  h.row('c', { running: false })
  await flush()
  assert.deepEqual(unread(), [['a', 'done']])

  c.dispose()
  const again = mount(h)
  assert.deepEqual(again.getSnapshot().tabs.filter(tab => tab.unread).map(tab => tab.id), ['a'])
  again.open('a')
  assert.deepEqual(again.getSnapshot().tabs.filter(tab => tab.unread), [])
  again.open('c')
  h.row('a', { running: true })
  await flush()
  h.row('a', { running: false })
  await flush()
  assert.equal(again.getSnapshot().tabs.find(tab => tab.id === 'a').unread, 'done')
  h.row('a', { running: true })
  await flush()
  assert.equal(again.getSnapshot().tabs.find(tab => tab.id === 'a').unread, undefined)
  again.dispose()
})

test('0.1 reads the catalog completion when a background run starts and finishes before the next sync', async () => {
  const h = host(false)
  const c = mount(h)
  c.open('a')
  c.open('b')
  h.row('a', { running: true })
  h.row('a', { running: false, completed: true })
  await flush()
  assert.equal(c.getSnapshot().tabs[0].unread, 'done')
  c.dispose()

  // Reload resets the host's in-memory completion record.
  h.row('a', { completed: undefined })
  const again = mount(h)
  assert.equal(again.getSnapshot().tabs[0].unread, 'done')
  again.open('a')
  again.open('b')
  assert.equal(again.getSnapshot().tabs[0].unread, undefined)
  again.dispose()
})

test('the host read state replaces the window record while it is followed', async () => {
  const h = host(true)
  const c = mount(h)
  for (const id of ['a', 'b', 'c']) c.open(id)
  h.row('a', { running: true })
  await flush()
  h.row('a', { running: false })
  await flush()
  const status = store(new Map([
    ['b', { completionUnread: true, completionFailed: true }],
  ]))
  const stop = c.followStatus(status)
  const unread = () => c.getSnapshot().tabs.filter(tab => tab.unread).map(tab => [tab.id, tab.unread])
  assert.deepEqual(unread(), [['b', 'failed']])
  // The user can mark the currently selected session unread from its menu.
  status.set(new Map([...status.getSnapshot(), ['c', { completionUnread: true }]]))
  await flush()
  assert.deepEqual(unread(), [['b', 'failed'], ['c', 'done']])
  status.set(new Map([['a', { completionUnread: true }]]))
  await flush()
  assert.deepEqual(unread(), [['a', 'done']])
  h.row('a', { running: true })
  await flush()
  assert.deepEqual(unread(), [])
  stop()
  await flush()
  assert.equal(status.listenerCount(), 0)
  assert.deepEqual(unread(), [])
  c.dispose()
})

test('reports running changes on an existing background tab and keeps its position', async () => {
  const h = host(true)
  const c = mount(h)
  c.open('a')
  c.open('b')
  await flush()
  assert.equal(c.getSnapshot().tabs[0].running, false)
  const updates = []
  const stop = c.subscribe(() => updates.push(c.getSnapshot()))

  h.row('a', { running: true })
  await flush()
  h.row('a', { running: true, updatedAt: 10 })
  await flush()
  h.row('a', { running: false })
  await flush()

  assert.deepEqual(updates.map(s => s.tabs[0].running), [true, false])
  for (const snapshot of updates) {
    assert.equal(snapshot.activeId, 'b')
    assert.deepEqual(snapshot.tabs.map(tab => tab.id), ['a', 'b'])
  }
  stop()
  c.dispose()
})

test('navigation during creation keeps the newly created session as a background tab', async () => {
  const h = host(true)
  h.open('a')
  const c = createTabController(h.ctx)
  const action = c.create()
  h.open('b')
  await action
  assert.equal(c.getSnapshot().activeId,'b')
  assert.ok(ids(c).includes('new-1'))
  c.dispose()
})

test('a failed create leaves the current session available and can be retried', async () => {
  const h = host(true)
  h.open('a')
  const c = mount(h)
  const create = h.ctx.sessions.create
  h.ctx.sessions.create = async () => { throw new Error('offline') }
  await assert.rejects(c.create(), /offline/)
  assert.equal(c.getSnapshot().activeId, 'a')
  assert.deepEqual(ids(c), ['a'])
  h.ctx.sessions.create = create
  await c.create()
  assert.equal(c.getSnapshot().activeId, 'new-1')
  c.dispose()
})

test('disposing during creation leaves the host selection and saved tab list intact', async () => {
  const h = host(true)
  h.open('a')
  const c = mount(h)
  const action = c.create()
  c.dispose()
  await action
  const current = h.list.getSnapshot().byId.a
  assert.equal(current.retainedBy.mainView, 1)
  const saved = JSON.parse(h.data.get('dsh-tab-plugin.window.v1'))
  assert.deepEqual(saved.ids, ['a'])
})

test('legacy host automatic selection behind the restored empty panel does not reopen a closed tab', async () => {
  const h = host(false)
  h.open('a')
  let c = mount(h)
  c.close('a'); c.dispose()
  c = mount(h)
  h.list.set({ ...h.list.getSnapshot(), current:'a' })
  await flush()
  assert.equal(c.getSnapshot().activeId, null)
  assert.deepEqual(ids(c), [])
  h.open('a')
  await flush()
  assert.equal(c.getSnapshot().activeId,'a')
  c.dispose()
})

function projectWindow(modern) {
  const site = { ...workspace('site', ['api', 'home']), title: '网站重构', path: '/projects/website' }
  const board = { ...workspace('board', ['chart', 'metrics']), title: '数据看板', path: '/projects/dashboard' }
  const h = host(modern, ['api', 'home', 'chart', 'metrics', 'loose'], [site, board])
  h.row('api', { title: '接口联调' })
  h.row('chart', { title: '图表配色' })
  h.row('home', { title: '首页布局' })
  h.row('loose', { cwd: '/separate-checkout' })
  return h
}

for (const modern of [false, true]) {
  const version = modern ? '0.2' : '0.1'

  test(version + ' groups interleaved sessions and creates in the host’s current workspace before recent activity', async () => {
    const h = projectWindow(modern)
    const c = mount(h)
    for (const id of ['api', 'chart', 'home', 'api']) c.open(id)
    const initial = c.getSnapshot()
    assert.deepEqual(initial.tabs.map(t => [t.title, t.workspaceId]), [
      ['接口联调', 'site'], ['首页布局', 'site'], ['图表配色', 'board'],
    ])

    h.row('home', { updatedAt: 100 })
    c.open('chart')
    await c.create()
    assert.deepEqual(ids(c), ['api', 'home', 'chart', 'new-1'])
    assert.equal(c.getSnapshot().activeId, 'new-1')
    c.open('home')
    await c.create()
    assert.deepEqual(h.createCalls, [{ workspaceId: 'board' }, { workspaceId: 'site' }])
    assert.deepEqual(ids(c), ['api', 'home', 'new-2', 'chart', 'new-1'])
    assert.equal(c.getSnapshot().tabs.find(tab => tab.id === 'new-2').workspaceId, 'site')
    c.dispose()
  })

  test(version + ' starting from an ungrouped session does not inherit its working directory', async () => {
    const h = projectWindow(modern)
    const c = mount(h)
    c.open('api')
    c.open('chart')
    h.open('home')
    await flush()
    h.open('metrics')
    await flush()
    assert.deepEqual(ids(c), ['api', 'home', 'chart', 'metrics'])
    assert.equal(c.getSnapshot().activeId, 'metrics')
    h.open('loose')
    await flush()
    assert.deepEqual(ids(c), ['api', 'home', 'chart', 'metrics', 'loose'])
    h.row('home', { updatedAt: 18 })
    await c.create()
    assert.deepEqual(h.createCalls, [{ workspaceId: 'site' }])
    assert.deepEqual(ids(c), ['api', 'home', 'new-1', 'chart', 'metrics', 'loose'])
    c.dispose()
  })

  test(version + ' restores all tabs from a formerly filtered window and keeps a valid host selection', () => {
    const h = projectWindow(modern)
    const key = 'dsh-tab-plugin.window.v1'
    h.data.set(key, JSON.stringify({ ids: ['api', 'chart', 'loose'], scope: 'site', recent: ['api'] }))
    h.open('chart')
    const c = mount(h)
    assert.equal(c.getSnapshot().activeId, 'chart')
    assert.deepEqual(ids(c), ['api', 'chart', 'loose'])
    assert.equal(Object.hasOwn(JSON.parse(h.data.get(key)), 'scope'), false)
    c.dispose()
  })

  test(version + ' starts fresh and ungrouped without a workspace, then follows late host membership', async () => {
    const h = host(modern, [], [])
    const c = mount(h)
    await c.create()
    assert.deepEqual(h.createCalls, [{}])
    assert.equal(c.getSnapshot().activeId, 'new-1')
    assert.equal(c.getSnapshot().tabs[0].workspaceId, '')
    const state = h.wsList.getSnapshot()
    h.wsList.set({ ...state, items: [workspace('board')] })
    await flush()
    c.toggleGroup('board')
    h.wsList.set({ ...state, items: [workspace('board', ['new-1'])] })
    await flush()
    assert.equal(c.getSnapshot().tabs[0].workspaceId, 'board')
    assert.deepEqual(c.getSnapshot().collapsedWorkspaceIds, [])
    c.dispose()
  })

  test(version + ' creates from the restored empty panel using the live host selection or its recent fallback', async () => {
    const h = projectWindow(modern)
    h.row('home', { updatedAt: 100 })
    let c = mount(h)
    c.open('chart')
    c.close('chart')
    c.dispose()
    c = mount(h)
    assert.equal(h.panel.getSnapshot().activePanelId, EMPTY_PANEL_ID)
    await c.create()
    // DSH 0.2 retains its main reference behind the empty panel. DSH 0.1 clears it.
    const target = modern ? 'board' : 'site'
    assert.deepEqual(h.createCalls, [{ workspaceId: target }])
    assert.deepEqual(ids(c), ['new-1'])
    assert.equal(c.getSnapshot().activeId, 'new-1')
    assert.equal(c.getSnapshot().tabs[0].workspaceId, target)
    c.dispose()
  })

  test(version + ' keeps the empty panel when every tab in an old filtered window has been removed', () => {
    const h = projectWindow(modern)
    const key = 'dsh-tab-plugin.window.v1'
    h.data.set(key, JSON.stringify({ ids: ['api', 'gone'], empty: true, scope: 'board' }))
    h.wsList.set({ ...h.wsList.getSnapshot(), archivedSessionIds: ['api'] })
    h.open('chart')
    const c = mount(h)
    assert.deepEqual(ids(c), [])
    assert.equal(c.getSnapshot().activeId, null)
    assert.equal(h.panel.getSnapshot().activePanelId, EMPTY_PANEL_ID)
    const saved = JSON.parse(h.data.get(key))
    assert.deepEqual(saved.ids, [])
    assert.equal(saved.empty, true)
    assert.equal(Object.hasOwn(saved, 'scope'), false)
    c.dispose()
  })

  test(version + ' preserves an intentionally empty panel with an unselected background tab', () => {
    const h = projectWindow(modern)
    h.data.set('dsh-tab-plugin.window.v1', JSON.stringify({ ids: ['home'], empty: true }))
    h.open('chart')
    const c = mount(h)
    assert.deepEqual(ids(c), ['home'])
    assert.equal(c.getSnapshot().activeId, null)
    assert.equal(h.panel.getSnapshot().activePanelId, EMPTY_PANEL_ID)
    c.dispose()
  })

  test(version + ' keeps a collapsed active group through refresh and reveals a sidebar selection', async () => {
    const h = projectWindow(modern)
    let c = mount(h)
    for (const id of ['loose', 'api', 'home']) c.open(id)
    const allTabs = ['api', 'home', 'loose']
    c.toggleGroup('missing')
    c.toggleGroup('site')
    c.toggleGroup('')
    assert.deepEqual(c.getSnapshot().collapsedWorkspaceIds, ['site'])
    assert.deepEqual(ids(c), allTabs)
    assert.equal(c.getSnapshot().activeId, 'home')
    h.row('home', { running: true })
    await flush()
    assert.deepEqual(c.getSnapshot().collapsedWorkspaceIds, ['site'])
    c.dispose()

    c = mount(h)
    assert.equal(c.getSnapshot().activeId, 'home')
    assert.deepEqual(c.getSnapshot().collapsedWorkspaceIds, ['site'])
    h.open('api')
    await flush()
    assert.deepEqual(ids(c), allTabs)
    assert.deepEqual(c.getSnapshot().collapsedWorkspaceIds, [])
    c.toggleGroup('site')
    assert.deepEqual(c.getSnapshot().collapsedWorkspaceIds, ['site'])
    h.open('home')
    await flush()
    assert.deepEqual(c.getSnapshot().collapsedWorkspaceIds, [])
    assert.equal(c.getSnapshot().activeId, 'home')
    h.open('loose')
    await flush()
    assert.deepEqual(c.getSnapshot().collapsedWorkspaceIds, [])
    assert.deepEqual(ids(c), allTabs)
    c.dispose()
  })

  test(version + ' reorders only the target workspace and closes to the same group first', async () => {
    const h = projectWindow(modern)
    const c = mount(h)
    for (const id of ['loose', 'chart', 'api', 'metrics', 'home']) c.open(id)
    c.toggleGroup('site')
    c.move('chart', 3)
    assert.deepEqual(ids(c), ['api', 'home', 'metrics', 'chart', 'loose'])
    c.move('chart', 1)
    c.move('chart', 4)
    c.move('chart', NaN)
    assert.deepEqual(ids(c), ['api', 'home', 'metrics', 'chart', 'loose'])
    assert.deepEqual(c.getSnapshot().collapsedWorkspaceIds, ['site'])
    c.open('chart')
    c.toggleGroup('board')
    c.close('chart')
    assert.equal(c.getSnapshot().activeId, 'metrics')
    assert.deepEqual(c.getSnapshot().collapsedWorkspaceIds, ['site', 'board'])

    const ws = h.wsList.getSnapshot()
    h.wsList.set({ ...ws, items: [...ws.items].reverse() })
    await flush()
    assert.deepEqual(ids(c), ['metrics', 'api', 'home', 'loose'])
    c.close('loose')
    c.close('metrics')
    assert.equal(c.getSnapshot().activeId, 'api')
    assert.deepEqual(c.getSnapshot().collapsedWorkspaceIds, ['site', 'board'])
    h.open('home')
    await flush()
    assert.equal(c.getSnapshot().activeId, 'home')
    assert.deepEqual(c.getSnapshot().collapsedWorkspaceIds, ['board'])
    c.dispose()
  })

  test(version + ' closes tabs to the right of a tab, across the strip or within its group', () => {
    const h = projectWindow(modern)
    const c = mount(h)
    for (const id of ['api', 'home', 'chart', 'metrics', 'loose']) c.open(id)
    assert.deepEqual(ids(c), ['api', 'home', 'chart', 'metrics', 'loose'])
    c.open('metrics')
    c.closeToRight('api', true)
    assert.deepEqual(ids(c), ['api', 'chart', 'metrics', 'loose'])
    assert.equal(c.getSnapshot().activeId, 'metrics')
    c.closeToRight('loose', false)
    c.closeToRight('loose', true)
    c.closeToRight('unknown', false)
    assert.deepEqual(ids(c), ['api', 'chart', 'metrics', 'loose'])

    c.toggleGroup('board')
    c.closeToRight('api', false)
    assert.deepEqual(ids(c), ['api'])
    assert.equal(c.getSnapshot().activeId, 'api')
    assert.deepEqual(JSON.parse(h.data.get('dsh-tab-plugin.window.v1')).ids, ['api'])
    c.dispose()
  })

  test(version + ' closing the last tab in a group skips collapsed groups in either direction', () => {
    const h = host(modern, ['a', 'b', 'c'], [workspace('A', ['a']), workspace('B', ['b']), workspace('C', ['c'])])
    const c = mount(h)
    for (const id of ['b', 'c', 'a']) c.open(id)
    c.toggleGroup('B')
    c.close('a')
    assert.equal(c.getSnapshot().activeId, 'c')
    assert.deepEqual(c.getSnapshot().collapsedWorkspaceIds, ['B'])
    c.open('a')
    c.open('c')
    c.close('c')
    assert.equal(c.getSnapshot().activeId, 'a')
    assert.deepEqual(c.getSnapshot().collapsedWorkspaceIds, ['B'])
    c.dispose()
  })

}

for (const modern of [false, true]) {
  const version = modern ? '0.2' : '0.1'

  test(version + ' uses workspace creation time without cataloged members and keeps host order for ties', async () => {
    const h = host(modern, ['a', 'loose'], [workspace('first', ['not-in-list']), workspace('second'), workspace('third', ['a'])])
    const c = mount(h)
    c.open('loose')
    await c.create()
    assert.deepEqual(h.createCalls, [{ workspaceId: 'first' }])
    h.row('a', { updatedAt: Date.parse('2026-02-01') })
    c.open('loose')
    await c.create()
    assert.deepEqual(h.createCalls[1], { workspaceId: 'third' })
    c.dispose()
  })

  for (const feed of ['sessions', 'workspaces']) {
    test(version + ' ignores the recent fallback while ' + feed + ' are pending but honors known current membership', async () => {
      const h = projectWindow(modern)
      const c = mount(h)
      c.open('loose')
      h.row('chart', { updatedAt: 9000 })
      const store = feed === 'sessions' ? h.list : h.wsList
      store.set({ ...store.getSnapshot(), phase: 'pending' })
      await c.create()
      assert.deepEqual(h.createCalls, [{}])
      assert.equal(c.getSnapshot().tabs.find(t => t.id === 'new-1').workspaceId, '')
      c.open('api')
      await c.create()
      assert.deepEqual(h.createCalls[1], { workspaceId: 'site' })
      c.dispose()
    })
  }

  test(version + ' keeps both IDs in click order when the second click finishes first', async () => {
    const h = projectWindow(modern)
    const c = mount(h)
    const gates = []
    const create = h.ctx.sessions.create
    h.ctx.sessions.create = async options => {
      const gate = Promise.withResolvers()
      gates.push(gate)
      await gate.promise
      return create(options)
    }
    c.open('chart')
    c.toggleGroup('board')
    const first = c.create()
    const second = c.create()
    assert.equal(gates.length, 2)
    assert.equal(c.getSnapshot().activeId, 'chart')
    assert.deepEqual(c.getSnapshot().collapsedWorkspaceIds, ['board'])
    gates[1].resolve()
    await second
    assert.equal(c.getSnapshot().activeId, 'new-1')
    assert.deepEqual(c.getSnapshot().collapsedWorkspaceIds, [])
    gates[0].resolve()
    await first
    assert.deepEqual(ids(c), ['chart', 'new-2', 'new-1'])
    assert.equal(c.getSnapshot().activeId, 'new-1')
    assert.deepEqual(h.createCalls, [{ workspaceId: 'board' }, { workspaceId: 'board' }])
    c.dispose()
    const reloaded = mount(h)
    assert.deepEqual(ids(reloaded), ['chart', 'new-2', 'new-1'])
    assert.equal(reloaded.getSnapshot().activeId, 'new-1')
    reloaded.dispose()
  })

  test(version + ' keeps an interrupted creation in the background and respects a collapsed target', async () => {
    const h = projectWindow(modern)
    const c = mount(h)
    c.open('chart')
    c.toggleGroup('board')
    const pending = c.create()
    h.open('home')
    await pending
    assert.equal(c.getSnapshot().activeId, 'home')
    assert.deepEqual(c.getSnapshot().collapsedWorkspaceIds, ['board'])
    assert.deepEqual(ids(c), ['home', 'chart', 'new-1'])
    c.dispose()
  })

  test(version + ' groups a created session by actual registry membership when its requested workspace disappeared', async () => {
    const h = projectWindow(modern)
    const c = mount(h)
    c.open('chart')
    const pending = c.create()
    const state = h.wsList.getSnapshot()
    h.wsList.set({ ...state, items: [workspace('site', ['api', 'home', 'new-1'])] })
    await pending
    assert.deepEqual(h.createCalls, [{ workspaceId: 'board' }])
    assert.equal(c.getSnapshot().activeId, 'new-1')
    assert.equal(c.getSnapshot().tabs.find(t => t.id === 'new-1').workspaceId, 'site')
    c.dispose()
  })
}

test('reordering a group survives refresh and closing the active tab chooses its neighbor', () => {
  const h = projectWindow(true)
  let c = mount(h)
  for (const id of ['api', 'chart', 'home', 'metrics', 'api']) c.open(id)
  c.move('home', 0)
  assert.deepEqual(ids(c), ['home', 'api', 'chart', 'metrics'])
  assert.equal(c.getSnapshot().activeId, 'api')
  c.dispose()
  c = mount(h)
  assert.deepEqual(ids(c), ['home', 'api', 'chart', 'metrics'])
  c.close('api')
  assert.equal(c.getSnapshot().activeId, 'home')
  assert.deepEqual(ids(c), ['home', 'chart', 'metrics'])
  c.dispose()
})

test('a fork opens beside its background source while workspace membership catches up, including after refresh', async () => {
  const h = projectWindow(true)
  let c = mount(h)
  for (const id of ['api', 'home', 'chart']) c.open(id)
  h.row('fork', { id: 'fork', retainedBy: {} })

  c.open('fork', 'api')
  const expected = ['api', 'fork', 'home', 'chart']
  assert.deepEqual(ids(c), expected)
  assert.equal(c.getSnapshot().activeId, 'fork')
  assert.equal(c.getSnapshot().tabs[1].workspaceId, 'site')
  c.dispose()
  c = mount(h)
  assert.deepEqual(ids(c), expected)
  assert.equal(c.getSnapshot().tabs[1].workspaceId, 'site')

  const state = h.wsList.getSnapshot()
  h.wsList.set({ ...state, items: state.items.map(w => w.workspaceId === 'site'
    ? { ...w, sessionIds: [...w.sessionIds, 'fork'] } : w) })
  await flush()
  assert.deepEqual(ids(c), expected)
  assert.equal(c.getSnapshot().activeId, 'fork')
  c.dispose()
})

test('a fork whose source tab closed before it finished still opens without restoring the source', () => {
  const h = host(true, ['a', 'b', 'fork'])
  const c = mount(h)
  c.open('a')
  c.open('b')
  c.close('a')
  c.open('fork', 'a')
  assert.deepEqual(ids(c), ['b', 'fork'])
  assert.equal(c.getSnapshot().activeId, 'fork')
  c.dispose()
})

test('workspace names follow the host title and fall back to the path name', async () => {
  const h = projectWindow(true)
  const c = mount(h)
  c.open('api')
  c.open('chart')
  c.open('api')
  const before = h.wsList.getSnapshot()
  h.wsList.set({ ...before, items: before.items.map(w => ({ ...w, title: w.workspaceId === 'site' ? '网站二期' : '' })) })
  await flush()
  const view = c.getSnapshot()
  assert.deepEqual(view.workspaces.find(w => w.id === 'site'), { id: 'site', name: '网站二期', path: '/projects/website' })
  assert.equal(view.workspaces.find(w => w.id === 'board').name, 'dashboard')
  assert.equal(view.tabs[0].title, '接口联调')
  c.dispose()
})

test('a cwd or ordinary fork cannot claim workspace membership; a subagent inherits its parent’s workspace', async () => {
  const h = host(true, ['parent', 'loose', 'fork', 'child'], [workspace('known', ['parent'])])
  h.row('loose', { cwd: '/known' })
  h.row('fork', { parentId: 'parent', cwd: '/known' })
  h.row('child', { parentId: 'parent', origin: 'subagent' })
  const c = mount(h)
  for (const id of ['parent', 'loose', 'fork', 'child']) c.open(id)
  assert.deepEqual(c.getSnapshot().tabs.map(t => [t.id, t.workspaceId]), [
    ['parent', 'known'], ['child', 'known'], ['loose', ''], ['fork', ''],
  ])
  c.open('loose')
  assert.equal(c.getSnapshot().tabs.at(-1).workspaceId, '')
  c.dispose()
})

for (const firstFeed of ['sessions', 'workspaces']) {
  test('a filtered empty panel restores remaining tabs after ' + firstFeed + ' load first', async () => {
    const h = projectWindow(false)
    const key = 'dsh-tab-plugin.window.v1'
    h.data.set(key, JSON.stringify({
      ids: ['api', 'archived', 'home', 'loose'], empty: true, scope: '', recent: ['archived', 'home'],
      collapsedWorkspaceIds: ['site'],
    }))
    h.open('chart') // Behind the old empty panel, the host can still retain a closed conversation.
    const sessions = h.list.getSnapshot()
    const workspaces = h.wsList.getSnapshot()
    h.list.set({ phase: 'pending', current: undefined, byId: {} })
    h.wsList.set({ phase: 'pending', items: [], archivedSessionIds: [] })
    let c = mount(h)
    if (firstFeed === 'sessions') h.list.set(sessions)
    else h.wsList.set(workspaces)
    await flush()
    // A second refresh before both feeds resolve must still be able to complete the migration.
    c.dispose()
    c = mount(h)
    if (firstFeed === 'sessions') h.wsList.set(workspaces)
    else h.list.set(sessions)
    await flush()
    assert.deepEqual(ids(c), ['api', 'home', 'loose'])
    assert.equal(c.getSnapshot().activeId, 'home')
    assert.deepEqual(c.getSnapshot().collapsedWorkspaceIds, ['site'])
    assert.equal(Object.hasOwn(JSON.parse(h.data.get(key)), 'scope'), false)
    assert.equal(JSON.parse(h.data.get(key)).empty, false)
    c.dispose()
  })
}

test('a newly created tab stays in its workspace group until the host workspace registry catches up', async () => {
  const h = projectWindow(true)
  let c = mount(h)
  c.open('api')
  c.open('chart')
  h.ctx.sessions.create = async options => {
    assert.deepEqual(options, { workspaceId: 'board' })
    h.row('new-tab', { id: 'new-tab', blank: true, retainedBy: {}, updatedAt: 1 })
    return 'new-tab'
  }
  await c.create()
  c.dispose()
  c = mount(h)
  assert.equal(c.getSnapshot().activeId, 'new-tab')
  assert.deepEqual(ids(c), ['api', 'chart', 'new-tab'])
  const state = h.wsList.getSnapshot()
  h.wsList.set({ ...state, items: state.items.map(w => w.workspaceId === 'board'
    ? { ...w, sessionIds: [...w.sessionIds, 'new-tab'] }
    : w) })
  await flush()
  assert.equal(c.getSnapshot().tabs.at(-1).workspaceId, 'board')
  assert.deepEqual(ids(c), ['api', 'chart', 'new-tab'])
  c.dispose()
})


