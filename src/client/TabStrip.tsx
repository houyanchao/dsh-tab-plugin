import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type DOMAttributes, type PointerEvent as ReactPointerEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { Menu, StateDot, type MenuItem } from '@deepseek-ai/dsh-client-ui-primitives'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type { PropsRuntime, Translate } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionTab, TabController, TabSnapshot } from './controller.ts'
import type { TabKey } from './locales.ts'
import { AboutButton } from './AboutDialog.tsx'
import type { TimelineInstaller } from './timelineInstaller.ts'
import { npmPluginUrl, type PluginUpdateStore } from './updates.ts'
import { TabSurface } from './TabSurface.tsx'
import { startTabPointerDrag } from './tabDrag.ts'
import type { TabMenuAction, TabMenuBridge } from './tabMenu.ts'
import { workspaceColor, workspaceInk, workspaceLine } from './workspaceColor.ts'
import css from './tabs.module.css'
import compactHeader from './compactHeader.module.css'

// Both host generations render a flex column with data-phase inside this slot,
// including on the empty conversation screen. Other main panels own different slots.
const panelSelector = '[data-slot="main.conversation"] > [data-phase], [data-dsh-tab-plugin-empty]'

function revealTab(list: HTMLElement, item: HTMLElement): void {
  const area = list.getBoundingClientRect()
  const tab = item.getBoundingClientRect()
  const padding = getComputedStyle(list)
  const left = area.left + parseFloat(padding.paddingLeft)
  const right = area.right - parseFloat(padding.paddingRight)
  if (tab.left < left) list.scrollLeft += tab.left - left
  else if (tab.right > right) list.scrollLeft += tab.right - right
}

function markOverflow(list: HTMLElement): void {
  list.toggleAttribute('data-overflow-start', list.scrollLeft > 1)
  list.toggleAttribute('data-overflow-end', list.scrollWidth - list.clientWidth - list.scrollLeft > 1)
}

function isMouseClick(event: MouseEvent): boolean {
  if (!event.detail) return false
  if ('pointerType' in event.nativeEvent) return event.nativeEvent.pointerType === 'mouse'
  return matchMedia('(hover: hover) and (pointer: fine)').matches
}

function useTabMount(): HTMLDivElement | null {
  const [mount, setMount] = useState<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    const seat = document.createElement('div')
    seat.dataset.dshTabPlugin = 'mount'
    seat.classList.add(css.mount, compactHeader.anchor)

    const locate = (): void => {
      if (seat.isConnected) return
      observer.disconnect()
      const panel = document.querySelector<HTMLElement>(panelSelector)
      if (panel) {
        panel.prepend(seat)
        // A session switch or a main-panel change can replace an ancestor. Avoid
        // observing streamed message mutations while the tab strip is mounted.
        for (let node: Element | null = panel; node; node = node.parentElement) {
          observer.observe(node, { childList: true })
        }
        setMount(seat)
      } else {
        setMount(null)
        observer.observe(document.body, { childList: true, subtree: true })
      }
    }
    const observer = new MutationObserver(locate)
    locate()
    return () => {
      observer.disconnect()
      seat.remove()
    }
  }, [])
  return mount
}

export interface TabStripProps extends Pick<PropsRuntime<'shell.overlay'>, 'usePanelInfo'> {
  controller: TabController
  menu: TabMenuBridge
  installer: TimelineInstaller
  updates: PluginUpdateStore
  t: Translate<TabKey>
}

export function TabStrip({ controller, menu, installer, updates, t, usePanelInfo }: TabStripProps) {
  const panelId = usePanelInfo(panel => panel.activePanelId)
  useLayoutEffect(() => { controller.observePanel(panelId) }, [controller, panelId])
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot)
  if (!snapshot.tabs.length) return null
  return <OpenTabStrip controller={controller} menu={menu} installer={installer} updates={updates} t={t} snapshot={snapshot} />
}

function OpenTabStrip({ controller, menu: menuBridge, installer, updates, t, snapshot }: Omit<TabStripProps, 'usePanelInfo'> & { snapshot: TabSnapshot }) {
  const mount = useTabMount()
  const availableVersion = useSyncExternalStore(updates.subscribe, updates.getSnapshot)
  const updateLabel = availableVersion ? t('update.details', { version: availableVersion }) : null
  const { tabs, activeId, workspaces, collapsedWorkspaceIds, workspaceColorSlots } = snapshot
  const collapsed = new Set(collapsedWorkspaceIds)
  const visibleTabs = tabs.filter(tab => tab.id === activeId || !collapsed.has(tab.workspaceId))
  const scroller = useRef<HTMLDivElement>(null)
  const createButton = useRef<HTMLButtonElement>(null)
  const rightActions = useRef<HTMLDivElement>(null)
  const tabButtons = useRef(new Map<string, HTMLButtonElement>())
  // An empty string means the add button. Session ids are always nonempty.
  const pendingFocus = useRef<string | null>(null)
  const widthAtClose = useRef<{ mount: number, actions: number } | null>(null)
  const stopDrag = useRef<(() => void) | undefined>(undefined)
  const strip = useRef<HTMLDivElement>(null)
  const errorNode = useRef<HTMLSpanElement>(null)
  const [error, setError] = useState<TabKey | null>(null)
  // The tab holding keyboard focus. Arrow keys move it without opening the session.
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const hintNode = useRef<HTMLSpanElement>(null)
  const hintTimer = useRef<number | undefined>(undefined)
  const [hint, setHint] = useState<{ readonly text: string, readonly anchor: HTMLElement } | null>(null)
  const [menu, setMenu] = useState<{ readonly tabId: string, readonly anchor: DOMRect, readonly returnFocus: Element | null } | null>(null)
  const menuAnchor = menu?.anchor
  const getMenuAnchor = useCallback(() => menuAnchor ?? null, [menuAnchor])

  useLayoutEffect(() => () => { stopDrag.current?.() }, [mount])

  const showHint = (anchor: HTMLElement, text: string, delay: number): void => {
    window.clearTimeout(hintTimer.current)
    hintTimer.current = window.setTimeout(() => setHint({ text, anchor }), delay)
  }
  const hideHint = (): void => {
    window.clearTimeout(hintTimer.current)
    setHint(null)
  }
  useEffect(() => () => window.clearTimeout(hintTimer.current), [])

  function hintProps(text: string): DOMAttributes<HTMLButtonElement> {
    return {
      onPointerEnter(event) {
        if (event.pointerType === 'mouse') showHint(event.currentTarget, text, 500)
      },
      onFocus(event) {
        if (event.currentTarget.matches(':focus-visible')) showHint(event.currentTarget, text, 0)
      },
      onPointerLeave: hideHint,
      onPointerDown: hideHint,
      onBlur: hideHint,
    }
  }

  // Centered below its anchor and kept 12px inside the viewport, like the host tooltip.
  useLayoutEffect(() => {
    const node = hintNode.current
    if (!node || !hint) return
    if (!hint.anchor.isConnected) {
      setHint(null)
      return
    }
    const anchor = hint.anchor.getBoundingClientRect()
    const margin = 12
    const width = node.offsetWidth
    const left = Math.max(margin, Math.min(anchor.left + (anchor.width - width) / 2, window.innerWidth - margin - width))
    node.style.left = `${Math.round(left)}px`
    node.style.top = `${Math.round(anchor.bottom + 8)}px`
  }, [hint])

  const releaseWidth = (): void => {
    widthAtClose.current = null
    scroller.current?.style.removeProperty('--tabs-close-width')
  }

  useEffect(() => {
    if (!error) return
    const timer = window.setTimeout(() => setError(null), 5000)
    return () => window.clearTimeout(timer)
  }, [error])

  // The message hangs from the strip's end, outside the panel it would otherwise sit under.
  useLayoutEffect(() => {
    const node = errorNode.current
    const anchor = strip.current?.getBoundingClientRect()
    if (!node || !anchor) return
    node.style.top = `${Math.round(anchor.bottom + 4)}px`
    node.style.right = `${Math.round(document.documentElement.clientWidth - anchor.right + 8)}px`
  }, [error])

  useLayoutEffect(() => {
    const list = scroller.current
    const actions = rightActions.current
    if (!mount || !list || !actions) return
    let frame = 0
    const reveal = (): void => {
      const width = widthAtClose.current
      if (width && (width.mount !== mount.clientWidth || width.actions !== actions.offsetWidth)) releaseWidth()
      if (list.hasAttribute('data-reordering')) {
        // Drag cleanup can run in another ResizeObserver callback for this same resize.
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(() => {
          if (!list.hasAttribute('data-reordering')) reveal()
        })
        return
      }
      const focusedTab = list.querySelector<HTMLElement>('[data-tab-workspace]:has(:focus-visible)')
      const item = focusedTab ?? (activeId ? tabButtons.current.get(activeId)?.parentElement : null)
      if (item) revealTab(list, item)
      markOverflow(list)
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(list)
    observer.observe(mount)
    observer.observe(actions)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [activeId, mount])

  useEffect(() => {
    const list = scroller.current
    if (!list) return
    const measure = () => {
      markOverflow(list)
      window.clearTimeout(hintTimer.current)
      setHint(null)
    }
    const wheel = (event: WheelEvent) => {
      if (list.hasAttribute('data-reordering')) return
      if (event.defaultPrevented || event.ctrlKey || event.shiftKey || event.metaKey || event.altKey || event.deltaX || !event.deltaY) return
      const step = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? list.clientWidth : 1
      const target = Math.max(0, Math.min(list.scrollWidth - list.clientWidth, list.scrollLeft + event.deltaY * step))
      if (Math.abs(target - list.scrollLeft) < 0.5) return
      event.preventDefault()
      list.scrollLeft = target
    }
    list.addEventListener('scroll', measure, { passive: true })
    list.addEventListener('wheel', wheel, { passive: false })
    return () => {
      list.removeEventListener('scroll', measure)
      list.removeEventListener('wheel', wheel)
    }
  }, [mount])

  useLayoutEffect(() => {
    if (scroller.current) markOverflow(scroller.current)
    if (pendingFocus.current === null || !mount) return
    // The host can replace the main panel when the active tab changes. The portal
    // seat is reattached by its MutationObserver before the next paint.
    const frame = requestAnimationFrame(() => {
      const id = pendingFocus.current
      pendingFocus.current = null
      if (id === null) return
      const button = tabButtons.current.get(id) ?? createButton.current
      button?.focus({ preventScroll: true })
      if (id && scroller.current && button?.parentElement) revealTab(scroller.current, button.parentElement)
    })
    return () => cancelAnimationFrame(frame)
  }, [tabs, activeId, collapsedWorkspaceIds, mount])

  const open = (id: string): void => {
    setError(null)
    if (controller.getSnapshot().activeId === id) return
    try { controller.open(id) } catch {
      pendingFocus.current = null
      setError('error.open')
    }
  }

  const close = (id: string, index: number, mouse = false): void => {
    setError(null)
    const item = tabButtons.current.get(id)?.parentElement
    // Keep the next close button beneath a stationary pointer until it leaves
    // the strip. Flex would otherwise expand the survivors after each close.
    if (mouse && visibleTabs[index + 1]?.workspaceId === visibleTabs[index]?.workspaceId && item && mount && scroller.current) {
      scroller.current.style.setProperty('--tabs-close-width', item.getBoundingClientRect().width + 'px')
      widthAtClose.current = { mount: mount.clientWidth, actions: rightActions.current?.offsetWidth ?? 0 }
    } else {
      releaseWidth()
    }
    // Closing a background tab must leave the caret in the draft being edited.
    const restoreFocus = item?.contains(document.activeElement) || visibleTabs.length === 1
    try {
      controller.close(id)
      if (restoreFocus) pendingFocus.current = controller.getSnapshot().activeId ?? ''
    } catch {
      releaseWidth()
      pendingFocus.current = null
      setError('error.close')
    }
  }

  useEffect(() => {
    if (menu && !tabs.some(tab => tab.id === menu.tabId)) setMenu(null)
  }, [menu, tabs])

  const openMenu = (event: MouseEvent<HTMLElement>, id: string, title: string): void => {
    event.preventDefault()
    hideHint()
    const native = event.nativeEvent
    const keyboard = 'pointerType' in native && native.pointerType === ''
    const anchor = keyboard ? event.currentTarget.getBoundingClientRect() : new DOMRect(event.clientX, event.clientY, 0, 0)
    if (menuBridge.open(id, title, { x: anchor.left, y: anchor.bottom })) return
    setMenu({ tabId: id, anchor, returnFocus: document.activeElement })
  }

  // Escape and a chosen item leave focus inside the closing menu; send it back.
  const dismissMenu = (): void => {
    if (!menu) return
    setMenu(null)
    const focused = document.activeElement
    if (focused && focused !== document.body && !focused.closest('[role="menu"]')) return
    const { returnFocus } = menu
    const target = returnFocus instanceof HTMLElement && returnFocus.isConnected && !strip.current?.contains(returnFocus)
      ? returnFocus : tabButtons.current.get(menu.tabId)
    target?.focus({ preventScroll: true })
  }

  const closeToRight = (id: string, sameGroup: boolean): void => {
    releaseWidth()
    setError(null)
    try { controller.closeToRight(id, sameGroup) } catch { setError('error.close') }
  }

  const tabMenuActions = (id: string): TabMenuAction[] => {
    const current = controller.getSnapshot().tabs
    const index = current.findIndex(tab => tab.id === id)
    const tab = current[index]
    if (!tab) return []
    const right = current.slice(index + 1)
    return [
      {
        id: 'close-right', label: t('menu.closeRight'), disabled: !right.length, separatorBefore: true,
        run: () => closeToRight(id, false),
      },
      {
        id: 'close-right-in-group', label: t('menu.closeRightInGroup'),
        disabled: !tab.workspaceId || !right.some(other => other.workspaceId === tab.workspaceId),
        run: () => closeToRight(id, true),
      },
    ]
  }
  useLayoutEffect(() => {
    menuBridge.provide({ source: controller, resolve: tabMenuActions })
    return () => menuBridge.provide(undefined)
  })

  const create = async (): Promise<void> => {
    hideHint()
    releaseWidth()
    setError(null)
    try { await controller.create() } catch { setError('error.create') }
  }

  const navigate = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    if (event.defaultPrevented || event.metaKey || event.altKey) return
    if (event.ctrlKey) {
      // Chrome exposes these moves when a tab has keyboard focus.
      const previous = event.shiftKey ? 'PageUp' : 'ArrowLeft'
      const next = event.shiftKey ? 'PageDown' : 'ArrowRight'
      if (event.key !== previous && event.key !== next) return
      event.preventDefault()
      event.stopPropagation()
      const to = index + (event.key === previous ? -1 : 1)
      const tab = visibleTabs[index]!
      const neighbor = visibleTabs[to]
      if (neighbor && neighbor.workspaceId === tab.workspaceId) {
        pendingFocus.current = tab.id
        controller.move(tab.id, tabs.indexOf(neighbor))
      }
      return
    }
    if (event.shiftKey) return
    let target: number
    switch (event.key) {
      case 'ArrowLeft': target = (index + visibleTabs.length - 1) % visibleTabs.length; break
      case 'ArrowRight': target = (index + 1) % visibleTabs.length; break
      case 'Home': target = 0; break
      case 'End': target = visibleTabs.length - 1; break
      case 'Delete':
        event.preventDefault()
        event.stopPropagation()
        close(visibleTabs[index]!.id, index)
        return
      default: return
    }
    event.preventDefault()
    event.stopPropagation()
    // Manual activation: Enter or Space opens the focused tab, so passing over
    // tabs does not load each session on the way.
    const button = tabButtons.current.get(visibleTabs[target]!.id)
    button?.focus({ preventScroll: true })
    if (button?.parentElement && scroller.current) revealTab(scroller.current, button.parentElement)
  }

  const startDrag = (event: ReactPointerEvent<HTMLButtonElement>, tab: SessionTab): void => {
    const list = scroller.current
    const item = event.currentTarget.parentElement
    if (!list || !item || !event.isPrimary || event.button !== 0 || event.pointerType === 'touch') return
    stopDrag.current?.()
    stopDrag.current = startTabPointerDrag(event.nativeEvent, list, item, {
      onStart: releaseWidth,
      onCommit(toIndex) {
        const current = controller.getSnapshot().tabs
        const target = current.filter(candidate => candidate.workspaceId === tab.workspaceId)[toIndex]
        if (!target) return
        // The drop animation measures the new DOM order before the next paint.
        flushSync(() => {
          controller.move(tab.id, current.indexOf(target))
          open(tab.id)
        })
      },
    })
  }

  if (!mount) return null
  const visibleIndices = new Map(visibleTabs.map((tab, index) => [tab.id, index]))
  const focusable = (focusedId !== null && visibleIndices.has(focusedId) ? focusedId : null)
    ?? activeId ?? visibleTabs[0]?.id
  const workspacesById = new Map(workspaces.map(workspace => [workspace.id, workspace]))
  const menuActions = menu ? tabMenuActions(menu.tabId) : []
  const menuItems: MenuItem[] | null = menuActions.length
    ? menuActions.map(({ id, label, disabled }) => ({ id, label, ...(disabled && { disabled }) }))
    : null
  const groups = new Map<string, SessionTab[]>()
  for (const tab of tabs) {
    const group = groups.get(tab.workspaceId)
    if (group) group.push(tab)
    else groups.set(tab.workspaceId, [tab])
  }

  function workspaceStyle(id: string): CSSProperties {
    const slot = workspaceColorSlots.get(id)
    if (slot === undefined) {
      return { '--workspace-color': 'var(--tabs-muted)', '--workspace-line': 'var(--tabs-muted)', '--workspace-ink': 'var(--tabs-page)' } as CSSProperties
    }
    return {
      '--workspace-color': workspaceColor(slot), '--workspace-line': workspaceLine(slot), '--workspace-ink': workspaceInk(slot),
    } as CSSProperties
  }

  function renderTab(tab: SessionTab, name: string, groupStyle?: CSSProperties) {
    const index = visibleIndices.get(tab.id)
    if (index === undefined) return null
    const active = activeId === tab.id
    const title = tab.title.trim() || t('tab.untitled')
    const accessibleTitle = `${title} · ${name}`
    const closeLabel = `${t('tab.close')} · ${accessibleTitle}`
    const state = tab.running ? t('tab.running') : tab.unread && t(tab.unread === 'failed' ? 'tab.failed' : 'tab.unread')
    const label = state ? `${accessibleTitle} · ${state}` : accessibleTitle
    return (
      <div className={css.item} role="presentation" key={tab.id} style={groupStyle}
        data-tab-workspace={tab.workspaceId}
        data-active={active || undefined} data-running={tab.running || undefined} data-unread={tab.unread}
        onMouseDown={event => { if (event.button === 1) event.preventDefault() }}
        onContextMenu={event => openMenu(event, tab.id, title)}
        onAuxClick={event => {
          if (event.button !== 1) return
          event.preventDefault()
          event.stopPropagation()
          close(tab.id, index, isMouseClick(event))
        }}
      >
        {active && <TabSurface grouped={Boolean(tab.workspaceId)} />}
        <button
          ref={node => { if (node) tabButtons.current.set(tab.id, node); else tabButtons.current.delete(tab.id) }}
          className={css.tab} type="button" role="tab" aria-selected={active}
          data-dsh-tab-plugin="tab" data-session-id={tab.id}
          tabIndex={tab.id === focusable ? 0 : -1} title={label} aria-label={label}
          aria-posinset={index + 1} aria-setsize={visibleTabs.length}
          aria-keyshortcuts="Delete Control+ArrowLeft Control+ArrowRight Control+Shift+PageUp Control+Shift+PageDown"
          onPointerDown={event => startDrag(event, tab)} onFocus={() => setFocusedId(tab.id)}
          onClick={() => open(tab.id)} onKeyDown={e => navigate(e, index)}
        >
          {tab.running ? (
            <svg className={css.status} viewBox="0 0 16 16" aria-hidden="true" data-dsh-tab-plugin="running">
              <circle className={css.statusTrack} cx="8" cy="8" r="6" />
              <circle className={css.statusArc} cx="8" cy="8" r="6" pathLength="100" />
            </svg>
          ) : (
            <svg className={css.conversationIcon} viewBox="0 0 16 16" aria-hidden="true" data-dsh-tab-plugin="conversation-icon">
              <path d="M4 3h8a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H6.5L3 13.5v-2.8a2 2 0 0 1-1-1.7V5a2 2 0 0 1 2-2Z" />
            </svg>
          )}
          <span className={css.tabCaption}>
            {tab.unread && <StateDot className={css.unread} state={tab.unread === 'failed' ? 'error' : 'done'} size={8} />}
            <span className={css.title}>{title}</span>
          </span>
        </button>
        <button
          className={css.close} type="button" title={closeLabel} aria-label={closeLabel}
          data-dsh-tab-plugin="close" data-session-id={tab.id} tabIndex={tab.id === focusable ? 0 : -1}
          onMouseDown={event => { if (event.button === 0) event.preventDefault() }}
          onClick={event => close(tab.id, index, isMouseClick(event))}
        >
          <svg aria-hidden="true" viewBox="0 0 16 16"><path d="m4.5 4.5 7 7m0-7-7 7" /></svg>
        </button>
      </div>
    )
  }

  return <>{createPortal(
    <div ref={strip} className={css.strip} data-dsh-tab-plugin="strip" data-window-drag=""
      style={tabs[0]?.workspaceId ? workspaceStyle(tabs[0].workspaceId) : undefined}
      onPointerLeave={event => {
        if (event.pointerType === 'mouse' && !scroller.current?.hasAttribute('data-reordering')) releaseWidth()
      }}
      onKeyDownCapture={releaseWidth}
    >
      <div ref={scroller} className={css.list} role="tablist" aria-label={t('tabs.label')}
        onBlur={event => {
          // Coming back into the strip lands on the selected tab again.
          if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setFocusedId(null)
        }}
      >
        {Array.from(groups, ([workspaceId, members]) => {
          if (!workspaceId) return <Fragment key={workspaceId}>{members.map(tab => renderTab(tab, t('workspace.ungrouped')))}</Fragment>
          const workspace = workspacesById.get(workspaceId)
          const name = workspace?.name ?? workspaceId
          const groupStyle = workspaceStyle(workspaceId)
          const isCollapsed = collapsed.has(workspaceId)
          const action = isCollapsed ? t('group.expand', { name, count: String(members.length) }) : t('group.collapse', { name })
          return <Fragment key={workspaceId}>
            <div className={css.groupControls} style={groupStyle} role="presentation" data-workspace-id={workspaceId}>
              <button className={css.groupHeader} type="button" data-dsh-tab-plugin="group"
                aria-expanded={!isCollapsed} aria-label={action}
                {...hintProps(t('group.tooltip', { name }))}
                onClick={() => { releaseWidth(); controller.toggleGroup(workspaceId) }}>
                <span className={css.groupName}>{name}</span>
                {isCollapsed && <span className={css.groupCount} data-group-count="">{members.length}</span>}
              </button>
            </div>
            {members.map(tab => renderTab(tab, name, groupStyle))}
          </Fragment>
        })}
      </div>
      <button
        ref={createButton} className={css.add} type="button"
        aria-label={t('tab.create')} data-dsh-tab-plugin="new" onClick={create}
        {...hintProps(t('tab.untitled'))}
      >
        <svg aria-hidden="true" viewBox="0 0 16 16"><path d="M8 2.5v11M2.5 8h11" /></svg>
      </button>
      <div ref={rightActions} className={css.rightActions}>
        {updateLabel && <a className={css.update} data-dsh-tab-plugin="update"
          href={npmPluginUrl} target="_blank" rel="noopener noreferrer"
          aria-label={updateLabel} title={updateLabel}
          onClick={event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            if (updates.openDetails()) event.preventDefault()
          }}>
          <svg aria-hidden="true" viewBox="0 0 16 16"><path d="M8 12.5v-9m-3.5 3.5L8 3.5 11.5 7" /></svg>
          <span className={css.updateText}>{t('update.available')}</span>
        </a>}
        <AboutButton t={t} hint={hintProps(t('about.open'))} hideHint={hideHint} installer={installer} />
      </div>
    </div>,
    mount,
  )}
  {error && createPortal(
    <span ref={errorNode} className={css.error} role="alert" data-dsh-tab-plugin="error">{t(error)}</span>,
    document.body,
  )}
  {hint && createPortal(
    <span ref={hintNode} className={css.hint} aria-hidden="true" data-dsh-tab-plugin="tooltip">{hint.text}</span>,
    document.body,
  )}
  {menuItems && createPortal(
    <div className={css.menuAnchor} data-dsh-tab-plugin="menu">
      <Menu open portal autoFocus dense anchor={null} items={menuItems} getAnchorRect={getMenuAnchor}
        onClose={dismissMenu}
        onSelect={id => {
          const action = menuActions.find(candidate => candidate.id === id)
          dismissMenu()
          action?.run()
        }}
      />
    </div>,
    document.body,
  )}
  </>
}
