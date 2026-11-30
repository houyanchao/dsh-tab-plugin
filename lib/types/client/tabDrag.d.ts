interface TabDragOptions {
    onStart(): void;
    /** Commit the new index among visible tabs in this workspace before measuring the landing position. */
    onCommit(toIndex: number): void;
}
/** Start tracking one tab press. A tap or a touch gesture keeps its browser behavior. */
export declare function startTabPointerDrag(event: PointerEvent, list: HTMLElement, item: HTMLElement, options: TabDragOptions): () => void;
export {};
