import { useId, useRef, useSyncExternalStore, type DOMAttributes, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots'
import tabMark from '../../docs/tab-mark-index.png'
import type { TabKey } from './locales.ts'
import { TIMELINE_PACKAGE, type TimelineInstaller } from './timelineInstaller.ts'
import css from './about.module.css'
import tabs from './tabs.module.css'

const AUTHOR_URL = 'https://github.com/houyanchao/'
const REPOSITORY_PATH = 'houyanchao/dsh-tab-plugin'
const REPOSITORY = 'https://github.com/' + REPOSITORY_PATH
const TIMELINE_GUIDE = AUTHOR_URL + TIMELINE_PACKAGE + '#-安装'
const browserStores = [
  { label: 'Chrome', href: 'https://chromewebstore.google.com/detail/fgebdnlceacaiaeikopldglhffljjlhh' },
  { label: 'Edge', href: 'https://microsoftedge.microsoft.com/addons/detail/ekednjjojnhlajfobalaaihkibbdcbab' },
] as const

function ExternalArrow() {
  return <svg className={css.arrow} viewBox="0 0 16 16" aria-hidden="true">
    <path d="M4.5 11.5 11.5 4.5m-6 0h6v6" />
  </svg>
}

function isBackdrop({ currentTarget, target, clientX, clientY }: MouseEvent<HTMLDialogElement>) {
  if (target !== currentTarget) return false
  const { left, right, top, bottom } = currentTarget.getBoundingClientRect()
  return clientX < left || clientX >= right || clientY < top || clientY >= bottom
}

function installLabel({ inventory, installed, pending }: ReturnType<TimelineInstaller['getSnapshot']>): TabKey {
  if (pending) return 'about.pluginInstalling'
  if (inventory === 'loading') return 'about.pluginChecking'
  if (inventory === 'failed') return 'about.pluginRetry'
  return installed ? 'about.pluginInstalled' : 'about.pluginInstall'
}

function TimelineRecommendation({ t, installer }: { t: Translate<TabKey>, installer: TimelineInstaller }) {
  const state = useSyncExternalStore(installer.subscribe, installer.getSnapshot)
  const { inventory, installed, pending, error } = state
  const label = inventory === 'unavailable' ? t('about.pluginGuide') : t(installLabel(state))
  const actionLabel = t('about.pluginActionLabel', { name: TIMELINE_PACKAGE, action: label })

  return <li className={css.pluginRow}>
    <div>
      <strong>{TIMELINE_PACKAGE}</strong>
      <p>{t('about.timelineDescription')}</p>
    </div>
    <div className={css.pluginActions} aria-live="polite">
      {inventory === 'unavailable'
        ? <a className={css.pluginAction} href={TIMELINE_GUIDE} target="_blank" rel="noopener noreferrer" aria-label={actionLabel}>
          {label} <ExternalArrow />
        </a>
        : <button type="button" className={css.pluginAction} aria-label={actionLabel}
          disabled={inventory === 'loading' || pending || (inventory === 'ready' && installed)}
          onClick={() => { void (inventory === 'failed' ? installer.refresh() : installer.install()) }}
        >{label}</button>}
    </div>
    {inventory === 'failed' && <p className={css.installError} role="alert">{t('about.pluginInventoryError')}</p>}
    {error && <p className={css.installError} role="alert">
      {error.problem === 'not-found' ? t('about.pluginNotFound') : t('about.pluginInstallError')}{' '}
      {error.problem !== 'not-found' && error.message && <>{error.message}{' '}</>}
      <a href={TIMELINE_GUIDE} target="_blank" rel="noopener noreferrer">{t('about.pluginGuide')}</a>
    </p>}
  </li>
}

function AboutContent({ t, descriptionId, installer }: {
  t: Translate<TabKey>, descriptionId: string, installer: TimelineInstaller,
}) {
  const pluginsHeading = useId()
  return <div className={css.content}>
    <p className={css.intro} id={descriptionId}>{t('about.description')}</p>
    <section className={css.storage}>
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M10 2.5 16 5v4.25c0 3.5-2.25 6-6 8.25-3.75-2.25-6-4.75-6-8.25V5zM7.5 10l1.75 1.75 3.25-3.5" />
      </svg>
      <div>
        <h3>{t('about.storage')}</h3>
        <p>{t('about.storageDescription')}</p>
      </div>
    </section>
    <a className={css.repository} href={REPOSITORY} target="_blank" rel="noopener noreferrer">
      <svg className={css.repoIcon} viewBox="0 0 16 16" aria-hidden="true">
        <path fill="currentColor" stroke="none" d="M6.766 11.328c-2.063-.25-3.516-1.734-3.516-3.656 0-.781.281-1.625.75-2.188-.203-.515-.172-1.609.063-2.062.625-.078 1.468.25 1.968.703.594-.187 1.219-.281 1.985-.281.765 0 1.39.094 1.953.265.484-.437 1.344-.765 1.969-.687.218.422.25 1.515.046 2.047.5.593.766 1.39.766 2.203 0 1.922-1.453 3.375-3.547 3.64.531.344.89 1.094.89 1.954v1.625c0 .468.391.734.86.547C13.781 14.359 16 11.53 16 8.03 16 3.61 12.406 0 7.984 0 3.563 0 0 3.61 0 8.031a7.88 7.88 0 0 0 5.172 7.422c.422.156.828-.125.828-.547v-1.25c-.219.094-.5.156-.75.156-1.031 0-1.64-.562-2.078-1.609-.172-.422-.36-.672-.719-.719-.187-.015-.25-.093-.25-.187 0-.188.313-.328.625-.328.453 0 .844.281 1.25.86.313.452.64.655 1.031.655s.641-.14 1-.5c.266-.265.47-.5.657-.656" />
      </svg>
      <span className={css.repositoryText}>
        <span className={css.repositoryTitle}>{t('about.github')}</span>
        <span className={css.address}>{REPOSITORY_PATH}</span>
      </span>
      <ExternalArrow />
    </a>
    <section className={css.recommend} aria-labelledby={pluginsHeading}>
      <h3 id={pluginsHeading}>{t('about.authorPlugins')}</h3>
      <ul className={css.pluginList}>
        <TimelineRecommendation t={t} installer={installer} />
        <li className={css.pluginRow}>
          <div>
            <strong>timeline</strong>
            <p>{t('about.browserTimelineDescription')}</p>
          </div>
          <div className={css.pluginActions}>
            {browserStores.map(({ label, href }) => <a key={label} className={css.pluginAction} href={href}
              target="_blank" rel="noopener noreferrer" aria-label={t('about.pluginActionLabel', { name: 'timeline', action: label })}
            >
              {label} <ExternalArrow />
            </a>)}
          </div>
        </li>
      </ul>
    </section>
  </div>
}

export function AboutButton({ t, hint, hideHint, installer }: {
  t: Translate<TabKey>, hint: DOMAttributes<HTMLButtonElement>, hideHint: () => void, installer: TimelineInstaller,
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const scrollArea = useRef<HTMLDivElement>(null)
  const downOnBackdrop = useRef(false)
  const title = useId()
  const description = useId()

  return <>
    <button ref={trigger} className={tabs.about} type="button" data-dsh-tab-plugin="about"
      aria-label={t('about.open')} aria-haspopup="dialog"
      {...hint}
      onClick={() => {
        hideHint()
        dialog.current?.showModal()
        if (scrollArea.current) scrollArea.current.scrollTop = 0
      }}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="6" /><path d="M8 7.5v3" /><circle cx="8" cy="5.4" r=".15" />
      </svg>
    </button>
    {createPortal(
      <dialog ref={dialog} className={css.dialog} data-dsh-tab-plugin="about-dialog"
        aria-labelledby={title} aria-describedby={description}
        onClose={() => trigger.current?.focus({ preventScroll: true })}
        onPointerDown={event => { downOnBackdrop.current = isBackdrop(event) }}
        onPointerCancel={() => { downOnBackdrop.current = false }}
        onClick={event => {
          const dismiss = downOnBackdrop.current && isBackdrop(event)
          downOnBackdrop.current = false
          if (dismiss) event.currentTarget.close()
        }}
      >
        <header className={css.header}>
          <img className={css.mark} src={tabMark} alt="" width={40} height={40} />
          <h2 id={title}>{t('about.title')}</h2>
          <button className={css.close} type="button" aria-label={t('about.close')} title={t('about.close')}
            onClick={() => dialog.current?.close()}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8" /></svg>
          </button>
        </header>
        <div className={css.scrollArea} ref={scrollArea}>
          <AboutContent t={t} descriptionId={description} installer={installer} />
        </div>
      </dialog>,
      document.body,
    )}
  </>
}
