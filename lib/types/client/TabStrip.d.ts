import type { PropsRuntime, Translate } from '@deepseek-ai/dsh-client-ui-slots';
import type { TabController } from './controller.ts';
import type { TabKey } from './locales.ts';
export interface TabStripProps extends Pick<PropsRuntime<'shell.overlay'>, 'usePanelInfo'> {
    controller: TabController;
    t: Translate<TabKey>;
}
export declare function TabStrip({ controller, t, usePanelInfo }: TabStripProps): import("react").ReactPortal | null;
