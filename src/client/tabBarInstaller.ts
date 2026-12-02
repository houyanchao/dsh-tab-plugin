import type { Context } from '@deepseek-ai/cordis'

declare module '@deepseek-ai/cordis' {
  interface Events {
    'connection/reset'(): void
  }
}

export const TAB_BAR_PACKAGE = 'dsh-tab-bar'

const npmRegistry = 'https://registry.npmjs.org/'
const publishedVersion = /^\d+\.\d+\.\d+(?:-[\da-z-]+(?:\.[\da-z-]+)*)?(?:\+[\da-z-]+(?:\.[\da-z-]+)*)?$/i

interface InstallState {
  readonly inventory: 'unavailable' | 'loading' | 'ready' | 'failed'
  readonly installed: boolean
  readonly enabled: boolean | null
  readonly pending: boolean
  readonly error: { message?: string, problem?: string } | null
}

export interface TabBarInstaller {
  getSnapshot(): InstallState
  subscribe(listener: () => void): () => void
  refresh(): Promise<void>
  install(): Promise<void>
}

type Reply<T> = { ok: true, value: T } | { ok: false, error: { message: string } }
type Inspection = { status: 'refused', problem: string, reason: string }
  | { status: 'accepted', registry: string | null, name?: string, version?: string, bundle: boolean | null }
interface Bundle {
  name: string
  installed: boolean
  enabled?: boolean
  availability: 'profile' | 'installation' | 'missing'
}
interface ChangeResult {
  application: 'applied' | 'restart-required' | 'overridden' | 'failed' | 'cancelled'
  error?: { diagnostic?: string, code: string }
}
interface InstallOptions {
  registry: string
  enabled: boolean
  expected: { name: string, version: string }
  requestId?: string
}
interface PluginRemote {
  pluginManager: {
    listBundles(): Promise<Reply<Bundle[]>>
    inspect(spec: string, options: { registry: string }): Promise<Reply<Inspection>>
    installBundle(spec: string, options: InstallOptions): Promise<Reply<ChangeResult>>
    waitForInstall(requestId: string): Promise<Reply<ChangeResult | null>>
  }
  $on(event: 'plugin-manager/changed', listener: () => void): () => void
}

function rpcValue<T>(reply: Reply<T>): T {
  if (!reply.ok) throw new Error(reply.error.message)
  return reply.value
}

// Uses the same inspection and install flow as dsh-use-chatgpt, for one package.
export function createTabBarInstaller(ctx: Context): TabBarInstaller {
  const initial: InstallState = { inventory: 'unavailable', installed: false, enabled: null, pending: false, error: null }
  const listeners = new Set<() => void>()
  let state = initial
  let connection: { manager: PluginRemote['pluginManager'] } | undefined
  let revision = 0

  function update(changes: Partial<InstallState>): void {
    state = { ...state, ...changes }
    for (const listener of listeners) listener()
  }

  async function refresh(): Promise<void> {
    if (!connection) return
    const current = ++revision
    if (state.inventory === 'failed') update({ inventory: 'loading' })
    try {
      const bundles = rpcValue(await connection.manager.listBundles())
      if (current !== revision) return
      const bundle = bundles.find(bundle => bundle.name === TAB_BAR_PACKAGE)
      const installed = !!bundle && (bundle.installed
        || bundle.availability === 'profile' || bundle.availability === 'installation')
      update({ inventory: 'ready', installed, enabled: bundle?.enabled ?? null, error: installed ? null : state.error })
    } catch {
      if (current === revision) update({ inventory: 'failed' })
    }
  }

  ctx.inject(['remote', 'remote.pluginManager'], scope => {
    scope.effect(() => {
      const remote = scope.get('remote') as unknown as PluginRemote
      // A reconnected profile may reuse the same remote proxy.
      const active = { manager: remote.pluginManager }
      connection = active
      const recheck = (): void => { if (listeners.size) void refresh() }
      const unsubscribe = remote.$on('plugin-manager/changed', recheck)
      const reset = scope.on('connection/reset', recheck)
      globalThis.window?.addEventListener('focus', recheck)
      update({ ...initial, inventory: 'loading' })
      recheck()
      return () => {
        unsubscribe()
        reset()
        globalThis.window?.removeEventListener('focus', recheck)
        if (connection === active) {
          connection = undefined
          revision++
          update(initial)
        }
      }
    }, 'dsh-tab-plugin: recommended plugin inventory')
  })

  async function install(): Promise<void> {
    if (!connection || state.inventory !== 'ready' || state.pending || state.installed) return
    const active = connection
    const { manager } = active
    update({ pending: true, error: null })
    try {
      const info = rpcValue(await manager.inspect(TAB_BAR_PACKAGE, { registry: npmRegistry }))
      if (active !== connection) return
      if (info.status !== 'accepted') {
        update({ error: { message: info.reason, problem: info.problem } })
        return
      }
      if (info.registry !== npmRegistry || info.name !== TAB_BAR_PACKAGE || info.bundle !== true
        || typeof info.version !== 'string' || !publishedVersion.test(info.version)) throw new Error()

      const requestId = globalThis.crypto?.randomUUID?.()
      const options: InstallOptions = {
        registry: npmRegistry,
        enabled: true,
        expected: { name: TAB_BAR_PACKAGE, version: info.version },
        ...(requestId && { requestId }),
      }
      let result: ChangeResult | null
      try {
        result = rpcValue(await manager.installBundle(TAB_BAR_PACKAGE + '@' + info.version, options))
      } catch (error) {
        // A lost reply can leave the install running. Join the same request.
        if (!requestId || active !== connection) throw error
        result = rpcValue(await manager.waitForInstall(requestId))
        if (!result) throw error
      }
      if (!['applied', 'restart-required', 'overridden'].includes(result.application)) {
        throw new Error(result.error?.diagnostic || result.error?.code)
      }
    } catch (error) {
      if (active === connection) update({ error: { message: error instanceof Error ? error.message : undefined } })
    } finally {
      if (active === connection) {
        await refresh()
        if (active === connection) update({ pending: false })
      }
    }
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener)
      if (listeners.size === 1) void refresh()
      return () => { listeners.delete(listener) }
    },
    refresh,
    install,
  }
}
