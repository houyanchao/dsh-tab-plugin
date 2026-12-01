import assert from 'node:assert/strict'
import test from 'node:test'
import { createUpdateChecker } from '../src/updateCheck.ts'

const packageName = 'dsh-tab-plugin'
const registryUrl = 'https://registry.npmjs.org/' + packageName
const day = 24 * 60 * 60 * 1000
const publishedAt = Date.parse('2026-11-30T00:00:00Z')

function registry(latestVersion, historyVersion = latestVersion) {
  const calls = []
  return {
    calls,
    async fetch(url, request) {
      calls.push(url)
      assert.equal(request.credentials, 'omit')
      assert.equal(request.redirect, 'error')
      assert.ok(request.signal instanceof AbortSignal)
      return url.endsWith('/latest')
        ? Response.json({ name: packageName, version: latestVersion })
        : Response.json({
          name: packageName,
          'dist-tags': { latest: historyVersion },
          time: { [historyVersion]: new Date(publishedAt).toISOString() },
        })
    },
  }
}

test('shares the npm lookup and rechecks at the 24-hour release boundary', async () => {
  const { calls, fetch } = registry('1.10.0')
  let time = publishedAt + day - 1
  const check = createUpdateChecker({ currentVersion: '1.9.0', fetch, now: () => time })
  const [first, next] = await Promise.all([check(), check()])
  assert.equal(first, next)
  assert.deepEqual(first, { status: 'release_pending', currentVersion: '1.9.0', latestVersion: '1.10.0' })
  assert.equal(await check(), first)
  assert.deepEqual(calls, [registryUrl + '/latest', registryUrl])

  time += 1
  const update = await check()
  assert.deepEqual(update, { status: 'update_available', currentVersion: '1.9.0', latestVersion: '1.10.0' })
  assert.equal(await check(), update)
  assert.equal(calls.length, 4)
})

test('orders numeric prereleases and ignores SemVer build metadata', async () => {
  const cases = [
    ['1.1.1-preview.9', '1.1.1-preview.10', 'update_available', 2],
    ['1.1.1-preview.10', '1.1.1', 'update_available', 2],
    ['1.1.1', '1.1.1-preview.10', 'up_to_date', 1],
    ['1.1.1+local', '1.1.1+release', 'up_to_date', 1],
    ['1.1.1', '1.1.2-preview.01', 'unreachable', 1],
  ]
  for (const [currentVersion, latestVersion, expected, requests] of cases) {
    const { calls, fetch } = registry(latestVersion)
    const check = createUpdateChecker({ currentVersion, fetch, now: () => publishedAt + day })
    assert.equal((await check()).status, expected, currentVersion + ' vs ' + latestVersion)
    assert.equal(calls.length, requests)
  }
})

test('does not report an update if npm changes latest between the two lookups', async () => {
  const { fetch } = registry('1.2.0', '1.3.0')
  const check = createUpdateChecker({ currentVersion: '1.1.1', fetch, now: () => publishedAt + day })
  assert.deepEqual(await check(), { status: 'unreachable', currentVersion: '1.1.1' })
})

test('distinguishes a missing npm package from a failed or oversized response', async () => {
  const options = { currentVersion: '1.1.1' }
  const unpublished = createUpdateChecker({ ...options, fetch: async () => new Response(null, { status: 404 }) })
  const failed = createUpdateChecker({ ...options, fetch: async () => { throw new Error('offline') } })
  const oversized = createUpdateChecker({ ...options, fetch: async () => new Response('x'.repeat(256 * 1024 + 1)) })
  assert.equal((await unpublished()).status, 'unpublished')
  assert.equal((await failed()).status, 'unreachable')
  assert.equal((await oversized()).status, 'unreachable')
})
