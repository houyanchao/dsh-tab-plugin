import type { Context } from '@deepseek-ai/cordis';
declare module '@deepseek-ai/cordis' {
    interface Events {
        'connection/reset'(): void;
    }
}
export declare const TIMELINE_PACKAGE = "dsh-timeline";
interface InstallState {
    readonly inventory: 'unavailable' | 'loading' | 'ready' | 'failed';
    readonly installed: boolean;
    readonly pending: boolean;
    readonly error: {
        message?: string;
        problem?: string;
    } | null;
}
export interface TimelineInstaller {
    getSnapshot(): InstallState;
    subscribe(listener: () => void): () => void;
    refresh(): Promise<void>;
    install(): Promise<void>;
}
export declare function createTimelineInstaller(ctx: Context): TimelineInstaller;
export {};
