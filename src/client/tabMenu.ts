/** Bridges the tab strip to the 0.2 shared context menu, whose session items match the sidebar's. */

const SOURCE = 'dsh-tab-plugin'
const PIN_KEYS = ['menu.pinSession', 'menu.unpinSession'] as const

/** Pin and unpin labels in the active language. An untranslated key is left out. */
export function workspacePinLabels(translate: (key: string) => string): readonly string[] {
  return PIN_KEYS.flatMap(key => {
    const label = translate(key)
    return label === key ? [] : [label]
  })
}

interface RowChild {
  readonly tagName: string
  readonly textContent: string | null
  querySelector(selector: string): unknown
}

/** Visible label of one menu row, skipping its icon and shortcut keycaps. */
export function menuRowLabel(button: { readonly children: Iterable<RowChild> }): string {
  for (const child of button.children) {
    if (child.tagName !== 'SPAN') continue
    if (child.querySelector('svg, kbd')) continue
    const text = child.textContent?.trim()
    if (text) return text
  }
  return ''
}

/** Hide the host's pin actions and keep keyboard focus on a usable menu item. */
export function concealSessionPin(menu: Element, labels: readonly string[]): void {
  if (!labels.length) return
  const focused = menu.ownerDocument.activeElement
  let moveFocus = false
  for (const button of menu.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')) {
    if (!labels.includes(menuRowLabel(button))) continue
    if (button === focused) moveFocus = true
    // The observer also receives our own reflected attribute writes.
    const row = button.parentElement
    if (row && row.getAttribute('role') !== 'menu' && !row.hidden) row.hidden = true
    if (!button.disabled) button.disabled = true
  }
  if (moveFocus) {
    menu.querySelector<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true })
  }
}

/**
 * The shared popup cannot drop another plugin's item, and action ids never reach the DOM.
 * Hide pin by the label the host rendered. The body observer lives only while a tab menu is
 * the active popup: the menu mounts a moment later, and a later render replaces its node.
 */
function watchSessionPin(labels: () => readonly string[]): () => void {
  if (typeof document === 'undefined' || document.body === null) return () => {}
  let current: Element | undefined
  let rows: MutationObserver | undefined
  let frame = 0
  const apply = (): void => {
    const menu = document.querySelector('[role="menu"][data-context-menu]')
    if (menu !== current) {
      rows?.disconnect()
      rows = undefined
      current = menu ?? undefined
      if (menu) {
        // React clears `disabled` on its own render. Re-apply before the next key press.
        rows = new MutationObserver(apply)
        rows.observe(menu, { attributes: true, subtree: true, attributeFilter: ['disabled', 'hidden'] })
      }
    }
    if (menu) concealSessionPin(menu, labels())
  }
  // Once the popup is mounted, streaming tokens only schedule one pass per frame.
  // A missing or replaced popup is handled in this turn, before paint.
  const schedule = (): void => {
    if (!current?.isConnected) {
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      apply()
      return
    }
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      apply()
    })
  }
  apply()
  const structure = new MutationObserver(schedule)
  structure.observe(document.body, { childList: true, subtree: true })
  return () => {
    if (frame) cancelAnimationFrame(frame)
    structure.disconnect()
    rows?.disconnect()
  }
}

interface TabFork {
  translate(key: string): string
  allowed(sessionId: string): boolean
  create(sessionId: string): Promise<string>
  open(sessionId: string, forkedFrom?: string): void
  isArchived(sessionId: string): boolean
}

/** The host owns the menu row and its permissions. Only a tab-originated activation opens the result. */
function listenForTabFork(
  sourceId: string, fork: TabFork, menus: HostContextMenus, lifetime: AbortSignal,
): () => void {
  if (typeof document === 'undefined') return () => {}
  const opener = document.activeElement
  const select = (event: MouseEvent): void => {
    const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button[role="menuitem"]') : null
    const menu = button?.closest('[role="menu"]')
    if (!button || !menu?.hasAttribute('data-context-menu') || button.disabled
      || button.getAttribute('aria-disabled') === 'true' || button.closest('[hidden], [inert]')) return
    const label = fork.translate('menu.fork')
    if (menuRowLabel(button) !== label || !fork.allowed(sourceId)) return
    // The host omits action IDs from the DOM. Leave ambiguous or extension-owned rows to their owners.
    const candidates = [...menu.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')].filter(row => {
      if (menuRowLabel(row) !== label || row.hasAttribute('aria-haspopup') || row.closest('[data-slot="contextMenu.content"]')) return false
      const icon = row.querySelector('[data-slot="contextMenu.icon"]')
      if (!icon?.querySelector('svg[data-icon="dsw-icon-branch-outline-regular"]')) return false
      const owner = icon.getAttribute('data-plugin') // Older renderers omit the owner attribute.
      return owner === null || owner === '@deepseek-ai/dsh-client-ui-workspace'
    })
    if (candidates.length !== 1 || candidates[0] !== button) return
    // Pointer and keyboard selection both dispatch click. The native action would fork a second time.
    event.preventDefault()
    event.stopPropagation()
    menus.close()
    if (opener instanceof HTMLElement && opener.isConnected && menu.contains(document.activeElement)) {
      opener.focus({ preventScroll: true })
    }
    void openFork()
  }
  async function openFork(): Promise<void> {
    try {
      // onCreated can fire before title or workspace attachment succeeds. Wait for the final child ID.
      const childId = await fork.create(sourceId)
      if (!lifetime.aborted) fork.open(childId, sourceId)
    } catch (error) {
      if (lifetime.aborted) return
      const reason = error as { rpcError?: { code?: string } } | null
      if (reason?.rpcError?.code === 'session/migration-required') {
        menus.notify(fork.translate('toast.forkRequiresOpen'), false, {
          label: fork.translate('toast.openForkSource'),
          run: () => {
            if (lifetime.aborted) return
            if (fork.isArchived(sourceId)) menus.notify(fork.translate('toast.archivedNotOpenable'))
            else fork.open(sourceId)
          },
        })
      } else {
        menus.notify(fork.translate('shortcut.forkFailed'))
      }
    }
  }
  document.addEventListener('click', select, true)
  return () => document.removeEventListener('click', select, true)
}

export interface TabMenuAction {
  readonly id: string
  readonly label: string
  readonly disabled?: boolean
  readonly separatorBefore?: boolean
  readonly run: () => void
}

interface SessionTarget {
  readonly sessionId: string
  readonly displayTitle: string
  readonly source?: string
}

interface TabMenuProvider {
  readonly source: { getSnapshot(): unknown, subscribe(notify: () => void): () => void }
  resolve(sessionId: string): readonly TabMenuAction[]
}

/** The subset of the 0.2 `contextMenus` service used here. */
export interface HostContextMenus {
  readonly active?: {
    getSnapshot(): { readonly kind: string, readonly value: { readonly source?: string, readonly sessionId?: string } } | null
    subscribe(notify: () => void): () => void
  }
  register(contribution: {
    readonly id: string
    readonly target: 'session'
    readonly order: number
    observe(target: SessionTarget): readonly TabMenuProvider['source'][]
    resolve(target: SessionTarget): readonly (TabMenuAction & { readonly afterContent: boolean })[]
  }): () => void
  open(target: { readonly kind: 'session', readonly value: SessionTarget }, point: { readonly x: number, readonly y: number }): void
  close(): void
  notify(text: string, success?: boolean, action?: { label: string, run(): void }): void
}

export interface TabMenuOptions {
  fork?: TabFork
  /** Current host labels for pin and unpin. An untranslated key is ignored. */
  pinLabels?: () => readonly string[]
  /** Replaces menu observation in tests. */
  watchPin?: (labels: () => readonly string[]) => () => void
}

export interface TabMenuBridge {
  /** Open the shared menu for a tab. Returns false when the host has none. */
  open(sessionId: string, displayTitle: string, point: { readonly x: number, readonly y: number }): boolean
  /** Supply the strip's actions and the source that updates them while a menu is open. */
  provide(provider: TabMenuProvider | undefined): void
  /** Attach the host service for its lifetime. */
  attach(host: HostContextMenus): () => void
}

export function createTabMenuBridge(options?: TabMenuOptions): TabMenuBridge {
  let host: HostContextMenus | undefined
  let provider: TabMenuProvider | undefined
  return {
    open(sessionId, displayTitle, point) {
      if (!host) return false
      host.open({ kind: 'session', value: { sessionId, displayTitle, source: SOURCE } }, point)
      return true
    },
    provide(next) { provider = next },
    attach(service) {
      host = service
      const lifetime = new AbortController()
      // The sidebar opens the same target kind without the marker, so it gets no tab items.
      const unregister = service.register({
        id: 'dsh-tab-plugin.tabs', target: 'session', order: 10_000,
        observe: target => target.source === SOURCE && provider ? [provider.source] : [],
        resolve: target => target.source === SOURCE && provider
          ? provider.resolve(target.sessionId).map(action => ({ ...action, afterContent: true }))
          : [],
      })
      let stopWatch = (): void => {}
      const follow = (): void => {
        stopWatch()
        stopWatch = () => {}
        const current = service.active?.getSnapshot()
        if (current?.kind !== 'session' || current.value.source !== SOURCE) return
        const stopPin = options?.pinLabels && (options.watchPin ?? watchSessionPin)(options.pinLabels)
        const stopFork = options?.fork && current.value.sessionId
          ? listenForTabFork(current.value.sessionId, options.fork, service, lifetime.signal) : undefined
        stopWatch = () => { stopPin?.(); stopFork?.() }
      }
      const unsubscribe = service.active?.subscribe(follow) ?? (() => {})
      follow()
      return () => {
        lifetime.abort()
        stopWatch()
        unsubscribe()
        unregister()
        if (host === service) host = undefined
      }
    },
  }
}
