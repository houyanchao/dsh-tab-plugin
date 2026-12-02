import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { createTabBarInstaller } from '../src/client/tabBarInstaller.ts'

const name = 'dsh-tab-bar'
const registry = 'https://registry.npmjs.org/'
const ok = value => ({ ok: true, value })
const accepted = { status: 'accepted', registry, name, version: '1.2.3', bundle: true }

function setup(t, manager) {
  const events = new Map()
  let attach
  let dispose
  const installer = createTabBarInstaller({
    inject(services, bind) {
      assert.deepEqual(services, ['remote', 'remote.pluginManager'])
      attach = bind
    },
  })

  function listen(event, callback) {
    events.set(event, callback)
    return () => events.delete(event)
  }

  function connect() {
    attach({
      get(service) {
        assert.equal(service, 'remote')
        return { pluginManager: manager, $on: listen }
      },
      on: listen,
      effect(start) { dispose = start() },
    })
  }

  const unsubscribe = installer.subscribe(() => {})
  t.after(() => {
    unsubscribe()
    dispose?.()
  })
  return { installer, events, connect, disconnect: () => dispose() }
}

test('installs the inspected Tab Bar version once and rejoins a lost reply', async t => {
  const inspection = Promise.withResolvers()
  const calls = []
  let bundles = []
  const { installer, connect } = setup(t, {
    listBundles: () => ok(bundles),
    inspect(spec, options) {
      calls.push(['inspect', spec, options])
      return inspection.promise
    },
    installBundle(spec, options) {
      calls.push(['install', spec, options])
      throw new Error('reply lost')
    },
    waitForInstall(id) {
      calls.push(['join', id])
      bundles = [{ name, installed: true, availability: 'profile', enabled: true }]
      return ok({ application: 'applied' })
    },
  })
  connect()
  await nextTurn()
  const pending = installer.install()
  await installer.install()
  assert.equal(installer.getSnapshot().pending, true)
  assert.deepEqual(calls, [['inspect', name, { registry }]])
  inspection.resolve(ok(accepted))
  await pending

  const requestId = calls[1][2].requestId
  assert.equal(typeof requestId, 'string')
  assert.deepEqual(calls.slice(1), [
    ['install', 'dsh-tab-bar@1.2.3', { registry, enabled: true, expected: { name, version: '1.2.3' }, requestId }],
    ['join', requestId],
  ])
  assert.deepEqual(installer.getSnapshot(), { inventory: 'ready', installed: true, enabled: true, pending: false, error: null })
  await installer.install()
  assert.equal(calls.length, 3)
})

for (const existing of ['dsh-tab-plugin', 'dsh-timeline']) {
  test('can install Tab Bar when only ' + existing + ' is installed', async t => {
    const bundles = [{ name: existing, installed: true, availability: 'profile', enabled: true }]
    const inspect = t.mock.fn(() => ok(accepted))
    const installBundle = t.mock.fn(() => {
      bundles.push({ name, installed: true, availability: 'profile', enabled: true })
      return ok({ application: 'applied' })
    })
    const { installer, connect } = setup(t, { listBundles: () => ok(bundles), inspect, installBundle })
    connect()
    await nextTurn()
    assert.equal(installer.getSnapshot().installed, false)
    assert.equal(installer.getSnapshot().enabled, null)
    await installer.install()
    assert.deepEqual(inspect.mock.calls.map(call => call.arguments), [[name, { registry }]])
    assert.equal(installBundle.mock.calls[0].arguments[0], 'dsh-tab-bar@1.2.3')
    assert.equal(installer.getSnapshot().installed, true)
    await installer.install()
    assert.equal(inspect.mock.callCount(), 1)
    assert.equal(installBundle.mock.callCount(), 1)
  })
}

test('tracks the Tab Bar enable switch independently of its installed files', async t => {
  let bundles = [{ name, installed: false, availability: 'profile', enabled: false }]
  const { installer, connect, disconnect, events } = setup(t, {
    listBundles: () => ok(bundles),
    inspect: () => assert.fail('must not inspect an installed package'),
  })
  assert.equal(installer.getSnapshot().inventory, 'unavailable')
  assert.equal(installer.getSnapshot().enabled, null)
  connect()
  await nextTurn()
  assert.equal(installer.getSnapshot().installed, true)
  assert.equal(installer.getSnapshot().enabled, false)
  await installer.install()
  assert.equal(installer.getSnapshot().error, null)
  bundles = [{ ...bundles[0], enabled: true }]
  events.get('plugin-manager/changed')()
  await nextTurn()
  assert.equal(installer.getSnapshot().installed, true)
  assert.equal(installer.getSnapshot().enabled, true)
  bundles = [{ ...bundles[0], enabled: false }]
  events.get('plugin-manager/changed')()
  await nextTurn()
  assert.equal(installer.getSnapshot().installed, true)
  assert.equal(installer.getSnapshot().enabled, false)
  bundles = []
  events.get('plugin-manager/changed')()
  await nextTurn()
  assert.equal(installer.getSnapshot().installed, false)
  assert.equal(installer.getSnapshot().enabled, null)
  disconnect()
  assert.equal(installer.getSnapshot().inventory, 'unavailable')
  assert.equal(installer.getSnapshot().enabled, null)
})

test('distinguishes an older host with no enable flag from an absent package', async t => {
  const { installer, connect } = setup(t, {
    listBundles: () => ok([{ name, installed: true, availability: 'profile' }]),
  })
  connect()
  await nextTurn()
  assert.equal(installer.getSnapshot().installed, true)
  assert.equal(installer.getSnapshot().enabled, null)
})

test('a stale inventory response cannot undo a newer enable switch', async t => {
  const first = Promise.withResolvers()
  const bundle = { name, installed: true, availability: 'profile' }
  let response = first.promise
  const { installer, connect, events } = setup(t, { listBundles: () => response })
  connect()
  response = ok([{ ...bundle, enabled: true }])
  events.get('plugin-manager/changed')()
  await nextTurn()
  assert.equal(installer.getSnapshot().enabled, true)
  first.resolve(ok([{ ...bundle, enabled: false }]))
  await nextTurn()
  assert.equal(installer.getSnapshot().enabled, true)
  response = { ok: false, error: { message: 'inventory unavailable' } }
  events.get('plugin-manager/changed')()
  await nextTurn()
  assert.equal(installer.getSnapshot().inventory, 'failed')
  assert.equal(installer.getSnapshot().enabled, true)
})

test('blocks unsafe metadata, reports a missing package, and retries inventory checks', async t => {
  let answer = { ...accepted, registry: 'https://example.test/' }
  let failInventory = true
  const installBundle = t.mock.fn()
  const { installer, connect } = setup(t, {
    listBundles() {
      if (failInventory) throw new Error('disconnected')
      return ok([])
    },
    inspect: () => ok(answer),
    installBundle,
  })
  connect()
  await nextTurn()
  assert.equal(installer.getSnapshot().inventory, 'failed')
  failInventory = false
  await installer.refresh()
  assert.equal(installer.getSnapshot().inventory, 'ready')
  await installer.install()
  assert.notEqual(installer.getSnapshot().error, null)
  answer = { ...accepted, name: 'dsh-tab-plugin' }
  await installer.install()
  assert.notEqual(installer.getSnapshot().error, null)
  answer = { status: 'refused', problem: 'not-found', reason: '404' }
  await installer.install()
  assert.deepEqual(installer.getSnapshot().error, { problem: 'not-found', message: '404' })
  assert.equal(installBundle.mock.callCount(), 0)
})

test('ignores a pending installation when its profile disconnects', async t => {
  const inspection = Promise.withResolvers()
  const { installer, connect, disconnect } = setup(t, {
    listBundles: () => ok([]),
    inspect: () => inspection.promise,
    installBundle: () => assert.fail('must not install after switching profiles'),
  })
  connect()
  await nextTurn()
  const pending = installer.install()
  disconnect()
  connect()
  inspection.resolve(ok(accepted))
  await pending
  await nextTurn()
  assert.deepEqual(installer.getSnapshot(), { inventory: 'ready', installed: false, enabled: null, pending: false, error: null })
})
