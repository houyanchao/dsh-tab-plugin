import { useId, useRef, useSyncExternalStore, type DOMAttributes, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots'
import type { TabKey } from './locales.ts'
import { TAB_BAR_PACKAGE, type TabBarInstaller } from './tabBarInstaller.ts'
import css from './about.module.css'
import tabs from './tabs.module.css'

function isBackdrop({ currentTarget, target, clientX, clientY }: MouseEvent<HTMLDialogElement>) {
  if (target !== currentTarget) return false
  const { left, right, top, bottom } = currentTarget.getBoundingClientRect()
  return clientX < left || clientX >= right || clientY < top || clientY >= bottom
}

function installLabel({ inventory, installed, pending }: ReturnType<TabBarInstaller['getSnapshot']>): TabKey {
  if (pending) return 'about.pluginInstalling'
  if (inventory === 'loading') return 'about.pluginChecking'
  if (inventory === 'failed') return 'about.pluginRetry'
  return installed ? 'about.pluginInstalled' : 'about.pluginInstall'
}

function MaintenanceNotice({ t, descriptionId, installer }: {
  t: Translate<TabKey>, descriptionId: string, installer: TabBarInstaller,
}) {
  const state = useSyncExternalStore(installer.subscribe, installer.getSnapshot)
  const { inventory, installed, pending, error } = state
  const canInstall = inventory !== 'unavailable'
  const name = TAB_BAR_PACKAGE
  return <div className={css.content}>
    <time className={css.date} dateTime="2026-12-02">{t('about.noticeDate')}</time>
    <p id={descriptionId} className={css.intro}>{t('about.description', { name })}</p>
    {(!canInstall || inventory === 'failed' || error) && <p>{t('about.manualInstall', { name })}</p>}
    {canInstall && <div className={css.actions} aria-live="polite">
      <button type="button" className={css.primary}
        disabled={pending || inventory === 'loading' || (inventory === 'ready' && installed)}
        onClick={() => { void (inventory === 'failed' ? installer.refresh() : installer.install()) }}
      >{t(installLabel(state), { name })}</button>
    </div>}
    {inventory === 'failed' && <p className={css.error} role="alert">{t('about.pluginInventoryError')}</p>}
    {error && <p className={css.error} role="alert">
      {error.problem === 'not-found' ? t('about.pluginNotFound', { name }) : t('about.pluginInstallError')}
      {error.problem !== 'not-found' && error.message && ` ${error.message}`}
    </p>}
  </div>
}

export function AboutButton({ t, hint, hideHint, installer }: {
  t: Translate<TabKey>, hint: DOMAttributes<HTMLButtonElement>, hideHint: () => void, installer: TabBarInstaller,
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
          <h2 id={title}>{t('about.title')}</h2>
          <button className={css.close} type="button" aria-label={t('about.close')} title={t('about.close')}
            onClick={() => dialog.current?.close()}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8" /></svg>
          </button>
        </header>
        <div className={css.scrollArea} ref={scrollArea}>
          <MaintenanceNotice t={t} descriptionId={description} installer={installer} />
        </div>
      </dialog>,
      document.body,
    )}
  </>
}
