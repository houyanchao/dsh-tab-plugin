import { useState, useSyncExternalStore } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { TabController } from './controller.ts'
import css from './empty.module.css'

export function EmptyPanel({ t, controller }: PropsLocale<'dsh-tab-plugin'> & { controller: TabController }) {
  const { scope, creating } = useSyncExternalStore(controller.subscribe, controller.getSnapshot)
  const [failedScope, setFailedScope] = useState<string | undefined>()
  async function create() {
    setFailedScope(undefined)
    try { await controller.create() } catch { if (scope !== null) setFailedScope(scope) }
  }
  return <div data-dsh-tab-plugin-empty="" className={css.panel}>
    <div className={css.content}>
      <h2 className={css.title}>{t(scope === null ? 'empty.title' : 'empty.filtered')}</h2>
      {scope === null ? <p className={css.hint}>{t('empty.hint')}</p> :
        <div className={css.actions}>
          <Button variant="outline" disabled={creating} onClick={() => void create()}>{t('empty.create')}</Button>
          {failedScope === scope && <span className={css.hint} role="alert">{t('error.create')}</span>}
        </div>}
    </div>
  </div>
}
