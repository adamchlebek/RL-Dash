import type { Metadata } from 'next';
import { parseReel, REEL_MAX } from '@/components/viewer/links';
import { loadWatch } from '@/lib/watch';
import { loadReel } from './queries';
import { ReelClient } from './ReelClient';

export const dynamic = 'force-dynamic';

type Query = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const titleOf = (q: Query) => one(q.title)?.trim().slice(0, 80) || 'Highlight reel';

export async function generateMetadata({
    searchParams
}: {
    searchParams: Promise<Query>;
}): Promise<Metadata> {
    return { title: titleOf(await searchParams) };
}

/**
 * A cross-game highlight reel: /reel?c=<gameId>~<t>[~<gamePlayerId>],...&title=...
 * (links.ts reelHref). Clips play back to back in the 3D viewer; only the first
 * clip's game is read up front, the rest load as the reel reaches them.
 */
export default async function ReelPage({
    searchParams
}: {
    searchParams: Promise<Query>;
}): Promise<React.ReactElement> {
    const q = await searchParams;
    const raw = one(q.c) ?? '';
    const clips = parseReel(raw);
    const malformed = Math.min(REEL_MAX, raw.split(',').filter(Boolean).length) - clips.length;
    const { items, skipped } = await loadReel(clips);
    const first = items[0] ? ((await loadWatch(items[0].gameId, {}))?.viewer ?? null) : null;

    return (
        <ReelClient
            title={titleOf(q)}
            items={items}
            skipped={skipped.length + Math.max(0, malformed)}
            first={first}
        />
    );
}
