import type { Context } from '@deepseek-ai/cordis'
import { createUpdateChecker } from './updateCheck.ts'
import { PACKAGE_NAME, UPDATE_ROUTE } from './updateStatus.ts'

export const name = PACKAGE_NAME

interface HostConnection {
  fetch?: {
    register(route: {
      path: string, methods: ['GET'], requestBody: 'buffered', fetch: () => Promise<Response>
    }): () => void | Promise<void>
  }
}

export function apply(ctx: Context): void {
  ctx.inject(['connection'], scope => {
    const routeRegistry = (scope.get('connection') as HostConnection | undefined)?.fetch
    if (typeof routeRegistry?.register !== 'function') return
    scope.effect(() => {
      const lifetime = new AbortController()
      const check = createUpdateChecker({ signal: lifetime.signal })
      const removeRoute = routeRegistry.register({
        path: UPDATE_ROUTE,
        methods: ['GET'],
        requestBody: 'buffered',
        async fetch() {
          return Response.json(await check(), { headers: { 'cache-control': 'no-store' } })
        },
      })
      return () => {
        lifetime.abort()
        return removeRoute()
      }
    }, 'dsh-tab-plugin: update route')
  })
}
