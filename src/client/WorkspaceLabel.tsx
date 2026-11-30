import { useSyncExternalStore } from 'react'
import { ReferenceIcon } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { TabController } from './controller.ts'
import css from './workspaceLabel.module.css'

export function WorkspaceLabel({ sessionId, controller, t }: PropsLocale<'dsh-tab-plugin'> & {
  sessionId: string
  controller: TabController
}) {
  const { activeId, tabs, workspaces } = useSyncExternalStore(controller.subscribe, controller.getSnapshot)
  if (activeId !== sessionId) return null
  const tab = tabs.find(item => item.id === sessionId)
  if (!tab) return null
  const workspace = workspaces.find(item => item.id === tab.workspaceId)
  const name = workspace?.name ?? t('workspace.ungrouped')
  return <span className={css.label} title={workspace?.path || name} data-dsh-tab-plugin="workspace-label">
    <ReferenceIcon kind="folder" size={14} />
    <span>{name}</span>
  </span>
}
