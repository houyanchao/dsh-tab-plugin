export const NS = 'dsh-tab-plugin'

export const zh = {
  'tabs.label': '会话标签页',
  'empty.title': '没有打开的会话',
  'empty.hint': '从左侧栏打开已有会话或新建会话。',
  'workspace.ungrouped': '未分组',
  'group.collapse': '收起「{name}」',
  'group.expand': '展开「{name}」（{count} 个标签页）',
  'group.tooltip': '工作区：{name}',
  'menu.closeRight': '关闭右侧所有标签',
  'menu.closeRightInGroup': '关闭右侧同组标签',
  'tab.untitled': '新会话页',
  'tab.running': '进行中',
  'tab.unread': '已完成，未查看',
  'tab.failed': '运行出错，未查看',
  'tab.close': '关闭标签页',
  'tab.create': '新建会话',
  'error.create': '未能新建会话，请重试。',
  'error.open': '未能打开会话，请重试。',
  'error.close': '未能关闭标签页，请重试。',
} as const

export type TabKey = keyof typeof zh

export const en: Record<TabKey, string> = {
  'tabs.label': 'Conversation tabs',
  'empty.title': 'No open conversations',
  'empty.hint': 'Open a conversation or start a new one from the sidebar.',
  'workspace.ungrouped': 'Ungrouped',
  'group.collapse': 'Collapse {name}',
  'group.expand': 'Expand {name} (tabs: {count})',
  'group.tooltip': 'Workspace: {name}',
  'menu.closeRight': 'Close all tabs to the right',
  'menu.closeRightInGroup': 'Close tabs to the right in this group',
  'tab.untitled': 'New conversation',
  'tab.running': 'In progress',
  'tab.unread': 'Finished, not viewed',
  'tab.failed': 'Run failed, not viewed',
  'tab.close': 'Close tab',
  'tab.create': 'New conversation',
  'error.create': 'Could not start the conversation. Try again.',
  'error.open': 'Could not open the conversation. Try again.',
  'error.close': 'Could not close the tab. Try again.',
}
