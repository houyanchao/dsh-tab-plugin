interface TabDragOptions {
  onStart(): void
  /** Commit the new index among sortable peers before measuring the landing position. */
  onCommit(toIndex: number): void
  workspaceAt?(x: number, y: number, railItem?: HTMLElement): { id: string, element: HTMLElement } | undefined
  onWorkspaceCommit?(workspaceId: string, releaseLeft: number, beforeId: string | null | undefined, clearPreview: () => void): Promise<void>
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max))
const foregroundLandings = new WeakMap<HTMLElement, Animation>()

export function sidebarWorkspaceDrop(hit: Element | null): { id: string, element: HTMLElement } | undefined {
  const browser = hit?.closest('[data-slot="sidebar.workspaces"]')
  if (!browser) return
  const row = hit?.closest<HTMLElement>('[data-row-key^="workspace:"]')
  if (row && browser.contains(row)) {
    const id = row.dataset.rowKey?.slice('workspace:'.length)
    return id ? { id, element: row } : undefined
  }

  // DSH 0.1 exposes no row ID. React keys the rendered workspace sections by
  // workspace ID, which keeps identity stable across duplicate names and reordering.
  const legacyRow = hit?.closest<HTMLElement>('[role="treeitem"][aria-expanded][draggable="true"]')
  const section = legacyRow?.parentElement?.closest('[role="tree"] > div')
  if (!legacyRow || !section || !browser.contains(section)) return
  const property = Object.keys(section).find(key => key.startsWith('__reactFiber$'))
  if (!property) return
  const fiber = (section as unknown as Record<string, { key: string | null, stateNode: Node }>)[property]
  if (fiber?.stateNode === section && typeof fiber.key === 'string' && fiber.key) {
    return { id: fiber.key, element: legacyRow }
  }
}

export function animateTabLanding(node: HTMLElement, distance: number, foreground = false, duration = 145): Animation | undefined {
  if (Math.abs(distance) < 0.5) return
  const animation = node.animate([{ transform: `translateX(${distance}px)` }, { transform: 'translateX(0)' }], {
    duration, easing: 'cubic-bezier(.2,.75,.25,1)',
  })
  if (foreground) {
    foregroundLandings.set(node, animation)
    node.dataset.settling = ''
    animation.onfinish = animation.oncancel = () => {
      if (foregroundLandings.get(node) !== animation) return
      foregroundLandings.delete(node)
      delete node.dataset.settling
    }
  }
  return animation
}

/** Start tracking one tab press. A tap or a touch gesture keeps its browser behavior. */
export function startTabPointerDrag(
  event: PointerEvent, list: HTMLElement, item: HTMLElement, options: TabDragOptions,
): () => void {
  const { tabWorkspace, tabPanel } = item.dataset
  if (!event.isPrimary || event.button !== 0 || !['mouse', 'pen'].includes(event.pointerType)
    || event.ctrlKey || item.parentElement !== list || (tabWorkspace === undefined && tabPanel === undefined)) return () => {}

  const siblings = Array.from(list.children, (child, index) => ({
    index,
    node: child as HTMLElement,
    workspace: (child as HTMLElement).dataset.tabWorkspace,
    panel: (child as HTMLElement).dataset.tabPanel,
    sessionId: child.querySelector<HTMLElement>('[role="tab"]')?.dataset.sessionId,
    left: 0,
    width: 0,
  }))
  const isPeer = (sibling: (typeof siblings)[number]) =>
    tabPanel === undefined ? sibling.workspace === tabWorkspace : sibling.panel !== undefined
  const sourceIndex = siblings.findIndex(sibling => sibling.node === item)
  const group = siblings.filter(isPeer)
  if (group.length < 2 && !options.workspaceAt) return () => {}
  const preceding = siblings[group[0]!.index - 1]
  const groupHeading = tabWorkspace !== undefined && preceding?.node.dataset.workspaceId === tabWorkspace ? preceding : undefined
  const from = group.indexOf(siblings[sourceIndex]!)
  const pointer = event.pointerId
  const startX = event.clientX
  const startY = event.clientY
  const initialBox = item.getBoundingClientRect()
  const grabFraction = clamp((startX - initialBox.left) / initialBox.width, 0, 1)
  const listeners = new AbortController()
  const clickGuard = new AbortController()
  const capture = { capture: true, signal: listeners.signal }
  const animations: Animation[] = []
  let x = startX
  let y = event.clientY
  let grabbing = false
  let finished = false
  let holding = false
  let previewCleared = false
  let frame = 0
  let previousTime = 0
  let viewportWidth = 0
  let maxScroll = 0
  let tabStep = 0
  const workspaceHeaders = new Map<string, HTMLElement>()
  let slots: { left: number; width: number; landing: number }[] = []
  let destination = from
  let insertion = -1
  let beforeId: string | null | undefined
  let canSortWithinGroup = false
  let workspaceTarget: ReturnType<NonNullable<TabDragOptions['workspaceAt']>>

  const sameList = () => list.isConnected && list.children.length === siblings.length
    && siblings.every(({ node, workspace, panel }, index) =>
      list.children[index] === node && node.dataset.tabWorkspace === workspace && node.dataset.tabPanel === panel)
  const overRail = (clientY: number, rail = list.getBoundingClientRect()) =>
    clientY >= rail.top - 24 && clientY <= rail.bottom + 24

  function schedule(): void {
    if (!frame && grabbing && !finished) frame = requestAnimationFrame(update)
  }

  function update(time: number, phase: 'frame' | 'lastMove' | 'release' = 'frame'): void {
    frame = 0
    if (!sameList() || list.clientWidth !== viewportWidth) {
      finish(false)
      return
    }
    const rail = list.getBoundingClientRect()
    const first = slots[0]!
    const last = slots[slots.length - 1]!
    // Continue scrolling even when the pointer is held still at an edge.
    if (phase === 'frame' && maxScroll && overRail(y, rail)) {
      const edge = Math.min(44, rail.width / 4)
      const strength = clamp((x - (rail.right - edge)) / edge, 0, 1)
        - clamp(((rail.left + edge) - x) / edge, 0, 1)
      const elapsed = clamp(time - previousTime, 1, 32)
      if (strength) {
        const distance = Math.sign(strength) * Math.max(1, strength ** 2 * elapsed * 0.85)
        // A group-only drag needs to reveal at most the group's two ends.
        const min = options.workspaceAt ? 0 : Math.min(list.scrollLeft, first.left)
        const max = options.workspaceAt ? maxScroll
          : Math.min(maxScroll, Math.max(list.scrollLeft, last.left + last.width - viewportWidth))
        const next = clamp(list.scrollLeft + distance, min, max)
        if (Math.abs(next - list.scrollLeft) >= 0.5) {
          list.scrollLeft = next
          schedule()
        }
      }
    }
    previousTime = time
    const contentX = x - rail.left + list.scrollLeft
    const onRail = x >= rail.left && x <= rail.right && y >= rail.top && y <= rail.bottom
    // Hit-test the resting slots. A neighbor sliding out from under the pointer
    // must not change the destination or close the gap it just opened.
    const railHit = onRail ? siblings.find((s, i) => {
      const next = siblings[i + 1]
      return contentX >= s.left && contentX < (next?.left ?? s.left + s.width)
    }) : undefined
    const nextWorkspace = options.workspaceAt?.(x, y, onRail ? railHit?.node ?? list : undefined)
    const sameWorkspace = nextWorkspace && workspaceTarget?.id === nextWorkspace.id
    // Keep the group highlighted while its individual tabs slide past the pointer.
    if (onRail && nextWorkspace) nextWorkspace.element = workspaceHeaders.get(nextWorkspace.id) ?? nextWorkspace.element
    if (workspaceTarget?.element !== nextWorkspace?.element) {
      workspaceTarget?.element.removeAttribute('data-dsh-tab-workspace-drop')
      nextWorkspace?.element.setAttribute('data-dsh-tab-workspace-drop', '')
    }
    workspaceTarget = nextWorkspace
    const source = slots[from]!
    const pointerInGroup = x >= rail.left && x <= rail.right
      && contentX >= (groupHeading?.left ?? first.left) && contentX < last.left + last.width
    // Tool tabs clamp to their own region. A conversation drop outside its
    // group must resolve to another workspace or cancel.
    const overSourceGroup = railHit?.workspace === tabWorkspace || railHit?.node.dataset.workspaceId === tabWorkspace
    canSortWithinGroup = overRail(y, rail) && (tabPanel !== undefined
      || (!workspaceTarget && (pointerInGroup || (options.workspaceAt !== undefined && overSourceGroup))))
    // Pointerup can report a new coordinate between frames. Inside the group,
    // land in the gap the neighbors already opened and animate from the visible position.
    if (phase === 'release' && canSortWithinGroup && destination !== from) return
    const pointerLeft = contentX - grabFraction * source.width
    let left = source.left
    if (options.workspaceAt) {
      // The same tab follows the pointer across group headings and gaps.
      left = clamp(pointerLeft, list.scrollLeft, list.scrollLeft + Math.max(0, viewportWidth - source.width))
    } else if (canSortWithinGroup) {
      left = clamp(pointerLeft, first.landing, last.landing)
    }
    item.style.transform = `translateX(${left - source.left}px)`

    // Compare with the original slots, never with a moving neighbor's visual box.
    // Crossing halfway to the next landing position makes room for the dragged tab.
    let next = from
    if (canSortWithinGroup) {
      next = 0
      const margin = Math.min(8, source.width / 8)
      while (next + 1 < slots.length) {
        let midpoint = (slots[next]!.landing + slots[next + 1]!.landing) / 2
        // Once a neighbor has yielded its slot, ignore small reversals at that boundary.
        if (destination <= next && next < from) midpoint += margin
        if (from <= next && next < destination) midpoint -= margin
        if (left <= midpoint) break
        next++
      }
    }
    let targetSlot = -1
    beforeId = undefined
    if (nextWorkspace) {
      const hovered = railHit?.workspace === nextWorkspace.id && railHit.sessionId ? railHit : undefined
      // The heading and the leading half of the first tab share one insertion slot.
      const anchor = hovered ?? siblings.find(s => s.workspace === nextWorkspace.id && s.sessionId)
      if (anchor) {
        targetSlot = anchor.index
        if (hovered) {
          // Once the gap opens, require a deliberate crossing to reverse the transition.
          const margin = Math.min(8, hovered.width / 8)
          let midpoint = hovered.left + hovered.width / 2
          if (sameWorkspace && insertion === targetSlot) midpoint += margin
          if (sameWorkspace && insertion === targetSlot + 1) midpoint -= margin
          if (contentX > midpoint) targetSlot++
        }
        const following = siblings[targetSlot]
        beforeId = following?.workspace === nextWorkspace.id ? following.sessionId ?? null : null
      }
    }
    if (next === destination && targetSlot === insertion) return
    destination = next
    insertion = targetSlot
    if (targetSlot >= 0) {
      for (const [i, { node }] of siblings.entries()) {
        if (node === item) continue
        const shift = i > sourceIndex && i < targetSlot ? -tabStep : i >= targetSlot && i < sourceIndex ? tabStep : 0
        node.style.transform = shift ? `translateX(${shift}px)` : ''
      }
      return
    }
    for (const sibling of siblings) {
      if (!isPeer(sibling)) sibling.node.style.removeProperty('transform')
    }
    for (let i = 0; i < group.length; i++) {
      if (i === from) continue
      let shift = 0
      if (i > from && i <= next) shift = source.left - slots[from + 1]!.left
      if (i < from && i >= next) shift = source.left + source.width - slots[from - 1]!.left - slots[from - 1]!.width
      group[i]!.node.style.transform = shift ? `translateX(${shift}px)` : ''
    }
  }

  // Escape can precede the real pointerup by several seconds. Ignore the click
  // belonging to that gesture only; a fresh press or a keyboard click is independent.
  function guardClick(): void {
    const guard = { capture: true, signal: clickGuard.signal }
    document.addEventListener('click', click => {
      if (!click.detail || click.button !== 0 || !(click.target instanceof Node) || !list.contains(click.target)) return
      if ('pointerId' in click && click.pointerId !== pointer) return
      click.preventDefault()
      click.stopImmediatePropagation()
      clickGuard.abort()
    }, guard)
    document.addEventListener('pointerdown', () => clickGuard.abort(), { ...guard, once: true })
  }

  function begin(): boolean {
    guardClick()
    options.onStart()
    if (!sameList()) {
      finish(false)
      return false
    }
    const rail = list.getBoundingClientRect()
    viewportWidth = list.clientWidth
    maxScroll = Math.max(0, list.scrollWidth - viewportWidth)
    for (const sibling of siblings) {
      const rect = sibling.node.getBoundingClientRect()
      sibling.left = rect.left - rail.left + list.scrollLeft
      sibling.width = rect.width
      const workspaceId = sibling.node.dataset.workspaceId
      if (workspaceId) workspaceHeaders.set(workspaceId, sibling.node)
    }
    const sourceWidth = siblings[sourceIndex]!.width
    tabStep = sourceWidth + (parseFloat(getComputedStyle(list).getPropertyValue('--tabs-gap')) || 0)
    slots = group.map(({ left, width }, index) => ({
      left, width, landing: index > from ? left + width - sourceWidth : left,
    }))
    grabbing = true
    list.dataset.reordering = ''
    item.dataset.dragging = ''
    previousTime = performance.now()
    try { item.setPointerCapture(pointer) } catch {
      // The OS may have cancelled the pointer while the host was updating.
      finish(false, false)
      return false
    }
    resize.observe(list)
    for (const { node } of siblings) resize.observe(node)
    return true
  }

  function clearPreview(): void {
    if (previewCleared) return
    previewCleared = true
    delete list.dataset.reordering
    for (const { node } of siblings) {
      if (node !== item) node.style.removeProperty('transform')
    }
  }

  function releaseHold(): void {
    if (!holding) return
    holding = false
    clearPreview()
    delete item.dataset.dragging
    item.style.removeProperty('transform')
  }

  function finish(commit: boolean, animate = true): void {
    if (finished) return
    finished = true
    listeners.abort()
    structure.disconnect()
    resize.disconnect()
    cancelAnimationFrame(frame)
    if (item.hasPointerCapture(pointer)) item.releasePointerCapture(pointer)
    if (!grabbing) return
    const settle = animate && list.isConnected && !matchMedia('(prefers-reduced-motion: reduce)').matches
    const before = settle ? siblings.map(({ node }) => node.getBoundingClientRect().left) : []
    try {
      if (commit && sameList()) {
        if (workspaceTarget && options.onWorkspaceCommit) {
          const transfer = options.onWorkspaceCommit(workspaceTarget.id, item.getBoundingClientRect().left, beforeId, clearPreview)
          // Keep the source under the pointer until the host replaces the session.
          holding = true
          void transfer.then(releaseHold, releaseHold)
        } else if (canSortWithinGroup && group.length > 1) options.onCommit(destination)
      }
    } finally {
      workspaceTarget?.element.removeAttribute('data-dsh-tab-workspace-drop')
      if (!holding) {
        clearPreview()
        delete item.dataset.dragging
        item.style.removeProperty('transform')
      }
      // FLIP from the actual on-screen positions, including interrupted neighbor transitions.
      const after = settle && !holding ? siblings.map(({ node }) => node.getBoundingClientRect().left) : []
      for (let i = 0; i < after.length; i++) {
        const delta = before[i]! - after[i]!
        const node = siblings[i]!.node
        if (!node.isConnected || node.parentElement !== list) continue
        const animation = animateTabLanding(node, delta, node === item)
        if (animation) animations.push(animation)
      }
    }
  }

  const structure = new MutationObserver(() => { if (!sameList()) finish(false, false) })
  const resize = new ResizeObserver(() => {
    if (list.clientWidth !== viewportWidth
      || siblings.some(({ node, width }) => node.getBoundingClientRect().width !== width)) finish(false, false)
  })
  for (const { node } of siblings) {
    structure.observe(node, { attributes: true, attributeFilter: ['data-tab-workspace', 'data-tab-panel'] })
  }
  for (let ancestor: Element | null = list; ancestor; ancestor = ancestor.parentElement) {
    structure.observe(ancestor, { childList: true })
  }
  window.addEventListener('pointermove', move => {
    if (move.pointerId !== pointer) return
    if (!(move.buttons & 1)) return finish(false)
    x = move.clientX
    y = move.clientY
    if (!grabbing) {
      const horizontal = Math.abs(x - startX)
      const vertical = Math.abs(y - startY)
      const moved = options.workspaceAt
        ? Math.max(horizontal, vertical) >= 5
        : horizontal >= 5 && horizontal >= vertical && overRail(y)
      if (!moved || !begin()) return
    }
    move.preventDefault()
    schedule()
  }, capture)
  window.addEventListener('pointerup', up => {
    if (up.pointerId !== pointer || up.button !== 0) return
    if (grabbing) {
      if (!options.workspaceAt && !overRail(up.clientY)) return finish(false)
      const now = performance.now()
      if (frame) {
        // The last pointermove may have reached another slot before its scheduled frame.
        cancelAnimationFrame(frame)
        update(now, 'lastMove')
        if (finished) return
      }
      x = up.clientX
      y = up.clientY
      update(now, 'release')
    }
    finish(grabbing)
  }, capture)
  window.addEventListener('pointercancel', cancel => { if (cancel.pointerId === pointer) finish(false) }, capture)
  window.addEventListener('lostpointercapture', lost => {
    if (lost.pointerId === pointer && (lost.target === item || lost.target === document)) finish(false)
  }, capture)
  window.addEventListener('blur', () => finish(false), { signal: listeners.signal })
  document.addEventListener('visibilitychange', () => { if (document.hidden) finish(false) }, capture)
  document.addEventListener('keydown', key => {
    if (key.key !== 'Escape') return
    if (grabbing) {
      key.preventDefault()
      key.stopImmediatePropagation()
    }
    finish(false)
  }, capture)
  list.addEventListener('scroll', schedule, { passive: true, signal: listeners.signal })

  return () => {
    finish(false, false)
    releaseHold()
    clickGuard.abort()
    for (const animation of animations) animation.cancel()
  }
}
