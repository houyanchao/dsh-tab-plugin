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

function dragRail(t, items) {
  let pendingFrame
  const globals = {
    document: new EventTarget(),
    window: new EventTarget(),
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: callback => { pendingFrame = callback; return 1 },
    cancelAnimationFrame: () => { pendingFrame = undefined },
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
  rail.children = items.map(({ dataset, left, width = 100 }) => ({
    dataset,
    querySelector: () => null,
    getBoundingClientRect: () => ({ left, width }),
    style: { removeProperty(key) { delete this[key] } },
    parentElement: rail, isConnected: true,
    hasPointerCapture: () => false, setPointerCapture() {},
  }))

  function press(index, clientX, options = {}) {
    const commits = []
    const stop = startTabPointerDrag({
      isPrimary: true, button: 0, pointerType: 'mouse', pointerId: 1, clientX, clientY: 20,
    }, rail, rail.children[index], {
      onStart() {}, onCommit: to => commits.push(to), ...options,
    })
    t.after(stop)
    function dispatch(type, x) {
      window.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), {
        pointerId: 1, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: 20,
      }))
    }
    return {
      commits,
      move(x, paint = true) {
        dispatch('pointermove', x)
        if (!paint) return
        const frame = pendingFrame
        pendingFrame = undefined
        frame?.(performance.now())
      },
      release(x) { dispatch('pointerup', x) },
    }
  }
  return { items: rail.children, press }
}

test('a conversation dragged over another group or outside the rail cancels the drop', t => {
  const { press } = dragRail(t, ['first', 'first', 'second', 'second'].map((workspace, index) => ({
    dataset: { tabWorkspace: workspace }, left: 20 + index * 100,
  })))
  const drop = x => {
    const drag = press(0, 50)
    drag.move(x)
    drag.release(x)
    return drag.commits
  }
  assert.deepEqual(drop(180), [1])
  assert.deepEqual(drop(325), [])
  assert.deepEqual(drop(625), [])
})

function workspaceTabs(t) {
  return dragRail(t, [
    { dataset: { workspaceId: 'jizhang' }, left: 10, width: 58 },
    ...[75, 175, 275].map(left => ({ dataset: { tabWorkspace: 'jizhang' }, left })),
  ])
}

test('a previewed swap survives a one-pixel reversal at release in either direction', t => {
  const { items, press } = workspaceTabs(t)
  for (const [source, start, preview, release, shift] of [
    [3, 325, 274.5, 275.5, 'translateX(100px)'],
    [1, 125, 175.5, 174.5, 'translateX(-100px)'],
  ]) {
    const drag = press(source, start)
    drag.move(preview)
    assert.equal(items[2].style.transform, shift)
    drag.move(release)
    assert.equal(items[2].style.transform, shift)
    drag.release(release)
    assert.deepEqual(drag.commits, [1])
  }
})

test('moving deliberately back across the swap point restores the original slot', t => {
  const { items, press } = workspaceTabs(t)
  const drag = press(3, 325)
  drag.move(269)
  assert.equal(items[2].style.transform, 'translateX(100px)')
  drag.move(290)
  assert.equal(items[2].style.transform, '')
  drag.release(290)
  assert.deepEqual(drag.commits, [2])
})

test('releasing the middle tab while its neighbor makes room commits the displayed first slot', t => {
  const { items, press } = workspaceTabs(t)
  const drag = press(2, 225)
  drag.move(169)
  assert.equal(items[1].style.transform, 'translateX(100px)')
  // No frame has displayed a different gap between the last move and pointerup.
  drag.release(190)
  assert.deepEqual(drag.commits, [0])
})

test('a quick release before the first frame still resolves a destination', t => {
  const { press } = workspaceTabs(t)
  const drag = press(2, 225)
  drag.move(169, false)
  drag.release(169)
  assert.deepEqual(drag.commits, [0])
})

test('a final pointermove can advance past a previewed slot before the next frame', t => {
  const { items, press } = workspaceTabs(t)
  const drag = press(1, 125)
  drag.move(225)
  assert.equal(items[2].style.transform, 'translateX(-100px)')
  drag.move(325, false)
  // Only the release coordinate moves back. The last real move already reached slot three.
  drag.release(315)
  assert.deepEqual(drag.commits, [2])
})

test('releasing over another group cancels even after a neighbor has made room', t => {
  const { items, press } = dragRail(t, ['first', 'first', 'second'].map((workspace, index) => ({
    dataset: { tabWorkspace: workspace }, left: index * 100,
  })))
  const drag = press(1, 150)
  drag.move(90)
  assert.equal(items[0].style.transform, 'translateX(100px)')
  drag.release(250)
  assert.deepEqual(drag.commits, [])
})

test('the first slot extends across the workspace heading and its gap', t => {
  const { items, press } = workspaceTabs(t)
  for (const x of [72, 39]) {
    const drag = press(3, 325)
    drag.move(120)
    assert.equal(items[1].style.transform, 'translateX(100px)')
    drag.release(x)
    assert.deepEqual(drag.commits, [0])
  }
})
