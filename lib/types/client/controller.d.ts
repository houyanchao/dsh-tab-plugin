import type { Context } from '@deepseek-ai/cordis';
export declare const EMPTY_PANEL_ID = "dsh-tab-plugin-empty";
export interface SessionTab {
    readonly id: string;
    readonly title: string;
    readonly running: boolean;
    readonly workspaceId: string;
}
export interface TabWorkspace {
    readonly id: string;
    readonly name: string;
    readonly path: string;
}
export interface TabSnapshot {
    readonly tabs: readonly SessionTab[];
    readonly activeId: string | null;
    readonly creating: boolean;
    readonly scope: string | null;
    readonly workspaces: readonly TabWorkspace[];
    readonly hasUngrouped: boolean;
    readonly createWorkspaceName: string | null;
}
export interface TabController {
    subscribe(notify: () => void): () => void;
    getSnapshot(): TabSnapshot;
    observePanel(id: string | null): void;
    open(id: string): void;
    close(id: string): void;
    move(id: string, toIndex: number): void;
    setScope(scope: string | null): void;
    create(): Promise<void>;
    dispose(): void;
}
export declare function createTabController(ctx: Context): TabController;
