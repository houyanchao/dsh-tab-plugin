import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sidebarWorkspaceDrop, startTabPointerDrag } from '../src/client/tabDrag.ts'

test('legacy sidebar drops get the rendered workspace ID even when labels match', () => {
  const sidebar = { contains: () => true }
  const legacyRow = id => {
    const section = {}
    section.__reactFiber$test = { key: id, stateNode: section }
    return {
      textContent: 'Same workspace name',
      parentElement: { closest: () => section },
      closest(selector) {
        if (selector === '[data-slot="sidebar.workspaces"]') return sidebar
        if (selector === '[role="treeitem"][aria-expanded][draggable="true"]') return this
        return null
      },
    }
  }
  const first = legacyRow('first')
  const second = legacyRow('second')
  for (const row of [second, first]) {
    assert.deepEqual(sidebarWorkspaceDrop(row), { id: row === first ? 'first' : 'second', element: row })
  }
})

test('a conversation dragged over another group or outside the rail cancels the drop', t => {
  const globals = {
    document: new EventTarget(),
    window: new EventTarget(),
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    getComputedStyle: () => ({ getPropertyValue: () => '0' }),
    matchMedia: () => ({ matches: true }),
  }
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous)
      else delete globalThis[key]
    })
  }
  const rail = Object.assign(new EventTarget(), {
    getBoundingClientRect: () => ({ left: 0, right: 600, top: 0, bottom: 40 }),
    dataset: {}, clientWidth: 600, scrollWidth: 600, scrollLeft: 0, isConnected: true,
  })
  rail.children = ['first', 'first', 'second', 'second'].map((workspace, index) => ({
    dataset: { tabWorkspace: workspace },
    querySelector: () => null,
    getBoundingClientRect: () => ({ left: 20 + index * 100, width: 100 }),
    style: { removeProperty() {} },
    parentElement: rail, isConnected: true,
    hasPointerCapture: () => false, setPointerCapture() {},
  }))
  const start = {
    isPrimary: true, button: 0, pointerType: 'mouse', pointerId: 1, clientX: 50, clientY: 20,
  }
  const drop = (clientX) => {
    const commits = []
    const stop = startTabPointerDrag(start, rail, rail.children[0], {
      onStart() {},
      onCommit: index => commits.push(index),
    })
    for (const type of ['pointermove', 'pointerup']) {
      const event = Object.assign(new Event(type, { cancelable: true }), {
        pointerId: 1, button: 0, buttons: 1, clientX, clientY: 20,
      })
      window.dispatchEvent(event)
    }
    stop()
    return commits
  }
  assert.deepEqual(drop(180), [1])
  assert.deepEqual(drop(325), [])
  assert.deepEqual(drop(625), [])
})
