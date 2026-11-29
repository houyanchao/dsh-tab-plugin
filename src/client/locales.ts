export const NS = 'dsh-tab-plugin'

export const zh = {
  'tabs.label': '会话标签页',
  'empty.title': '没有打开的会话',
  'empty.hint': '从左侧打开会话，或点「＋」新建会话。',
  'empty.filtered': '这里还没有打开的标签页',
  'empty.create': '新建会话',
  'filter.all': '全部工作区',
  'filter.ungrouped': '未分组',
  'filter.label': '筛选工作区（{name}）',
  'tab.untitled': '新会话页',
  'tab.running': '进行中',
  'tab.close': '关闭标签页',
  'tab.create': '新建标签页',
  'tab.createIn': '在「{name}」中新建会话',
  'tab.creating': '正在新建标签页',
  'error.create': '未能新建会话，请重试。',
  'error.open': '未能打开会话，请重试。',
  'error.close': '未能关闭标签页，请重试。',
  'error.filter': '未能切换工作区，请重试。',
} as const

export type TabKey = keyof typeof zh

export const en: Record<TabKey, string> = {
  'tabs.label': 'Conversation tabs',
  'empty.title': 'No open conversations',
  'empty.hint': 'Open a conversation from the sidebar or select + to start one.',
  'empty.filtered': 'No open tabs here',
  'empty.create': 'New conversation',
  'filter.all': 'All workspaces',
  'filter.ungrouped': 'Ungrouped',
  'filter.label': 'Filter by workspace ({name})',
  'tab.untitled': 'New conversation',
  'tab.running': 'In progress',
  'tab.close': 'Close tab',
  'tab.create': 'New tab',
  'tab.createIn': 'New conversation in {name}',
  'tab.creating': 'Creating tab',
  'error.create': 'Could not create the conversation. Try again.',
  'error.open': 'Could not open the conversation. Try again.',
  'error.close': 'Could not close the tab. Try again.',
  'error.filter': 'Could not switch workspaces. Try again.',
}
