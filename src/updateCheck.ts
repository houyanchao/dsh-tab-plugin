import manifest from '../package.json' with { type: 'json' }
import type { PluginUpdate } from './updateStatus.ts'

const packageUrl = 'https://registry.npmjs.org/' + manifest.name
const minimumReleaseAge = 24 * 60 * 60 * 1000
const queryTimeout = 5_000
const maxMetadataBytes = 256 * 1024
const maxPackageHistoryBytes = 8 * 1024 * 1024
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/
const numericIdentifier = /^\d+$/
const cacheTime: Record<PluginUpdate['status'], number> = {
  update_available: 6 * 60 * 60 * 1000,
  release_pending: 6 * 60 * 60 * 1000,
  up_to_date: 6 * 60 * 60 * 1000,
  latest_unstable: 6 * 60 * 60 * 1000,
  unpublished: 30 * 60 * 1000,
  unreachable: 5 * 60 * 1000,
}

function parseVersion(value: unknown) {
  if (typeof value !== 'string') return undefined
  const match = versionPattern.exec(value)
  if (match?.[0] !== value) return undefined
  const prerelease = match[4]?.split('.') ?? []
  if (prerelease.some(part => /^0\d+$/.test(part))) return undefined
  return { core: match.slice(1, 4), prerelease }
}

function compareIdentifiers(left: string, right: string): number {
  if (left === right) return 0
  const leftNumeric = numericIdentifier.test(left)
  const rightNumeric = numericIdentifier.test(right)
  if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1
  if (leftNumeric && left.length !== right.length) return left.length - right.length
  return left < right ? -1 : 1
}

type Version = NonNullable<ReturnType<typeof parseVersion>>

function isNewer(latest: Version, current: Version): boolean {
  for (let index = 0; index < latest.core.length; index += 1) {
    const precedence = compareIdentifiers(latest.core[index], current.core[index])
    if (precedence) return precedence > 0
  }
  if (!latest.prerelease.length) return current.prerelease.length > 0
  if (!current.prerelease.length) return false
  const sharedLength = Math.min(latest.prerelease.length, current.prerelease.length)
  for (let index = 0; index < sharedLength; index += 1) {
    const precedence = compareIdentifiers(latest.prerelease[index], current.prerelease[index])
    if (precedence) return precedence > 0
  }
  return latest.prerelease.length > current.prerelease.length
}

interface RegistryMetadata {
  name?: unknown
  version?: unknown
  'dist-tags'?: { latest?: unknown }
  time?: Record<string, unknown>
}

async function readMetadata(response: Response, maxBytes: number): Promise<RegistryMetadata> {
  const reader = response.body?.getReader()
  if (!reader) throw new Error('Registry metadata has no response body.')
  let bytes = 0
  let json = ''
  const decoder = new TextDecoder()
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > maxBytes) throw new Error('Registry metadata exceeded the request limit.')
      json += decoder.decode(value, { stream: true })
    }
    return JSON.parse(json + decoder.decode()) as RegistryMetadata
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

/** Match dsh-use-chatgpt's registry, SemVer, release delay and shared cache. */
export function createUpdateChecker({
  currentVersion = manifest.version,
  fetch: fetchRegistry = globalThis.fetch,
  now = Date.now,
  signal,
}: {
  currentVersion?: string, fetch?: typeof globalThis.fetch, now?: () => number, signal?: AbortSignal
} = {}): () => Promise<PluginUpdate> {
  const current = parseVersion(currentVersion)
  let cached: PluginUpdate | undefined
  let expiresAt = 0
  let pending: Promise<PluginUpdate> | undefined

  async function query(): Promise<PluginUpdate & { eligibleAt?: number }> {
    const unreachable = { status: 'unreachable', currentVersion } as const
    if (!current) return unreachable
    const timeout = AbortSignal.timeout(queryTimeout)
    try {
      const options: RequestInit = {
        headers: { accept: 'application/json' },
        credentials: 'omit',
        redirect: 'error',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      }
      const response = await fetchRegistry(packageUrl + '/latest', options)
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined)
        return response.status === 404 ? { status: 'unpublished', currentVersion } : unreachable
      }
      const { name, version: latestVersion } = await readMetadata(response, maxMetadataBytes)
      const latest = parseVersion(latestVersion)
      if (name !== manifest.name || typeof latestVersion !== 'string' || !latest) return unreachable
      if (!isNewer(latest, current)) return { status: 'up_to_date', currentVersion, latestVersion }

      const history = await fetchRegistry(packageUrl, options)
      if (!history.ok) {
        await history.body?.cancel().catch(() => undefined)
        return unreachable
      }
      const metadata = await readMetadata(history, maxPackageHistoryBytes)
      const latestTag = metadata?.['dist-tags']?.latest
      if (metadata?.name !== name || (latestTag !== undefined && latestTag !== latestVersion)) return unreachable
      const timestamp = metadata.time?.[latestVersion]
      const publishedAt = typeof timestamp === 'string' ? Date.parse(timestamp) : NaN
      if (!Number.isFinite(publishedAt)) return unreachable
      const eligibleAt = publishedAt + minimumReleaseAge
      if (now() < eligibleAt) return { status: 'release_pending', currentVersion, latestVersion, eligibleAt }
      return { status: 'update_available', currentVersion, latestVersion }
    } catch {
      return unreachable
    }
  }

  return async function checkUpdate() {
    if (cached && now() < expiresAt) return cached
    if (pending) return pending
    pending = query().then(({ eligibleAt, ...result }) => {
      cached = Object.freeze(result)
      expiresAt = Math.min(now() + cacheTime[result.status], eligibleAt ?? Infinity)
      return cached
    }).finally(() => { pending = undefined })
    return pending
  }
}
