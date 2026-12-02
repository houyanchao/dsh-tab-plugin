import type { Context } from '@deepseek-ai/cordis';
import { type TabBarInstaller } from './tabBarInstaller.ts';
export declare function watchLegacyTabs(ctx: Context, installer: TabBarInstaller, mount: (scope: Context) => void): void;
