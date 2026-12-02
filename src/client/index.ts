import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { createTabController, EMPTY_PANEL_ID, type SessionStatusSource } from './controller.ts'
import { EmptyPanel } from './EmptyPanel.tsx'
import { createTabMenuBridge, workspacePinLabels, type HostContextMenus } from './tabMenu.ts'
import { TabStrip } from './TabStrip.tsx'
import { createTabBarInstaller, type TabBarInstaller } from './tabBarInstaller.ts'
import { watchLegacyTabs } from './legacyTabs.ts'
import { createNavigationTabs } from './navigationTabs.tsx'
import { monitorPluginUpdates } from './updates.ts'
import { WorkspaceLabel } from './WorkspaceLabel.tsx'
import { NS, en, zh, type TabKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    'dsh-tab-plugin': TabKey
  }
}

export const inject = ['slots', 'locale', 'sessions', 'workspaces', 'uiWorkspace', 'layout']

export function apply(ctx: Context): void {
  const installer = createTabBarInstaller(ctx)
  watchLegacyTabs(ctx, installer, scope => mountLegacyTabs(scope, installer))
}

function mountLegacyTabs(ctx: Context, installer: TabBarInstaller): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-tab-plugin: locale')
  const navigation = createNavigationTabs(ctx)
  const updates = monitorPluginUpdates(ctx)
  ctx.slots.inject('main', () => {
    // Register the panel before the controller restores a saved empty view.
    const removeEmptyPanel = ctx.slots.register({ name: 'main', key: EMPTY_PANEL_ID, locale: NS }, EmptyPanel)
    const controller = createTabController(ctx)
    const status = ctx.inject(['uiSession'], inner => {
      // Early 0.2 exposes the table directly. Later hosts manage it as a separate service.
      const follow = (owner: Context, source: SessionStatusSource): void => {
        owner.effect(() => controller.followStatus(source), 'dsh-tab-plugin: read state')
      }
      if ('sessionStatus' in inner.uiSession) {
        follow(inner, inner.uiSession.sessionStatus as SessionStatusSource)
      } else {
        inner.inject(['uiSession.sessionStatus'], scoped => {
          follow(scoped, scoped.get('uiSession.sessionStatus'))
        })
      }
    })
    // Without the shared menu (0.1), the strip falls back to its own two-item menu.
    const workspaceText = ctx.locale.bind('workspace')
    const menu = createTabMenuBridge({
      // Pin sorts a sidebar list. A tab has no pinned position, so that item stays off this menu.
      pinLabels: () => workspacePinLabels(workspaceText),
      fork: {
        translate: workspaceText,
        allowed: id => ctx.get('remoteAccess')?.source('session', id, 'session/fork').getSnapshot() === true,
        create: id => {
          // Shared-menu hosts return the new ID. The 0.1 development types predate this overload.
          const workspace = ctx.get('uiWorkspace') as {
            forkSession(id: string, onCreated: (childId: string) => void, options: { allowMigration: false }): Promise<string>
          }
          return workspace.forkSession(id, childId => {
            ctx.get('productAnalytics')?.track('branch_session_click', {
              session_id: childId, parent_session_id: id, click_position: 'sidebar',
            })
          }, { allowMigration: false })
        },
        open: controller.open,
        isArchived: id => ctx.workspaces.list.getSnapshot().archivedSessionIds.some(archived => archived === id),
      },
    })
    const sharedMenu = ctx.inject(['contextMenus'], inner => {
      const { contextMenus } = inner as unknown as { contextMenus: HostContextMenus }
      inner.effect(() => menu.attach(contextMenus), 'dsh-tab-plugin: tab menu')
    })
    const removeWorkspaceLabel = ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
      name: 'conversation.session.header.actions', id: 'dsh-tab-plugin-workspace', order: -20,
      locale: NS, inject: () => ({ controller }),
    }, WorkspaceLabel))
    const removeTabStrip = ctx.slots.inject('shell.overlay', () => ctx.slots.register({
      name: 'shell.overlay', id: 'dsh-tab-plugin', locale: NS, inject: () => ({ controller, menu, installer, updates, navigation }),
    }, TabStrip))
    return () => {
      removeTabStrip()
      removeWorkspaceLabel()
      void sharedMenu.dispose()
      void status.dispose()
      controller.dispose()
      removeEmptyPanel()
    }
  })
}
