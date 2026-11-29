import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots';
import type { TabController } from './controller.ts';
export declare function WorkspaceLabel({ sessionId, controller, t }: PropsLocale<'dsh-tab-plugin'> & {
    sessionId: string;
    controller: TabController;
}): import("react").JSX.Element | null;
