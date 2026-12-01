import type { Context } from '@deepseek-ai/cordis';
export declare const EMPTY_PANEL_ID = "dsh-tab-plugin-empty";
export interface SessionTab {
    readonly id: string;
    readonly title: string;
    readonly running: boolean;
    readonly workspaceId: string;
    /** An unread completion or a session the user marked unread. */
    readonly unread?: 'done' | 'failed';
}
/** The subset of the 0.2 `uiSession.sessionStatus` table read here. */
export interface SessionStatusSource {
    getSnapshot(): ReadonlyMap<string, {
        readonly completionUnread: boolean;
        readonly completionFailed?: boolean;
    }>;
    subscribe(notify: () => void): () => void;
}
export interface TabWorkspace {
    readonly id: string;
    readonly name: string;
    readonly path: string;
}
export interface TabSnapshot {
    readonly tabs: readonly SessionTab[];
    readonly activeId: string | null;
    readonly refreshableId: string | null;
    readonly workspaces: readonly TabWorkspace[];
    /** Each open group's place among the groups of the strip, left to right. */
    readonly workspaceColorSlots: ReadonlyMap<string, number>;
    readonly collapsedWorkspaceIds: readonly string[];
}
export interface TabController {
    subscribe(notify: () => void): () => void;
    getSnapshot(): TabSnapshot;
    observePanel(id: string | null): void;
    /** A newly forked session opens immediately after its source tab, if still open. */
    open(id: string, forkedFrom?: string): void;
    canRefresh(id: string): boolean;
    refresh(id: string): Promise<void>;
    close(id: string): void;
    /** Close every tab after `id` in strip order, or only those in its own group. */
    closeToRight(id: string, sameGroup: boolean): void;
    move(id: string, toIndex: number): void;
    canMoveBlank(id: string, workspaceId?: string): boolean;
    moveBlank(id: string, workspaceId: string, beforeLanding?: (targetId: string) => void, beforeId?: string | null): Promise<void>;
    toggleGroup(workspaceId: string): void;
    create(): Promise<void>;
    /** Follow the host's shared read state instead of the window's own record. */
    followStatus(source: SessionStatusSource): () => void;
    dispose(): void;
}
export declare function createTabController(ctx: Context): TabController;
