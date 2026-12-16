'use client';

import { createContext, useContext } from 'react';

/**
 * How the watch modal is laid out:
 *   sheet      the normal dialog (desktop, tablets, phones that opted out of rotating)
 *   landscape  a phone held sideways: the picture fills the screen, controls float over it
 *   rotated    a phone held upright: the same landscape layout turned 90° to fill the
 *              screen, like a video player's fullscreen (iOS Safari can't lock orientation)
 */
export type ShellLayout = 'sheet' | 'landscape' | 'rotated';

export type WatchShell = {
    layout: ShellLayout;
    /** Leave the modal (back in history, so the page underneath keeps its scroll). */
    close: () => void;
    /** The full watch page for this link. */
    fullHref: string | null;
    /** Show or hide the modal's own header, in step with the viewer's controls. */
    setChrome: (on: boolean) => void;
    /** The element to take fullscreen in the landscape layouts (header and all). */
    fullscreenTarget: () => HTMLElement | null;
};

export const WatchShellContext = createContext<WatchShell | null>(null);

/** The modal around the viewer, or null on the full watch page. */
export const useWatchShell = (): WatchShell | null => useContext(WatchShellContext);

/** Open a full-page URL from the modal: a real load, replacing the modal's history entry. */
export function openFull(href: string): void {
    window.location.replace(href);
}
