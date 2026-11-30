interface TabDragOptions {
  onStart(): void
  /** Commit the new index among visible tabs in this workspace before measuring the landing position. */
  onCommit(toIndex: number): void
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max))

/** Start tracking one tab press. A tap or a touch gesture keeps its browser behavior. */
export function startTabPointerDrag(
  event: PointerEvent, list: HTMLElement, item: HTMLElement, options: TabDragOptions,
): () => void {
  if (!event.isPrimary || event.button !== 0 || !['mouse', 'pen'].includes(event.pointerType)
    || event.ctrlKey || item.parentElement !== list || item.dataset.tabWorkspace === undefined) return () => {}

  const siblings = Array.from(list.children, child => ({
    node: child as HTMLElement,
    workspace: (child as HTMLElement).dataset.tabWorkspace,
  }))
  const nodes = siblings.filter(sibling => sibling.workspace === item.dataset.tabWorkspace).map(sibling => sibling.node)
  if (nodes.length < 2) return () => {}
  const from = nodes.indexOf(item)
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
  let frame = 0
  let previousTime = 0
  let viewportWidth = 0
  let maxScroll = 0
  let siblingWidths: number[] = []
  let slots: { left: number; width: number; landing: number }[] = []
  let destination = from
  let overGroup = false

  const sameList = () => list.isConnected && list.children.length === siblings.length
    && siblings.every(({ node, workspace }, index) =>
      list.children[index] === node && node.dataset.tabWorkspace === workspace)
  const overRail = (clientY: number, rail = list.getBoundingClientRect()) =>
    clientY >= rail.top - 24 && clientY <= rail.bottom + 24

  function schedule(): void {
    if (!frame && grabbing && !finished) frame = requestAnimationFrame(update)
  }

  function update(time: number, scroll = true): void {
    frame = 0
    if (!sameList() || list.clientWidth !== viewportWidth) {
      finish(false)
      return
    }
    const rail = list.getBoundingClientRect()
    // Continue scrolling even when the pointer is held still at an edge.
    if (scroll && maxScroll && overRail(y, rail)) {
      const edge = Math.min(44, rail.width / 4)
      const strength = clamp((x - (rail.right - edge)) / edge, 0, 1)
        - clamp(((rail.left + edge) - x) / edge, 0, 1)
      const elapsed = clamp(time - previousTime, 1, 32)
      if (strength) {
        const distance = Math.sign(strength) * Math.max(1, strength ** 2 * elapsed * 0.85)
        const next = clamp(list.scrollLeft + distance, 0, maxScroll)
        if (Math.abs(next - list.scrollLeft) >= 0.5) {
          list.scrollLeft = next
          schedule()
        }
      }
    }
    previousTime = time
    const source = slots[from]!
    const first = slots[0]!
    const last = slots[slots.length - 1]!
    const contentX = x - rail.left + list.scrollLeft
    overGroup = x >= rail.left && x <= rail.right && overRail(y, rail)
      && contentX >= first.left && contentX < last.left + last.width
    const left = overGroup ? clamp(contentX - grabFraction * source.width, first.landing, last.landing) : source.left
    item.style.transform = `translateX(${left - source.left}px)`

    // Compare with the original slots, never with a moving neighbor's visual box.
    // Crossing halfway to the next landing position makes room for the dragged tab.
    let next = from
    if (overGroup) {
      next = 0
      while (next + 1 < slots.length && left > (slots[next]!.landing + slots[next + 1]!.landing) / 2) next++
    }
    if (next === destination) return
    destination = next
    for (let i = 0; i < nodes.length; i++) {
      if (i === from) continue
      let shift = 0
      if (i > from && i <= next) shift = source.left - slots[from + 1]!.left
      if (i < from && i >= next) shift = source.left + source.width - slots[from - 1]!.left - slots[from - 1]!.width
      nodes[i]!.style.transform = shift ? `translateX(${shift}px)` : ''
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
    siblingWidths = siblings.map(({ node }) => node.getBoundingClientRect().width)
    const width = item.getBoundingClientRect().width
    slots = nodes.map((node, index) => {
      const rect = node.getBoundingClientRect()
      const left = rect.left - rail.left + list.scrollLeft
      return { left, width: rect.width, landing: index > from ? left + rect.width - width : left }
    })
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
    const before = settle ? nodes.map(node => node.getBoundingClientRect().left) : []
    try {
      if (commit && overGroup && sameList()) options.onCommit(destination)
    } finally {
      delete list.dataset.reordering
      delete item.dataset.dragging
      for (const node of nodes) node.style.removeProperty('transform')
      // FLIP from the actual on-screen positions, including interrupted neighbor transitions.
      const after = settle ? nodes.map(node => node.getBoundingClientRect().left) : []
      for (let i = 0; i < after.length; i++) {
        const delta = before[i]! - after[i]!
        const node = nodes[i]!
        if (Math.abs(delta) < 0.5 || !node.isConnected || node.parentElement !== list) continue
        const animation = node.animate([{ transform: `translateX(${delta}px)` }, { transform: 'translateX(0)' }], {
          duration: 145, easing: 'cubic-bezier(.2,.75,.25,1)',
        })
        animations.push(animation)
        if (node === item) {
          item.dataset.settling = ''
          animation.onfinish = animation.oncancel = () => { delete item.dataset.settling }
        }
      }
    }
  }

  const structure = new MutationObserver(() => { if (!sameList()) finish(false, false) })
  const resize = new ResizeObserver(() => {
    if (list.clientWidth !== viewportWidth
      || siblings.some(({ node }, index) => node.getBoundingClientRect().width !== siblingWidths[index])) finish(false, false)
  })
  for (const { node } of siblings) structure.observe(node, { attributes: true, attributeFilter: ['data-tab-workspace'] })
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
      if (horizontal < 5 || horizontal < Math.abs(y - startY) || !overRail(y) || !begin()) return
    }
    move.preventDefault()
    schedule()
  }, capture)
  window.addEventListener('pointerup', up => {
    if (up.pointerId !== pointer || up.button !== 0) return
    if (grabbing) {
      if (!overRail(up.clientY)) return finish(false)
      x = up.clientX
      y = up.clientY
      cancelAnimationFrame(frame)
      update(performance.now(), false)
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
    clickGuard.abort()
    for (const animation of animations) animation.cancel()
  }
}
