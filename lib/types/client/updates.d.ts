import type { Context } from '@deepseek-ai/cordis';
export declare const npmPluginUrl: string;
export interface PluginUpdateStore {
    getSnapshot(): string | null;
    subscribe(listener: () => void): () => void;
    openDetails(): boolean;
}
export declare function monitorPluginUpdates(ctx: Context): PluginUpdateStore;
