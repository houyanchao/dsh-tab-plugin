/** Bridges the tab strip to the 0.2 shared context menu, whose session items match the sidebar's. */
/** Pin and unpin labels in the active language. An untranslated key is left out. */
export declare function workspacePinLabels(translate: (key: string) => string): readonly string[];
interface RowChild {
    readonly tagName: string;
    readonly textContent: string | null;
    querySelector(selector: string): unknown;
}
/** Visible label of one menu row, skipping its icon and shortcut keycaps. */
export declare function menuRowLabel(button: {
    readonly children: Iterable<RowChild>;
}): string;
/** Hide the host's pin actions and keep keyboard focus on a usable menu item. */
export declare function concealSessionPin(menu: Element, labels: readonly string[]): void;
interface TabFork {
    translate(key: string): string;
    allowed(sessionId: string): boolean;
    create(sessionId: string): Promise<string>;
    open(sessionId: string, forkedFrom?: string): void;
    isArchived(sessionId: string): boolean;
}
export interface TabMenuAction {
    readonly id: string;
    readonly label: string;
    readonly disabled?: boolean;
    readonly separatorBefore?: boolean;
    readonly run: () => void;
}
interface SessionTarget {
    readonly sessionId: string;
    readonly displayTitle: string;
    readonly source?: string;
}
interface TabMenuProvider {
    readonly source: {
        getSnapshot(): unknown;
        subscribe(notify: () => void): () => void;
    };
    resolve(sessionId: string): readonly TabMenuAction[];
}
/** The subset of the 0.2 `contextMenus` service used here. */
export interface HostContextMenus {
    readonly active?: {
        getSnapshot(): {
            readonly kind: string;
            readonly value: {
                readonly source?: string;
                readonly sessionId?: string;
            };
        } | null;
        subscribe(notify: () => void): () => void;
    };
    register(contribution: {
        readonly id: string;
        readonly target: 'session';
        readonly order: number;
        observe(target: SessionTarget): readonly TabMenuProvider['source'][];
        resolve(target: SessionTarget): readonly (TabMenuAction & {
            readonly afterContent: boolean;
        })[];
    }): () => void;
    open(target: {
        readonly kind: 'session';
        readonly value: SessionTarget;
    }, point: {
        readonly x: number;
        readonly y: number;
    }): void;
    close(): void;
    notify(text: string, success?: boolean, action?: {
        label: string;
        run(): void;
    }): void;
}
export interface TabMenuOptions {
    fork?: TabFork;
    /** Current host labels for pin and unpin. An untranslated key is ignored. */
    pinLabels?: () => readonly string[];
    /** Replaces menu observation in tests. */
    watchPin?: (labels: () => readonly string[]) => () => void;
}
export interface TabMenuBridge {
    /** Open the shared menu for a tab. Returns false when the host has none. */
    open(sessionId: string, displayTitle: string, point: {
        readonly x: number;
        readonly y: number;
    }): boolean;
    /** Supply the strip's actions and the source that updates them while a menu is open. */
    provide(provider: TabMenuProvider | undefined): void;
    /** Attach the host service for its lifetime. */
    attach(host: HostContextMenus): () => void;
}
export declare function createTabMenuBridge(options?: TabMenuOptions): TabMenuBridge;
export {};
