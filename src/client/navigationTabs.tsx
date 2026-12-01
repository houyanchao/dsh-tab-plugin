import { useLayoutEffect, useRef } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots'
import css from './tabs.module.css'

const panelSlot = 'sidebar.panellist'
const storageKey = 'dsh-tab-plugin.navigation.v1'

export interface NavigationTab {
  readonly id: MainPanelId
  readonly title: string
}

export interface NavigationTabs {
  getSnapshot(): readonly NavigationTab[]
  subscribe(listener: () => void): () => void
  observe(id: MainPanelId | null): void
  select(id: MainPanelId | null): void
  move(id: MainPanelId, target: MainPanelId): void
  remove(id: MainPanelId): void
}

function readOpenPanels(): string[] {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null')
    if (Array.isArray(saved)) return [...new Set(saved.filter((id): id is string => typeof id === 'string' && id !== ''))]
  } catch { /* Window storage is optional. */ }
  return []
}

export function createNavigationTabs(ctx: Context): NavigationTabs {
  let openPanels = readOpenPanels()
  let observed: MainPanelId | null = null
  let snapshot: readonly NavigationTab[] = []
  const listeners = new Set<() => void>()

  function save(ids: string[]): void {
    openPanels = ids
    try { sessionStorage.setItem(storageKey, JSON.stringify(ids)) } catch { /* Keep the in-memory tabs. */ }
  }

  function sync(): void {
    const mainKeys = new Set(ctx.slots.entriesOfSlot('main').map(entry => entry.options.key))
    const sidebarPanels = new Map<string, NavigationTab>()
    for (const { options } of ctx.slots.entriesOfSlot(panelSlot)) {
      if (options.id && mainKeys.has(options.id)) {
        sidebarPanels.set(options.id, { id: options.id as MainPanelId, title: resolveSlotLabel(options.label) || options.id })
      }
    }
    if (observed && sidebarPanels.has(observed) && !openPanels.includes(observed)) save([...openPanels, observed])

    const next = openPanels.flatMap(id => sidebarPanels.get(id) ?? [])
    if (snapshot.length === next.length && snapshot.every((tab, index) => tab.id === next[index].id && tab.title === next[index].title)) return
    snapshot = next
    for (const listener of listeners) listener()
  }

  ctx.effect(() => ctx.slots.subscribe(panelSlot, sync), 'dsh-tab-plugin: navigation entries')
  ctx.effect(() => ctx.slots.subscribe('main', sync), 'dsh-tab-plugin: navigation pages')
  ctx.effect(() => ctx.locale.subscribe(sync), 'dsh-tab-plugin: navigation labels')
  sync()

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    observe(id) {
      if (observed === id) return
      observed = id
      sync()
    },
    select(id) { ctx.layout.selectPanel(id) },
    move(id, target) {
      const order = snapshot.map(tab => tab.id)
      const from = order.indexOf(id)
      const to = order.indexOf(target)
      if (from < 0 || to < 0 || from === to) return
      const visible = new Set<string>(order)
      order.splice(from, 1)
      order.splice(to, 0, id)
      // Keep the saved positions of panels that are temporarily unavailable.
      let index = 0
      save(openPanels.map(open => visible.has(open) ? order[index++]! : open))
      sync()
    },
    remove(id) {
      if (observed === id) observed = null
      save(openPanels.filter(open => open !== id))
      sync()
    },
  }
}

export function NavigationIcon({ title, active }: { title: string, active: boolean }) {
  const icon = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const target = icon.current
    const sidebar = document.querySelector('[data-slot="sidebar"]')
    if (!target || !sidebar) return
    target.replaceChildren()

    // The sidebar owns the icon slot. Copy its rendered glyph without rendering the slot a second time.
    const copy = (): boolean => {
      const glyphs = [...sidebar.querySelectorAll<SVGSVGElement>('[data-slot="sidebar.panellist"] svg')]
        .filter(svg => svg.closest('button')?.getAttribute('aria-label') === title)
      const glyph = active ? glyphs.find(svg => svg.closest('button')?.getAttribute('aria-current') === 'page') ?? glyphs[0] : glyphs[0]
      if (!glyph) return false
      const clone = glyph.cloneNode(true) as SVGSVGElement
      clone.removeAttribute('id')
      for (const element of clone.querySelectorAll('[id]')) element.removeAttribute('id')
      target.replaceChildren(clone)
      return true
    }

    if (copy()) return
    const observer = new MutationObserver(() => {
      if (copy()) observer.disconnect()
    })
    observer.observe(sidebar, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-label'] })
    return () => observer.disconnect()
  }, [title, active])

  return <span className={css.navigationIcon} aria-hidden="true" data-dsh-tab-plugin="navigation-icon">
    <span className={css.navigationIconSeat} ref={icon} />
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="2.5" y="3.5" width="11" height="9" rx="1.5" /><path d="M2.5 6.5h11" />
    </svg>
  </span>
}
