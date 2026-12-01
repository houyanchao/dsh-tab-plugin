import type { Context } from '@deepseek-ai/cordis';
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client';
export interface NavigationTab {
    readonly id: MainPanelId;
    readonly title: string;
}
export interface NavigationTabs {
    getSnapshot(): readonly NavigationTab[];
    subscribe(listener: () => void): () => void;
    observe(id: MainPanelId | null): void;
    select(id: MainPanelId | null): void;
    move(id: MainPanelId, target: MainPanelId): void;
    remove(id: MainPanelId): void;
}
export declare function createNavigationTabs(ctx: Context): NavigationTabs;
export declare function NavigationIcon({ title, active }: {
    title: string;
    active: boolean;
}): import("react").JSX.Element;
