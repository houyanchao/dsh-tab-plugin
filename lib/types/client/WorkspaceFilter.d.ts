import type { Translate } from '@deepseek-ai/dsh-client-ui-slots';
import type { TabSnapshot } from './controller.ts';
import type { TabKey } from './locales.ts';
interface WorkspaceFilterProps extends Pick<TabSnapshot, 'scope' | 'workspaces' | 'hasUngrouped'> {
    t: Translate<TabKey>;
    onChange(scope: string | null): void;
}
export declare function WorkspaceFilter({ scope, workspaces, hasUngrouped, t, onChange }: WorkspaceFilterProps): import("react").JSX.Element;
export {};
