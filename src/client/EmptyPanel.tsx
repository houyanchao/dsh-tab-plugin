import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import css from './empty.module.css'

export function EmptyPanel({ t }: PropsLocale<'dsh-tab-plugin'>) {
  return <div data-dsh-tab-plugin-empty="" className={css.panel}>
    <div className={css.content}>
      <h2 className={css.title}>{t('empty.title')}</h2>
      <p className={css.hint}>{t('empty.hint')}</p>
    </div>
  </div>
}
