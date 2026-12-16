import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BackButton } from '@/components/ui/BackButton';
import { cn } from '@/lib/utils';
import { WatchClient } from '@/components/viewer/WatchClient';
import { loadWatch, loadWatchGame, watchTitle } from '@/lib/watch';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
    params
}: {
    params: Promise<{ id: string }>;
}): Promise<Metadata> {
    const game = await loadWatchGame((await params).id);
    return { title: game ? watchTitle(game) : 'Game not found' };
}

/**
 * The full 3D viewer. Links from inside the app open it in a modal instead
 * (src/app/@modal/(.)games/[id]/watch); this page is what a direct load,
 * refresh or shared link shows, and where "View full replay" goes.
 */
export default async function WatchPage({
    params,
    searchParams
}: {
    params: Promise<{ id: string }>;
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<React.ReactElement> {
    const [{ id }, q] = await Promise.all([params, searchParams]);
    const data = await loadWatch(id, q);
    if (!data) notFound();
    const { game } = data;

    return (
        <div className="flex flex-col gap-5">
            <header className="flex flex-wrap items-center gap-x-5 gap-y-3">
                <BackButton fallback={`/games/${game.id}`} />
                <span className="bg-line-2 h-4 w-px" />
                <div className="flex min-w-0 items-center gap-3 text-[15px]">
                    <span className="text-fg truncate text-right font-medium">{game.blue}</span>
                    <span className="num flex items-center gap-1.5 font-mono text-[17px] font-semibold">
                        <span
                            className={cn(
                                'text-blue',
                                game.blueScore < game.orangeScore && 'opacity-55'
                            )}
                        >
                            {game.blueScore}
                        </span>
                        <span className="text-fg-4">–</span>
                        <span
                            className={cn(
                                'text-orange',
                                game.orangeScore < game.blueScore && 'opacity-55'
                            )}
                        >
                            {game.orangeScore}
                        </span>
                    </span>
                    <span className="text-fg truncate font-medium">{game.orange}</span>
                </div>
                <div className="ml-auto flex items-center gap-3">
                    {game.mapName && <span className="label">{game.mapName}</span>}
                    <span className="label">
                        {game.teamSize}v{game.teamSize}
                    </span>
                </div>
            </header>

            <WatchClient {...data.viewer} />
        </div>
    );
}
