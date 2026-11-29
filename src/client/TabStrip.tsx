import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { StateDot } from '@deepseek-ai/dsh-client-ui-primitives'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type { PropsRuntime, Translate } from '@deepseek-ai/dsh-client-ui-slots'
import type { TabController } from './controller.ts'
import type { TabKey } from './locales.ts'
import { TabSurface } from './TabSurface.tsx'
import { startTabPointerDrag } from './tabDrag.ts'
import { WorkspaceFilter } from './WorkspaceFilter.tsx'
import css from './tabs.module.css'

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
    seat.className = css.mount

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
  t: Translate<TabKey>
}

export function TabStrip({ controller, t, usePanelInfo }: TabStripProps) {
  const panelId = usePanelInfo(panel => panel.activePanelId)
  useLayoutEffect(() => { controller.observePanel(panelId) }, [controller, panelId])
  const mount = useTabMount()
  const { tabs, activeId, creating, scope, workspaces, hasUngrouped, createWorkspaceName }
    = useSyncExternalStore(controller.subscribe, controller.getSnapshot)
  const scroller = useRef<HTMLDivElement>(null)
  const createButton = useRef<HTMLButtonElement>(null)
  const tabButtons = useRef(new Map<string, HTMLButtonElement>())
  // An empty string means the add button. Session ids are always nonempty.
  const pendingFocus = useRef<string | null>(null)
  const widthAtClose = useRef<number | null>(null)
  const stopDrag = useRef<(() => void) | undefined>(undefined)
  const [error, setError] = useState<TabKey | null>(null)

  useLayoutEffect(() => () => { stopDrag.current?.() }, [mount])

  const releaseWidth = (): void => {
    widthAtClose.current = null
    scroller.current?.style.removeProperty('--tabs-close-width')
  }

  useLayoutEffect(() => {
    stopDrag.current?.()
    stopDrag.current = undefined
    pendingFocus.current = null
    releaseWidth()
    if (scroller.current) scroller.current.scrollLeft = 0
  }, [scope])

  useEffect(() => {
    if (!error) return
    const timer = window.setTimeout(() => setError(null), 5000)
    return () => window.clearTimeout(timer)
  }, [error])

  useLayoutEffect(() => {
    const list = scroller.current
    if (!mount || !list) return
    const reveal = (): void => {
      if (widthAtClose.current !== null && widthAtClose.current !== mount.clientWidth) releaseWidth()
      const item = activeId ? tabButtons.current.get(activeId)?.parentElement : null
      if (item && !list.hasAttribute('data-reordering')) revealTab(list, item)
      markOverflow(list)
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(list)
    observer.observe(mount)
    return () => observer.disconnect()
  }, [activeId, mount, scope])

  useEffect(() => {
    const list = scroller.current
    if (!list) return
    const measure = () => markOverflow(list)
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
    // The host can replace the main panel when the last tab closes. The portal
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
  }, [tabs, mount])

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
    if (mouse && tabs[index + 1] && item && mount && scroller.current) {
      scroller.current.style.setProperty('--tabs-close-width', item.getBoundingClientRect().width + 'px')
      widthAtClose.current = mount.clientWidth
    } else {
      releaseWidth()
    }
    // Closing a background tab must leave the caret in the draft being edited.
    if (tabs.length === 1 || item?.contains(document.activeElement)) {
      pendingFocus.current = (activeId !== id ? activeId : null)
        ?? tabs[index + 1]?.id ?? tabs[index - 1]?.id ?? ''
    }
    try { controller.close(id) } catch {
      releaseWidth()
      pendingFocus.current = null
      setError('error.close')
    }
  }

  const create = async (): Promise<void> => {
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
      if (to >= 0 && to < tabs.length) {
        const id = tabs[index]!.id
        pendingFocus.current = id
        controller.move(id, to)
      }
      return
    }
    if (event.shiftKey) return
    let target: number
    switch (event.key) {
      case 'ArrowLeft': target = (index + tabs.length - 1) % tabs.length; break
      case 'ArrowRight': target = (index + 1) % tabs.length; break
      case 'Home': target = 0; break
      case 'End': target = tabs.length - 1; break
      case 'Delete':
        event.preventDefault()
        event.stopPropagation()
        close(tabs[index]!.id, index)
        return
      default: return
    }
    event.preventDefault()
    event.stopPropagation()
    const id = tabs[target]!.id
    tabButtons.current.get(id)?.focus({ preventScroll: true })
    if (id !== activeId) pendingFocus.current = id
    open(id)
  }

  const startDrag = (event: ReactPointerEvent<HTMLButtonElement>, id: string): void => {
    const list = scroller.current
    const item = event.currentTarget.parentElement
    if (!list || !item || !event.isPrimary || event.button !== 0 || event.pointerType === 'touch') return
    stopDrag.current?.()
    stopDrag.current = startTabPointerDrag(event.nativeEvent, list, item, {
      onStart: releaseWidth,
      onCommit(toIndex) {
        if (!controller.getSnapshot().tabs.some(tab => tab.id === id)) return
        // The drop animation measures the new DOM order before the next paint.
        flushSync(() => {
          controller.move(id, toIndex)
          open(id)
        })
      },
    })
  }

  if (!mount) return null
  const focusable = tabs.some(tab => tab.id === activeId) ? activeId : tabs[0]?.id
  const createsUngrouped = scope === '' || (scope === null && hasUngrouped
    && tabs.some(tab => tab.id === activeId && tab.workspaceId === ''))
  const createTarget = createWorkspaceName ?? (createsUngrouped ? t('filter.ungrouped') : null)
  const createLabel = creating ? t('tab.creating') : createTarget ? t('tab.createIn', { name: createTarget }) : t('tab.create')
  const workspaceNames = new Map(workspaces.map(workspace => [workspace.id, workspace.name]))
  workspaceNames.set('', t('filter.ungrouped'))
  const firstOwner = new Map<string, string>()
  const ambiguous = new Set<string>()
  if (scope === null) {
    for (const tab of tabs) {
      const title = tab.title.trim() || t('tab.untitled')
      const previous = firstOwner.get(title)
      if (previous !== undefined && previous !== tab.workspaceId) ambiguous.add(title)
      else firstOwner.set(title, tab.workspaceId)
    }
  }
  return createPortal(
    <div className={css.strip} data-dsh-tab-plugin="strip" data-window-drag=""
      onPointerLeave={event => {
        if (event.pointerType === 'mouse' && !scroller.current?.hasAttribute('data-reordering')) releaseWidth()
      }}
      onKeyDownCapture={releaseWidth}
    >
      <WorkspaceFilter scope={scope} workspaces={workspaces} hasUngrouped={hasUngrouped} t={t}
        onChange={next => {
          setError(null)
          try { controller.setScope(next) } catch { setError('error.filter') }
        }}
      />
      <div ref={scroller} className={css.list} role="tablist" aria-label={t('tabs.label')}>
        {tabs.map((tab, index) => {
          const active = activeId === tab.id
          const title = tab.title.trim() || t('tab.untitled')
          const workspaceName = workspaceNames.get(tab.workspaceId)
          const qualifier = ambiguous.has(title) ? workspaceName : undefined
          const accessibleTitle = qualifier ? `${title} · ${qualifier}` : title
          const closeLabel = `${t('tab.close')} · ${accessibleTitle}`
          const label = tab.running ? `${accessibleTitle} · ${t('tab.running')}` : accessibleTitle
          const tooltip = scope === null && workspaceName && !qualifier ? `${label} · ${workspaceName}` : label
          return (
            <div className={css.item} role="presentation" key={tab.id}
              data-active={active || undefined} data-running={tab.running || undefined}
              onMouseDown={event => { if (event.button === 1) event.preventDefault() }}
              onAuxClick={event => {
                if (event.button !== 1) return
                event.preventDefault()
                event.stopPropagation()
                close(tab.id, index, isMouseClick(event))
              }}
            >
              {active && <TabSurface />}
              <button
                ref={node => { if (node) tabButtons.current.set(tab.id, node); else tabButtons.current.delete(tab.id) }}
                className={css.tab} type="button" role="tab" aria-selected={active}
                data-dsh-tab-plugin="tab" data-session-id={tab.id}
                tabIndex={tab.id === focusable ? 0 : -1} title={tooltip} aria-label={label}
                aria-posinset={index + 1} aria-setsize={tabs.length}
                aria-keyshortcuts="Delete Control+ArrowLeft Control+ArrowRight Control+Shift+PageUp Control+Shift+PageDown"
                onPointerDown={event => startDrag(event, tab.id)}
                onClick={() => open(tab.id)} onKeyDown={e => navigate(e, index)}
              >
                <span className={css.title}>{title}</span>
                {qualifier && <span className={css.qualifier}>{qualifier}</span>}
                {tab.running && <StateDot className={css.status} state="ongoing" size={10} />}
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
        })}
      </div>
      <button
        ref={createButton} className={css.add} type="button" disabled={creating}
        aria-label={createLabel} title={createLabel} data-dsh-tab-plugin="new" onClick={() => { void create() }}
      >
        <svg aria-hidden="true" viewBox="0 0 16 16"><path d="M8 2.5v11M2.5 8h11" /></svg>
      </button>
      {error && <span className={css.error} role="alert">{t(error)}</span>}
    </div>,
    mount,
  )
}
