import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { createTimelineInstaller } from '../src/client/timelineInstaller.ts'

const name = 'dsh-timeline'
const registry = 'https://registry.npmjs.org/'
const ok = value => ({ ok: true, value })
const accepted = { status: 'accepted', registry, name, version: '1.2.3', bundle: true }

function setup(t, manager) {
  const events = new Map()
  let attach
  let dispose
  const installer = createTimelineInstaller({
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

test('installs the inspected Timeline version once and rejoins a lost reply', async t => {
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
      bundles = [{ name, installed: true }]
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
    ['install', 'dsh-timeline@1.2.3', { registry, enabled: true, expected: { name, version: '1.2.3' }, requestId }],
    ['join', requestId],
  ])
  assert.deepEqual(installer.getSnapshot(), { inventory: 'ready', installed: true, pending: false, error: null })
  await installer.install()
  assert.equal(calls.length, 3)
})

test('uses the guide state without a plugin manager and follows external inventory changes', async t => {
  let bundles = [{ name, installed: false, availability: 'profile' }]
  const { installer, connect, disconnect, events } = setup(t, {
    listBundles: () => ok(bundles),
    inspect: () => assert.fail('must not inspect an installed package'),
  })
  assert.equal(installer.getSnapshot().inventory, 'unavailable')
  connect()
  await nextTurn()
  assert.equal(installer.getSnapshot().installed, true)
  await installer.install()
  bundles = []
  events.get('plugin-manager/changed')()
  await nextTurn()
  assert.equal(installer.getSnapshot().installed, false)
  disconnect()
  assert.equal(installer.getSnapshot().inventory, 'unavailable')
})

test('blocks unsafe metadata, reports a missing package, and retries inventory checks', async t => {
  let answer = { ...accepted, registry: 'https://example.test/' }
  let failInventory = true
  const { installer, connect } = setup(t, {
    listBundles() {
      if (failInventory) throw new Error('disconnected')
      return ok([])
    },
    inspect: () => ok(answer),
    installBundle: () => assert.fail('must not install an unverified package'),
  })
  connect()
  await nextTurn()
  assert.equal(installer.getSnapshot().inventory, 'failed')
  failInventory = false
  await installer.refresh()
  assert.equal(installer.getSnapshot().inventory, 'ready')
  await installer.install()
  assert.notEqual(installer.getSnapshot().error, null)
  answer = { status: 'refused', problem: 'not-found', reason: '404' }
  await installer.install()
  assert.deepEqual(installer.getSnapshot().error, { problem: 'not-found', message: '404' })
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
  assert.deepEqual(installer.getSnapshot(), { inventory: 'ready', installed: false, pending: false, error: null })
})
