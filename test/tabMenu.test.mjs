import assert from 'node:assert/strict'
import { test } from 'node:test'
import { concealSessionPin, createTabMenuBridge, menuRowLabel, workspacePinLabels } from '../src/client/tabMenu.ts'

function sharedMenus() {
  const contributions = []
  const opened = []
  const changes = new EventTarget()
  let current = null
  function setActive(target) {
    current = target
    changes.dispatchEvent(new Event('change'))
  }
  return {
    contributions, opened, setActive,
    active: {
      getSnapshot: () => current,
      subscribe(listener) {
        changes.addEventListener('change', listener)
        return () => changes.removeEventListener('change', listener)
      },
    },
    register(contribution) {
      contributions.push(contribution)
      return () => contributions.splice(contributions.indexOf(contribution), 1)
    },
    open(target, point) { opened.push({ target, point }); setActive(target) },
    close() { setActive(null) },
    resolve(value) { return contributions.flatMap(contribution => contribution.resolve(value)) },
  }
}

test('tab items join the shared session menu only when a tab opened it', () => {
  const bridge = createTabMenuBridge()
  assert.equal(bridge.open('a', 'A', { x: 1, y: 2 }), false)

  const host = sharedMenus()
  const detach = bridge.attach(host)
  let hasRightTab = true
  const changes = new EventTarget()
  const source = {
    getSnapshot: () => hasRightTab,
    subscribe(listener) {
      changes.addEventListener('change', listener)
      return () => changes.removeEventListener('change', listener)
    },
  }
  bridge.provide({
    source,
    resolve: id => [{ id: 'close-right', label: 'Close ' + id, disabled: !hasRightTab, run() {} }],
  })
  assert.equal(bridge.open('a', 'A', { x: 1, y: 2 }), true)
  const [{ target, point }] = host.opened
  assert.deepEqual(point, { x: 1, y: 2 })
  assert.equal(target.kind, 'session')
  // The host resolves the open menu again only when one of these sources changes.
  const [contribution] = host.contributions
  const [observed] = contribution.observe(target.value)
  let [action] = host.resolve(target.value)
  const stop = observed.subscribe(() => { [action] = host.resolve(target.value) })
  assert.equal(action.label, 'Close a')
  assert.equal(action.afterContent, true)
  assert.equal(action.disabled, false)
  hasRightTab = false
  changes.dispatchEvent(new Event('change'))
  assert.equal(action.disabled, true)
  stop()
  const sidebar = { sessionId: 'a', displayTitle: 'A' }
  assert.deepEqual(contribution.observe(sidebar), [])
  assert.deepEqual(host.resolve(sidebar), [])

  bridge.provide(undefined)
  assert.deepEqual(host.resolve(target.value), [])
  detach()
  assert.equal(host.contributions.length, 0)
  assert.equal(bridge.open('a', 'A', { x: 1, y: 2 }), false)
})

test('pin labels follow the host translation and skip a missing key', () => {
  const translate = key => ({ 'menu.pinSession': '置顶会话', 'menu.unpinSession': '取消置顶' })[key] ?? key
  assert.deepEqual(workspacePinLabels(translate), ['置顶会话', '取消置顶'])
  assert.deepEqual(workspacePinLabels(key => key), [])
})

test('a menu row label skips the icon and the shortcut', () => {
  const span = (text, extra) => ({ tagName: 'SPAN', textContent: text, querySelector: () => extra ?? null })
  assert.equal(menuRowLabel({ children: [span('', {}), span('重命名'), span('⌘R', {})] }), '重命名')
  assert.equal(menuRowLabel({ children: [] }), '')
})

test('concealing pin rows settles after one pass and repairs a host re-render', () => {
  const writes = []
  // Reflected attributes produce mutation records even when assigned the same value.
  const tracked = values => new Proxy(values, {
    set(target, key, value) {
      writes.push(key)
      return Reflect.set(target, key, value)
    },
  })
  const ownerDocument = { activeElement: null }
  const buttons = ['置顶会话', '重命名', '取消置顶'].map(label => tracked({
    children: [{ tagName: 'SPAN', textContent: label, querySelector: () => null }],
    parentElement: tracked({ hidden: false, getAttribute: () => null }),
    disabled: false,
    focus() { ownerDocument.activeElement = this },
  }))
  const [pin, rename, unpin] = buttons
  const menu = {
    ownerDocument,
    querySelectorAll: () => buttons,
    querySelector: () => buttons.find(button => !button.disabled),
  }
  const labels = ['置顶会话', '取消置顶']
  pin.focus()
  concealSessionPin(menu, [])
  assert.deepEqual(writes, [])
  concealSessionPin(menu, labels)
  assert.equal(ownerDocument.activeElement, rename)
  assert.deepEqual(writes, ['hidden', 'disabled', 'hidden', 'disabled'])
  assert.equal(rename.parentElement.hidden, false)
  assert.equal(rename.disabled, false)
  writes.length = 0
  concealSessionPin(menu, labels)
  assert.deepEqual(writes, [])

  pin.disabled = false
  unpin.parentElement.hidden = false
  writes.length = 0
  concealSessionPin(menu, labels)
  assert.deepEqual(writes, ['disabled', 'hidden'])
  assert.equal(pin.disabled, true)
  assert.equal(unpin.parentElement.hidden, true)
})

test('pin concealment runs for a tab menu and not for the sidebar menu', () => {
  const host = sharedMenus()
  const watches = []
  const bridge = createTabMenuBridge({
    pinLabels: () => ['置顶会话'],
    watchPin(labels) {
      const watch = { labels: [...labels()], stopped: false }
      watches.push(watch)
      return () => { watch.stopped = true }
    },
  })
  const detach = bridge.attach(host)
  assert.equal(watches.length, 0)

  host.setActive({ kind: 'session', value: { sessionId: 'a', source: 'dsh-tab-plugin' } })
  assert.equal(watches.length, 1)
  assert.deepEqual(watches[0].labels, ['置顶会话'])

  host.setActive({ kind: 'session', value: { sessionId: 'a' } })
  assert.equal(watches[0].stopped, true)
  assert.equal(watches.length, 1)

  host.setActive({ kind: 'session', value: { sessionId: 'b', source: 'dsh-tab-plugin' } })
  assert.equal(watches.length, 2)
  detach()
  assert.equal(watches[1].stopped, true)
  assert.equal(host.contributions.length, 0)
})

function forkMenu(t) {
  const captured = new Set()
  let rows = []
  const menu = {
    hasAttribute: name => name === 'data-context-menu',
    querySelectorAll: selector => selector === 'button[role="menuitem"]' ? rows : [],
  }
  class Row {
    iconOwner = '@deepseek-ai/dsh-client-ui-workspace'
    iconName = 'dsw-icon-branch-outline-regular'
    children = [{ tagName: 'SPAN', textContent: '分叉会话', querySelector: () => null }]
    closest(selector) {
      if (selector === 'button[role="menuitem"]') return this
      if (selector === '[role="menu"]') return menu
      if (selector === '[data-slot="contextMenu.content"]' && this.inContentSlot) return this
      return null
    }
    getAttribute(name) { return name === 'aria-disabled' ? this.ariaDisabled : null }
    hasAttribute(name) { return name === 'aria-haspopup' && this.hasSubmenu === true }
    querySelector(selector) {
      if (selector !== '[data-slot="contextMenu.icon"]') return null
      return {
        querySelector: icon => icon === `svg[data-icon="${this.iconName}"]` ? {} : null,
        getAttribute: name => name === 'data-plugin' ? this.iconOwner : null,
      }
    }
  }
  const document = {
    activeElement: null,
    addEventListener(type, listener, capture) {
      if (type === 'click' && capture) captured.add(listener)
    },
    removeEventListener(type, listener, capture) {
      if (type === 'click' && capture) captured.delete(listener)
    },
  }
  Object.assign(globalThis, { document, Element: Row, HTMLElement: Row })
  t.after(() => { delete globalThis.document; delete globalThis.Element; delete globalThis.HTMLElement })
  const host = sharedMenus()
  host.notify = t.mock.fn()
  const pending = Promise.withResolvers()
  const allowed = t.mock.fn(() => true)
  const create = t.mock.fn(() => pending.promise)
  const open = t.mock.fn()
  const nativeAction = t.mock.fn()
  const bridge = createTabMenuBridge({
    fork: { translate: key => key === 'menu.fork' ? '分叉会话' : key, allowed, create, open, isArchived: () => false },
  })
  const detach = bridge.attach(host)
  function click(row = {}, otherRows = []) {
    rows = [row, ...otherRows].map(props => Object.assign(new Row(), props))
    const event = new Event('click', { cancelable: true })
    Object.defineProperty(event, 'target', { value: rows[0] })
    for (const listener of captured) listener(event)
    if (!event.cancelBubble && !row.disabled && row.ariaDisabled !== 'true') nativeAction()
    return event
  }
  return { bridge, host, click, allowed, create, open, nativeAction, pending, detach }
}

test('only the permitted native row is handled, including on hosts that omit the icon owner', async t => {
  const h = forkMenu(t)
  h.bridge.open('target-tab', 'Target', { x: 4, y: 5 })
  for (const row of [
    { iconOwner: 'third-party' },
    { inContentSlot: true },
    { iconName: 'another-icon' },
    { hasSubmenu: true },
  ]) {
    assert.equal(h.click(row, [{}]).defaultPrevented, false)
  }
  // If two rows look native, the bridge cannot safely identify their owners.
  assert.equal(h.click({}, [{}]).defaultPrevented, false)
  h.allowed.mock.mockImplementation(() => false)
  assert.equal(h.click().defaultPrevented, false)
  assert.deepEqual(h.allowed.mock.calls.at(-1).arguments, ['target-tab'])
  assert.equal(h.create.mock.callCount(), 0)

  h.allowed.mock.mockImplementation(() => true)
  assert.equal(h.click({ iconOwner: null }, [{ iconOwner: 'other' }]).defaultPrevented, true)
  h.pending.resolve('child')
  await h.pending.promise
  assert.deepEqual(h.open.mock.calls.map(call => call.arguments), [['child', 'target-tab']])
  h.detach()
})

test('a tab fork uses the clicked session and opens exactly the child returned on success', async t => {
  const h = forkMenu(t)
  h.bridge.open('foreground', 'Current', { x: 1, y: 2 })
  h.bridge.open('background', 'Right-clicked tab', { x: 4, y: 5 })
  assert.equal(h.click().defaultPrevented, true)
  assert.deepEqual(h.create.mock.calls.map(call => call.arguments), [['background']])
  assert.equal(h.nativeAction.mock.callCount(), 0)
  assert.equal(h.open.mock.callCount(), 0)
  h.pending.resolve('returned-child-id')
  await h.pending.promise
  assert.deepEqual(h.open.mock.calls.map(call => call.arguments), [['returned-child-id', 'background']])
  h.detach()
})

test('fork failure leaves the selected session alone and offers to open a source that needs migration', async t => {
  const h = forkMenu(t)
  h.bridge.open('background', 'Source', { x: 4, y: 5 })
  h.click()
  h.pending.reject(Object.assign(new Error('migration'), { rpcError: { code: 'session/migration-required' } }))
  await assert.rejects(h.pending.promise, /migration/)
  assert.equal(h.open.mock.callCount(), 0)
  const [text, , action] = h.host.notify.mock.calls[0].arguments
  assert.equal(text, 'toast.forkRequiresOpen')
  action.run()
  assert.deepEqual(h.open.mock.calls.map(call => call.arguments), [['background']])
  h.detach()
})

test('sidebar and disabled fork items pass through, and a detached bridge cannot open a pending child', async t => {
  const h = forkMenu(t)
  h.bridge.open('a', 'A', { x: 1, y: 2 })
  assert.equal(h.click({ disabled: true }).defaultPrevented, false)
  assert.equal(h.click({ ariaDisabled: 'true' }).defaultPrevented, false)
  h.host.setActive({ kind: 'session', value: { sessionId: 'from-sidebar' } })
  assert.equal(h.click().defaultPrevented, false)
  assert.equal(h.nativeAction.mock.callCount(), 1)
  assert.equal(h.create.mock.callCount(), 0)
  h.bridge.open('b', 'B', { x: 4, y: 5 })
  h.click()
  h.detach()
  h.pending.resolve('child-after-unload')
  await h.pending.promise
  assert.equal(h.create.mock.callCount(), 1)
  assert.equal(h.open.mock.callCount(), 0)
})
