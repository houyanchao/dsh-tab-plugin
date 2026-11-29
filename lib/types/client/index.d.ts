import type { Context } from '@deepseek-ai/cordis';
import { type TabKey } from './locales.ts';
declare module '@deepseek-ai/dsh-client-ui-slots' {
    interface LocaleNamespaceMap {
        'dsh-tab-plugin': TabKey;
    }
}
export declare const inject: string[];
export declare function apply(ctx: Context): void;
