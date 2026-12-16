import { watchHref as sharedWatchHref, type MomentType } from '@/components/viewer/links';

/** Deep link into the 3D viewer; see components/viewer/links.ts. Pass exact event times — the viewer adds the lead-in. */
export function watchHref(gameId: string, o: { t?: number; player?: string | null; moments?: string } = {}): string {
    return sharedWatchHref(gameId, { t: o.t, player: o.player ?? undefined, moments: o.moments as MomentType | undefined });
}
