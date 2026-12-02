import type { Context } from '@deepseek-ai/cordis';
declare module '@deepseek-ai/cordis' {
    interface Events {
        'connection/reset'(): void;
    }
}
export declare const TAB_BAR_PACKAGE = "dsh-tab-bar";
interface InstallState {
    readonly inventory: 'unavailable' | 'loading' | 'ready' | 'failed';
    readonly installed: boolean;
    readonly enabled: boolean | null;
    readonly pending: boolean;
    readonly error: {
        message?: string;
        problem?: string;
    } | null;
}
export interface TabBarInstaller {
    getSnapshot(): InstallState;
    subscribe(listener: () => void): () => void;
    refresh(): Promise<void>;
    install(): Promise<void>;
}
export declare function createTabBarInstaller(ctx: Context): TabBarInstaller;
export {};
