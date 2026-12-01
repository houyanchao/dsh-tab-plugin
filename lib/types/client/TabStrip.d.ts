import type { PropsRuntime, Translate } from '@deepseek-ai/dsh-client-ui-slots';
import type { TabController } from './controller.ts';
import type { TabKey } from './locales.ts';
import type { TimelineInstaller } from './timelineInstaller.ts';
import { type PluginUpdateStore } from './updates.ts';
import type { TabMenuBridge } from './tabMenu.ts';
export interface TabStripProps extends Pick<PropsRuntime<'shell.overlay'>, 'usePanelInfo'> {
    controller: TabController;
    menu: TabMenuBridge;
    installer: TimelineInstaller;
    updates: PluginUpdateStore;
    t: Translate<TabKey>;
}
export declare function TabStrip({ controller, menu, installer, updates, t, usePanelInfo }: TabStripProps): import("react").JSX.Element | null;
