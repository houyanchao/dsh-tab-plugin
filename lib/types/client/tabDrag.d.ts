interface TabDragOptions {
    onStart(): void;
    /** Commit the new index among sortable peers before measuring the landing position. */
    onCommit(toIndex: number): void;
    workspaceAt?(x: number, y: number, railItem?: HTMLElement): {
        id: string;
        element: HTMLElement;
    } | undefined;
    onWorkspaceCommit?(workspaceId: string, releaseLeft: number, beforeId: string | null | undefined, clearPreview: () => void): Promise<void>;
}
export declare function sidebarWorkspaceDrop(hit: Element | null): {
    id: string;
    element: HTMLElement;
} | undefined;
export declare function animateTabLanding(node: HTMLElement, distance: number, foreground?: boolean, duration?: number): Animation | undefined;
/** Start tracking one tab press. A tap or a touch gesture keeps its browser behavior. */
export declare function startTabPointerDrag(event: PointerEvent, list: HTMLElement, item: HTMLElement, options: TabDragOptions): () => void;
export {};
