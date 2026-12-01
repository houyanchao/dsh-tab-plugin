import type { Context } from '@deepseek-ai/cordis'
import { PACKAGE_NAME, UPDATE_ROUTE, type PluginUpdate } from '../updateStatus.ts'

export const npmPluginUrl = 'https://www.npmjs.com/package/' + PACKAGE_NAME
const checkInterval = 5 * 60 * 1000
const startupRetryDelay = 750

async function readPluginUpdate(signal: AbortSignal): Promise<PluginUpdate | undefined> {
  try {
    const response = await fetch(UPDATE_ROUTE, {
      headers: { accept: 'application/json' },
      cache: 'no-store',
      signal,
    })
    if (!response.ok) return
    const { status, currentVersion, latestVersion } = await response.json()
    if (typeof currentVersion !== 'string') return
    switch (status) {
      case 'update_available':
      case 'release_pending':
      case 'up_to_date':
      case 'latest_unstable':
        if (typeof latestVersion === 'string') return { status, currentVersion, latestVersion }
        break
      case 'unpublished':
      case 'unreachable':
        return { status, currentVersion }
    }
  } catch {
    signal.throwIfAborted()
  }
}

function waitForStartupRetry(signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      window.clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, startupRetryDelay)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

export interface PluginUpdateStore {
  getSnapshot(): string | null
  subscribe(listener: () => void): () => void
  openDetails(): boolean
}

export function monitorPluginUpdates(ctx: Context): PluginUpdateStore {
  let availableVersion: string | null = null
  const listeners = new Set<() => void>()
  ctx.effect(() => {
    const lifetime = new AbortController()
    const { signal } = lifetime
    let checking = false
    async function check(retryClientFailure = false): Promise<void> {
      if (checking || signal.aborted) return
      checking = true
      try {
        let result = await readPluginUpdate(signal)
        if (!result && retryClientFailure) {
          await waitForStartupRetry(signal)
          result = await readPluginUpdate(signal)
        }
        if (signal.aborted) return
        const version = result?.status === 'update_available' ? result.latestVersion : null
        if (version === availableVersion) return
        availableVersion = version
        for (const listener of listeners) listener()
      } catch (error) {
        if (!signal.aborted) throw error
      } finally {
        checking = false
      }
    }
    const refresh = () => { void check() }
    const timer = window.setInterval(refresh, checkInterval)
    window.addEventListener('focus', refresh)
    void check(true)
    return () => {
      lifetime.abort()
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, 'dsh-tab-plugin: update checks')
  return {
    getSnapshot: () => availableVersion,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    openDetails() {
      try {
        const navigation = ctx.get('pluginNavigation') as { openBundle?: (name: string) => void } | undefined
        if (typeof navigation?.openBundle !== 'function') return false
        navigation.openBundle(PACKAGE_NAME)
        return true
      } catch {
        return false
      }
    },
  }
}
