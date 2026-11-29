interface TabDragOptions {
    onStart(): void;
    /** Commit the session's new index synchronously, before its landing position is measured. */
    onCommit(toIndex: number): void;
}
/** Start tracking one tab press. A tap or a touch gesture keeps its browser behavior. */
export declare function startTabPointerDrag(event: PointerEvent, list: HTMLElement, item: HTMLElement, options: TabDragOptions): () => void;
export {};
