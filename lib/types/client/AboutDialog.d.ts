import { type DOMAttributes } from 'react';
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots';
import type { TabKey } from './locales.ts';
import { type TabBarInstaller } from './tabBarInstaller.ts';
export declare function AboutButton({ t, hint, hideHint, installer }: {
    t: Translate<TabKey>;
    hint: DOMAttributes<HTMLButtonElement>;
    hideHint: () => void;
    installer: TabBarInstaller;
}): import("react").JSX.Element;
