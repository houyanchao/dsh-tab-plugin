import type { PropsRuntime, Translate } from '@deepseek-ai/dsh-client-ui-slots';
import type { TabController } from './controller.ts';
import type { TabKey } from './locales.ts';
import type { TabMenuBridge } from './tabMenu.ts';
export interface TabStripProps extends Pick<PropsRuntime<'shell.overlay'>, 'usePanelInfo'> {
    controller: TabController;
    menu: TabMenuBridge;
    t: Translate<TabKey>;
}
export declare function TabStrip({ controller, menu, t, usePanelInfo }: TabStripProps): import("react").JSX.Element | null;
