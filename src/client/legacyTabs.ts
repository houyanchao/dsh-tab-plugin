import type { Context } from '@deepseek-ai/cordis'
import { TAB_BAR_PACKAGE, type TabBarInstaller } from './tabBarInstaller.ts'

export function watchLegacyTabs(ctx: Context, installer: TabBarInstaller, mount: (scope: Context) => void): void {
  let legacy: ReturnType<Context['plugin']> | undefined
  let stopping: Promise<void> | undefined
  let closed = false

  function reconcile(): void {
    if (closed) return
    const state = installer.getSnapshot()
    // A host without a bundle switch can still expose a running replacement via its slots.
    const replacementEnabled = state.enabled ?? (
      ctx.slots.entriesOfSlot('main').some(entry => entry.options.key === TAB_BAR_PACKAGE + '-empty')
      || ctx.slots.entriesOfSlot('shell.overlay').some(entry => entry.options.id === TAB_BAR_PACKAGE)
    )
    const pending = !legacy && state.inventory === 'loading' && state.enabled === null
    const allow = !pending && !replacementEnabled
    if (allow && !stopping) {
      legacy ??= ctx.plugin(mount)
    } else if (!allow && legacy) {
      const old = legacy
      legacy = undefined
      // Slot disposal is asynchronous. Let it finish before reusing the same IDs.
      stopping = Promise.resolve(old.dispose()).then(() => {
        stopping = undefined
        reconcile()
      })
    }
  }

  ctx.effect(() => installer.subscribe(reconcile), 'dsh-tab-plugin: replacement inventory')
  ctx.effect(() => ctx.slots.subscribe('main', reconcile), 'dsh-tab-plugin: replacement panel')
  ctx.effect(() => ctx.slots.subscribe('shell.overlay', reconcile), 'dsh-tab-plugin: replacement strip')
  ctx.effect(() => {
    // Let an already available plugin manager enter its initial inventory check.
    queueMicrotask(reconcile)
    return () => { closed = true; return stopping }
  }, 'dsh-tab-plugin: legacy tab lifetime')
}
