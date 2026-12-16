import { WatchClient } from '@/components/viewer/WatchClient';
import { WatchModal } from '@/components/viewer/WatchModal';
import { loadWatch } from '@/lib/watch';

/**
 * Intercepts client-side navigations to /games/[id]/watch: any watchHref link
 * clicked inside the app opens the viewer in a modal over the current page.
 * A direct load, refresh or shared link still gets the full page
 * (src/app/games/[id]/watch/page.tsx); both read the game through loadWatch.
 */
export default async function WatchModalPage({
    params,
    searchParams
}: {
    params: Promise<{ id: string }>;
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<React.ReactElement> {
    const [{ id }, q] = await Promise.all([params, searchParams]);
    const data = await loadWatch(id, q);
    if (!data) {
        return (
            <WatchModal title="Game not found" fullHref={null}>
                <div className="text-fg-2 flex h-full items-center justify-center p-6">
                    This game doesn&apos;t exist any more.
                </div>
            </WatchModal>
        );
    }
    const { game } = data;
    const sub = [
        `${game.blue} ${game.blueScore}–${game.orangeScore} ${game.orange}`,
        game.mapName,
        `${game.teamSize}v${game.teamSize}`
    ]
        .filter(Boolean)
        .join(' · ');

    return (
        <WatchModal title={data.title} sub={sub} fullHref={data.fullHref}>
            {/* A fresh viewer per link, so stepping between modal entries in history reloads it. */}
            <WatchClient
                key={`${id}?${new URLSearchParams(flat(q))}`}
                {...data.viewer}
                variant="modal"
            />
        </WatchModal>
    );
}

function flat(q: Record<string, string | string[] | undefined>): [string, string][] {
    return Object.entries(q).flatMap(([k, v]) =>
        v == null ? [] : (Array.isArray(v) ? v : [v]).map((x): [string, string] => [k, x])
    );
}
