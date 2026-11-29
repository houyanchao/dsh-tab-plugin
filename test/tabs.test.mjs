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

  test(version + ' always creates a separate conversation in the owning workspace and serializes double-clicks', async () => {
    const h = host(modern, ['a','b'], [workspace('old',['a']), workspace('owner',['b'])])
    h.row('b',{ blank:true })
    h.open('b')
    const c = mount(h)
    const first = c.create()
    assert.equal(first, c.create())
    assert.equal(c.getSnapshot().creating,true)
    await first
    await c.create()
    assert.deepEqual(h.createCalls,[{workspaceId:'owner'},{workspaceId:'owner'}])
    assert.deepEqual(ids(c),['b','new-1','new-2'])
    assert.equal(c.getSnapshot().activeId,'new-2')
    assert.equal(c.getSnapshot().creating,false)
    c.dispose()
  })
}

test('restores valid tab IDs in order from partially invalid window state', () => {
  const h = host(true)
  const key = 'dsh-tab-plugin.window.v1'
  h.data.set(key, JSON.stringify({ ids: ['b', '', null, 'b', 'a'], recent: ['a', 'missing', 'a'] }))
  const c = mount(h)
  assert.deepEqual(ids(c), ['b', 'a'])
  assert.deepEqual(JSON.parse(h.data.get(key)), { ids: ['b', 'a'], empty: false, recent: ['a'] })
  c.dispose()
})

test('the first plus on a fresh profile uses the host default directory without opening a picker', async () => {
  const h = host(true, [], [])
  const c = createTabController(h.ctx)
  await c.create()
  assert.deepEqual(h.createCalls, [{}])
  assert.deepEqual(ids(c), ['new-1'])
  assert.equal(c.getSnapshot().activeId, 'new-1')
  assert.equal(c.getSnapshot().tabs[0].title, '')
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

test('a failed create unlocks the plus button and keeps the current session available for a retry', async () => {
  const h = host(false)
  h.open('a')
  const c = mount(h)
  const create = h.ctx.sessions.create
  h.ctx.sessions.create = async () => { throw new Error('offline') }
  await assert.rejects(c.create(), /offline/)
  assert.equal(c.getSnapshot().creating, false)
  assert.equal(c.getSnapshot().activeId, 'a')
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

test('an ungrouped chat keeps its cwd without adding an unrelated workspace', async () => {
  const h = host(true, ['a'],[workspace('other')])
  h.row('a', {cwd:'/ungrouped'})
  h.open('a')
  const c = mount(h)
  await c.create()
  assert.deepEqual(h.createCalls,[{cwd:'/ungrouped'}])
  c.dispose()
})

test('creating after closing the last ungrouped chat keeps its directory on a host that clears selection', async () => {
  const h = host(false, ['a', 'b'], [workspace('other', ['b'])])
  h.row('a', { cwd: '/ungrouped' })
  const c = mount(h)
  c.open('b')
  c.open('a')
  c.close('b')
  c.close('a')
  await c.create()
  assert.deepEqual(h.createCalls, [{ cwd: '/ungrouped' }])
  c.dispose()
})

test('a new window can choose the destination of its first tab before opening a conversation', async () => {
  const h = host(true, [], [workspace('site'), workspace('board')])
  const c = mount(h)
  assert.equal(c.getSnapshot().scope, null)
  assert.deepEqual(c.getSnapshot().workspaces.map(item => item.id), ['site', 'board'])
  c.setScope('board')
  assert.deepEqual(ids(c), [])
  assert.deepEqual(h.createCalls, [])
  await c.create()
  assert.deepEqual(h.createCalls, [{ workspaceId: 'board' }])
  assert.equal(c.getSnapshot().activeId, 'new-1')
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

  test(version + ' filters an interleaved window and creates in the workspace shown beside plus', async () => {
    const h = projectWindow(modern)
    const c = mount(h)
    for (const id of ['api', 'chart', 'home', 'api']) c.open(id)
    const initial = c.getSnapshot()
    assert.equal(initial.scope, null)
    assert.equal(initial.hasUngrouped, false)
    assert.equal(initial.createWorkspaceName, '网站重构')
    assert.deepEqual(initial.tabs.map(t => [t.title, t.workspaceId]), [
      ['接口联调', 'site'], ['图表配色', 'board'], ['首页布局', 'site'],
    ])

    c.setScope('board')
    assert.deepEqual(ids(c), ['chart'])
    assert.equal(c.getSnapshot().activeId, 'chart')
    assert.equal(c.getSnapshot().createWorkspaceName, '数据看板')
    await c.create()
    assert.deepEqual(ids(c), ['chart', 'new-1'])
    assert.equal(c.getSnapshot().activeId, 'new-1')

    c.setScope(null)
    assert.deepEqual(ids(c), ['api', 'chart', 'home', 'new-1'])
    assert.equal(c.getSnapshot().activeId, 'new-1')
    c.open('home')
    assert.equal(c.getSnapshot().createWorkspaceName, '网站重构')
    await c.create()
    assert.equal(c.getSnapshot().scope, null)
    assert.deepEqual(h.createCalls, [{ workspaceId: 'board' }, { workspaceId: 'site' }])
    assert.deepEqual(ids(c), ['api', 'chart', 'home', 'new-1', 'new-2'])
    assert.equal(c.getSnapshot().tabs.at(-1).workspaceId, 'site')
    c.dispose()
  })

  test(version + ' sidebar visits follow the chosen scope but leave an all-workspaces strip unfiltered', async () => {
    const h = projectWindow(modern)
    const c = mount(h)
    c.open('api')
    c.open('chart')
    h.open('home')
    await flush()
    assert.equal(c.getSnapshot().scope, null)
    c.setScope('site')
    h.open('metrics')
    await flush()
    assert.equal(c.getSnapshot().scope, 'board')
    assert.deepEqual(ids(c), ['chart', 'metrics'])
    assert.equal(c.getSnapshot().activeId, 'metrics')
    h.open('loose')
    await flush()
    assert.equal(c.getSnapshot().scope, '')
    assert.equal(c.getSnapshot().hasUngrouped, true)
    assert.equal(c.getSnapshot().createWorkspaceName, null)
    assert.deepEqual(ids(c), ['loose'])
    await c.create()
    assert.deepEqual(h.createCalls, [{ cwd: '/separate-checkout' }])
    assert.deepEqual(ids(c), ['loose', 'new-1'])
    assert.equal(c.getSnapshot().tabs.at(-1).workspaceId, '')
    c.setScope(null)
    assert.deepEqual(ids(c), ['api', 'chart', 'home', 'metrics', 'loose', 'new-1'])
    c.dispose()
  })

  test(version + ' restores an empty scoped panel without exposing or closing another workspace’s tabs', async () => {
    const h = projectWindow(modern)
    let c = mount(h)
    c.open('api')
    c.open('chart')
    c.open('home')
    c.setScope('board')
    c.close('chart')
    assert.equal(c.getSnapshot().activeId, null)
    assert.equal(h.panel.getSnapshot().activePanelId, EMPTY_PANEL_ID)
    c.dispose()

    c = mount(h)
    assert.deepEqual(ids(c), [])
    assert.equal(c.getSnapshot().scope, 'board')
    assert.equal(c.getSnapshot().createWorkspaceName, '数据看板')
    assert.equal(c.getSnapshot().activeId, null)
    await c.create()
    assert.deepEqual(h.createCalls, [{ workspaceId: 'board' }])
    assert.deepEqual(ids(c), ['new-1'])
    c.close('new-1')
    c.setScope('site')
    assert.deepEqual(ids(c), ['api', 'home'])
    assert.ok(ids(c).includes(c.getSnapshot().activeId))
    c.setScope(null)
    assert.deepEqual(ids(c), ['api', 'home'])
    assert.ok(h.list.getSnapshot().byId.chart, 'closing a tab must preserve its host session')
    c.dispose()
  })
}

test('reordering visible tabs preserves hidden slots, and closing the active tab chooses a visible neighbor', () => {
  const h = projectWindow(true)
  let c = mount(h)
  for (const id of ['api', 'chart', 'home', 'metrics', 'api']) c.open(id)
  c.setScope('site')
  c.move('home', 0)
  assert.deepEqual(ids(c), ['home', 'api'])
  assert.equal(c.getSnapshot().activeId, 'api')
  c.dispose()
  c = mount(h)
  assert.equal(c.getSnapshot().scope, 'site')
  assert.deepEqual(ids(c), ['home', 'api'])
  c.setScope(null)
  assert.deepEqual(ids(c), ['home', 'chart', 'api', 'metrics'])
  c.setScope('site')
  c.close('api')
  assert.equal(c.getSnapshot().activeId, 'home')
  c.setScope(null)
  assert.deepEqual(ids(c), ['home', 'chart', 'metrics'])
  c.dispose()
})

test('changing scope during create keeps the original destination and does not interrupt the new view', async () => {
  const h = projectWindow(true)
  const c = mount(h)
  c.open('api')
  c.open('chart')
  c.setScope('board')
  const gate = Promise.withResolvers()
  const create = h.ctx.sessions.create
  h.ctx.sessions.create = async options => { await gate.promise; return create(options) }

  const pending = c.create()
  assert.equal(c.getSnapshot().creating, true)
  c.setScope('site')
  gate.resolve()
  await pending
  assert.deepEqual(h.createCalls, [{ workspaceId: 'board' }])
  assert.equal(c.getSnapshot().creating, false)
  assert.equal(c.getSnapshot().scope, 'site')
  assert.equal(c.getSnapshot().activeId, 'api')
  assert.deepEqual(ids(c), ['api'])
  c.setScope('board')
  assert.deepEqual(ids(c), ['chart', 'new-1'])
  c.dispose()
})

test('workspace names follow the host title, fall back to the path name, and update without changing the scope ID', async () => {
  const h = projectWindow(true)
  const c = mount(h)
  c.open('api')
  c.open('chart')
  c.setScope('site')
  const before = h.wsList.getSnapshot()
  h.wsList.set({ ...before, items: before.items.map(w => ({ ...w, title: w.workspaceId === 'site' ? '网站二期' : '' })) })
  await flush()
  const view = c.getSnapshot()
  assert.equal(view.scope, 'site')
  assert.equal(view.createWorkspaceName, '网站二期')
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
    ['parent', 'known'], ['loose', ''], ['fork', ''], ['child', 'known'],
  ])
  c.setScope('')
  c.open('loose')
  await c.create()
  assert.deepEqual(h.createCalls, [{ cwd: '/known' }])
  assert.equal(c.getSnapshot().tabs.at(-1).workspaceId, '')
  c.dispose()
})

for (const firstFeed of ['sessions', 'workspaces']) {
  test('a saved scope survives cold startup when ' + firstFeed + ' load first', async () => {
    const h = projectWindow(false)
    let c = mount(h)
    c.open('api')
    c.open('chart')
    c.setScope('board')
    c.dispose()
    h.open('api') // The host may select a different session before plugins restore.
    const sessionsReady = h.list.getSnapshot()
    const workspacesReady = h.wsList.getSnapshot()
    h.list.set({ phase: 'pending', current: undefined, byId: {} })
    h.wsList.set({ phase: 'pending', items: [], archivedSessionIds: [] })

    c = mount(h)
    if (firstFeed === 'sessions') h.list.set(sessionsReady)
    else h.wsList.set(workspacesReady)
    await flush()
    assert.equal(c.getSnapshot().scope, 'board')
    if (firstFeed === 'sessions') h.wsList.set(workspacesReady)
    else h.list.set(sessionsReady)
    await flush()
    assert.equal(c.getSnapshot().scope, 'board')
    assert.deepEqual(ids(c), ['chart'])
    assert.equal(c.getSnapshot().activeId, 'chart')
    c.dispose()
  })
}

test('a newly created scoped tab stays visible until the host workspace registry catches up', async () => {
  const h = projectWindow(true)
  let c = mount(h)
  c.open('api')
  c.open('chart')
  c.setScope('board')
  h.ctx.sessions.create = async options => {
    assert.deepEqual(options, { workspaceId: 'board' })
    h.row('new-tab', { id: 'new-tab', blank: true, retainedBy: {}, updatedAt: 1 })
    return 'new-tab'
  }
  await c.create()
  c.dispose()
  c = mount(h)
  assert.equal(c.getSnapshot().scope, 'board')
  assert.equal(c.getSnapshot().activeId, 'new-tab')
  assert.deepEqual(ids(c), ['chart', 'new-tab'])
  const state = h.wsList.getSnapshot()
  h.wsList.set({ ...state, items: state.items.map(w => w.workspaceId === 'board'
    ? { ...w, sessionIds: [...w.sessionIds, 'new-tab'] }
    : w) })
  await flush()
  assert.equal(c.getSnapshot().tabs.at(-1).workspaceId, 'board')
  assert.deepEqual(ids(c), ['chart', 'new-tab'])
  c.dispose()
})


