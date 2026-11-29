import { useEffect, useRef, useState } from 'react'
import { Menu, type MenuEntry } from '@deepseek-ai/dsh-client-ui-primitives'
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots'
import type { TabSnapshot } from './controller.ts'
import type { TabKey } from './locales.ts'
import css from './tabs.module.css'

interface WorkspaceFilterProps extends Pick<TabSnapshot, 'scope' | 'workspaces' | 'hasUngrouped'> {
  t: Translate<TabKey>
  onChange(scope: string | null): void
}

const optionId = (scope: string | null) => scope === null ? 'all' : 'workspace:' + scope

export function WorkspaceFilter({ scope, workspaces, hasUngrouped, t, onChange }: WorkspaceFilterProps) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const selectedLabel = useRef<HTMLSpanElement>(null)
  useEffect(() => { setOpen(false) }, [scope])
  useEffect(() => {
    if (!open) return
    // DSH 0.1 measures its portal while hidden. Focus the chosen row after
    // placement, using our label ref rather than looking up a global popup.
    const frame = requestAnimationFrame(() => {
      selectedLabel.current?.closest<HTMLButtonElement>('button[role="menuitem"]')?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [open])

  const all = t('filter.all')
  const ungrouped = t('filter.ungrouped')
  const name = scope === null ? all : workspaces.find(workspace => workspace.id === scope)?.name ?? ungrouped
  const label = t('filter.label', { name })
  const option = (value: string | null, title: string, path?: string): MenuEntry => ({
    id: optionId(value),
    label: <span ref={value === scope ? selectedLabel : undefined} aria-current={value === scope || undefined} title={path}>{title}</span>,
  })
  const items: MenuEntry[] = [
    option(null, all),
    { type: 'separator', id: 'separator' },
    ...workspaces.map(workspace => option(workspace.id, workspace.name, workspace.path)),
  ]
  if (hasUngrouped || scope === '') items.push(option('', ungrouped))

  return <span className={css.filter} onKeyDownCapture={event => {
    // The native popup is portaled at the end of the document. Resume normal
    // Tab order from its trigger when leaving the menu in either direction.
    if (open && event.key === 'Tab') {
      trigger.current?.focus({ preventScroll: true })
      setOpen(false)
    }
  }}>
    <Menu
      open={open} portal dense autoFocus
      items={items} selectedId={optionId(scope)}
      onClose={() => setOpen(false)}
      onSelect={id => {
        setOpen(false)
        onChange(id === optionId(null) ? null : id.slice('workspace:'.length))
        requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
      }}
      anchor={<button
        ref={trigger} className={css.filterButton} type="button"
        data-filtered={scope !== null || undefined}
        data-dsh-tab-plugin="workspace-filter" aria-haspopup="menu" aria-expanded={open}
        aria-label={label} title={label}
        onClick={() => setOpen(value => !value)}
        onKeyDown={event => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault()
            event.stopPropagation()
            setOpen(true)
          }
        }}
      >
        <svg className={css.filterIcon} aria-hidden="true" viewBox="0 0 16 16">
          <path d="M2 3h12L9.4 8.4v3.7l-2.8 1.3v-5Z" />
        </svg>
        <span className={css.filterName}>{name}</span>
        <svg className={css.chevron} aria-hidden="true" viewBox="0 0 12 12"><path d="m3 4.75 3 3 3-3" /></svg>
      </button>}
    />
  </span>
}
