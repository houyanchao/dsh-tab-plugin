import type { Context } from '@deepseek-ai/cordis'
import { createElement } from 'react'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { createTabController, EMPTY_PANEL_ID } from './controller.ts'
import { EmptyPanel } from './EmptyPanel.tsx'
import { TabStrip } from './TabStrip.tsx'
import { WorkspaceLabel } from './WorkspaceLabel.tsx'
import { NS, en, zh, type TabKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    'dsh-tab-plugin': TabKey
  }
}

export const inject = ['slots', 'locale', 'sessions', 'workspaces', 'uiWorkspace', 'layout']

export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-tab-plugin: locale')
  ctx.slots.inject('main', () => {
    // Register the panel before the controller restores a saved empty view.
    const removeEmptyPanel = ctx.slots.register({ name: 'main', key: EMPTY_PANEL_ID, locale: NS },
      ({ t }) => createElement(EmptyPanel, { t, controller }))
    const controller = createTabController(ctx)
    const removeWorkspaceLabel = ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
      name: 'conversation.session.header.actions', id: 'dsh-tab-plugin-workspace', order: -20,
      locale: NS, inject: () => ({ controller }),
    }, WorkspaceLabel))
    const removeTabStrip = ctx.slots.inject('shell.overlay', () => ctx.slots.register({
      name: 'shell.overlay', id: 'dsh-tab-plugin', locale: NS, inject: () => ({ controller }),
    }, TabStrip))
    return () => {
      removeTabStrip()
      removeWorkspaceLabel()
      controller.dispose()
      removeEmptyPanel()
    }
  })
}
