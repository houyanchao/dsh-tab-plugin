import type { PluginUpdate } from './updateStatus.ts';
/** Match dsh-use-chatgpt's registry, SemVer, release delay and shared cache. */
export declare function createUpdateChecker({ currentVersion, fetch: fetchRegistry, now, signal, }?: {
    currentVersion?: string;
    fetch?: typeof globalThis.fetch;
    now?: () => number;
    signal?: AbortSignal;
}): () => Promise<PluginUpdate>;
