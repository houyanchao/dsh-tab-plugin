import { type DOMAttributes } from 'react';
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots';
import type { TabKey } from './locales.ts';
import { type TimelineInstaller } from './timelineInstaller.ts';
export declare function AboutButton({ t, hint, hideHint, installer }: {
    t: Translate<TabKey>;
    hint: DOMAttributes<HTMLButtonElement>;
    hideHint: () => void;
    installer: TimelineInstaller;
}): import("react").JSX.Element;
