import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { Context } from '@deepseek-ai/cordis'
import { watchLegacyTabs } from '../src/client/legacyTabs.ts'

function store(initial) {
  let value = initial
  const listeners = new Set()
  return {
    getSnapshot: () => value,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    set(next) {
      value = next
      for (const listener of listeners) listener()
    },
    listenerCount: () => listeners.size,
  }
}

function inventory(status, tabBar = 'absent') {
  const enabled = { absent: null, enabled: true, disabled: false, unknown: null }[tabBar]
  return {
    inventory: status,
    installed: tabBar !== 'absent',
    enabled: status === 'unavailable' || status === 'loading' ? null : enabled,
    pending: false,
    error: null,
  }
}

async function scenario(t, initial, { main = [], overlay = [], onDispose } = {}) {
  const installer = store(initial)
  const slots = { main: store(main), 'shell.overlay': store(overlay) }
  const events = []
  const root = new Context()
  root.provide('slots', {
    entriesOfSlot: name => slots[name].getSnapshot(),
    subscribe: (name, listener) => slots[name].subscribe(listener),
  })
  const parent = root.plugin({
    inject: ['slots'],
    apply(scope) {
      watchLegacyTabs(scope, installer, legacy => {
        legacy.effect(() => {
          events.push('start')
          return async () => {
            await onDispose?.()
            events.push('stop')
          }
        }, 'legacy tab lifetime')
      })
    },
  })
  t.after(() => root.fiber.dispose())
  await parent
  await nextTurn()
  return { installer, slots, events, parent }
}

test('waits for the first inventory and switches tabs when Tab Bar is toggled in place', async t => {
  const { installer, events } = await scenario(t, inventory('loading'))
  assert.deepEqual(events, [])
  installer.set(inventory('ready', 'enabled'))
  await nextTurn()
  assert.deepEqual(events, [])
  installer.set(inventory('ready', 'disabled'))
  await nextTurn()
  assert.deepEqual(events, ['start'])
  installer.set(inventory('ready', 'disabled'))
  installer.set(inventory('ready', 'enabled'))
  await nextTurn()
  assert.deepEqual(events, ['start', 'stop'])
  installer.set(inventory('ready'))
  await nextTurn()
  assert.deepEqual(events, ['start', 'stop', 'start'])
})

test('an installed but disabled Tab Bar allows legacy tabs on first mount', async t => {
  const { events } = await scenario(t, inventory('ready', 'disabled'))
  assert.deepEqual(events, ['start'])
})

for (const [name, options] of [['main', { key: 'dsh-tab-bar-empty' }], ['shell.overlay', { id: 'dsh-tab-bar' }]]) {
  test('tracks the Tab Bar ' + name + ' entry without a plugin manager', async t => {
    const initialSlots = name === 'main' ? { main: [{ options }] } : { overlay: [{ options }] }
    const { slots, events } = await scenario(t, inventory('unavailable'), initialSlots)
    assert.deepEqual(events, [])
    slots[name].set([{ options: { key: 'dsh-tab-plugin-empty', id: 'dsh-tab-plugin' } }])
    await nextTurn()
    assert.deepEqual(events, ['start'])
    slots[name].set([{ options }])
    await nextTurn()
    assert.deepEqual(events, ['start', 'stop'])
  })
}

for (const tabBar of ['absent', 'unknown']) {
  test('follows active Tab Bar slots with an ' + tabBar + ' inventory entry', async t => {
    const { slots, events } = await scenario(t, inventory('ready', tabBar))
    assert.deepEqual(events, ['start'])
    slots.main.set([{ options: { key: 'dsh-tab-bar-empty' } }])
    await nextTurn()
    assert.deepEqual(events, ['start', 'stop'])
    slots.main.set([])
    await nextTurn()
    assert.deepEqual(events, ['start', 'stop', 'start'])
  })
}

test('a disabled Tab Bar allows legacy tabs even while its previous slot is being removed', async t => {
  const { installer, slots, events } = await scenario(t, inventory('ready', 'enabled'), {
    main: [{ options: { key: 'dsh-tab-bar-empty' } }],
  })
  assert.deepEqual(events, [])
  installer.set(inventory('ready', 'disabled'))
  await nextTurn()
  assert.deepEqual(events, ['start'])
  slots.main.set([])
  await nextTurn()
  assert.deepEqual(events, ['start'])
})

test('a failed read keeps the last confirmed inventory until a new successful read', async t => {
  const { installer, events } = await scenario(t, inventory('ready', 'disabled'))
  assert.deepEqual(events, ['start'])
  installer.set(inventory('failed', 'disabled'))
  await nextTurn()
  assert.deepEqual(events, ['start'])
  installer.set(inventory('ready', 'enabled'))
  await nextTurn()
  assert.deepEqual(events, ['start', 'stop'])
  installer.set(inventory('failed', 'enabled'))
  await nextTurn()
  assert.deepEqual(events, ['start', 'stop'])
})

test('a disconnected plugin manager releases the previous profile enablement', async t => {
  const { installer, events } = await scenario(t, inventory('ready', 'enabled'))
  assert.deepEqual(events, [])
  installer.set(inventory('unavailable'))
  await nextTurn()
  assert.deepEqual(events, ['start'])
})

test('retrying an unavailable switch keeps an already mounted legacy bar until the switch is known', async t => {
  const { installer, events } = await scenario(t, inventory('failed'))
  assert.deepEqual(events, ['start'])
  installer.set(inventory('loading'))
  await nextTurn()
  assert.deepEqual(events, ['start'])
  installer.set(inventory('ready', 'enabled'))
  await nextTurn()
  assert.deepEqual(events, ['start', 'stop'])
})

test('rapid changes wait for child cleanup before restarting and parent disposal stops observation', async t => {
  const cleanup = Promise.withResolvers()
  const { installer, slots, events, parent } = await scenario(t, inventory('ready', 'disabled'), {
    onDispose: () => cleanup.promise,
  })
  assert.deepEqual(events, ['start'])
  installer.set(inventory('ready', 'enabled'))
  await nextTurn()
  installer.set(inventory('ready', 'disabled'))
  installer.set(inventory('ready', 'enabled'))
  installer.set(inventory('ready', 'disabled'))
  await nextTurn()
  const duringCleanup = [...events]
  cleanup.resolve()
  await nextTurn()
  assert.deepEqual(duringCleanup, ['start'])
  assert.deepEqual(events, ['start', 'stop', 'start'])
  await parent.dispose()
  assert.deepEqual(events, ['start', 'stop', 'start', 'stop'])
  assert.equal(installer.listenerCount(), 0)
  assert.equal(slots.main.listenerCount(), 0)
  assert.equal(slots['shell.overlay'].listenerCount(), 0)
  installer.set(inventory('ready'))
  slots.main.set([])
  await nextTurn()
  assert.deepEqual(events, ['start', 'stop', 'start', 'stop'])
})

test('parent unload cancels a requested restart while the previous child is exiting', async t => {
  const cleanup = Promise.withResolvers()
  const { installer, events, parent } = await scenario(t, inventory('ready'), {
    onDispose: () => cleanup.promise,
  })
  installer.set(inventory('ready', 'enabled'))
  await nextTurn()
  installer.set(inventory('ready'))
  const stopped = parent.dispose()
  await nextTurn()
  cleanup.resolve()
  await stopped
  await nextTurn()
  assert.deepEqual(events, ['start', 'stop'])
})
