import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { kph } from '@/lib/format';
import { cn } from '@/lib/utils';
import { WatchClient } from '@/components/viewer/WatchClient';
import type { Moment, WatchInitial } from '@/components/viewer/ReplayViewer';
import { CLIP_AFTER, CLIP_BEFORE, isMomentType } from '@/components/viewer/links';

export const dynamic = 'force-dynamic';

const EVENT_TYPES = ['goal', 'shot', 'save', 'demo', 'flick', 'flip_reset', 'air_dribble', 'one_timer', 'wall_shot', 'pass', 'fifty'];

async function loadGame(id: string) {
    return prisma.game.findUnique({
        where: { id },
        select: {
            id: true,
            playedAt: true,
            mapName: true,
            teamSize: true,
            blueScore: true,
            orangeScore: true,
            rawKey: true,
            players: { select: { id: true, name: true, team: true }, orderBy: [{ team: 'asc' }, { score: 'desc' }] },
            events: {
                where: { OR: [{ type: { in: EVENT_TYPES } }, { type: 'touch', tags: { has: 'hard_hit' } }] },
                select: { id: true, type: true, time: true, playerId: true, targetId: true, team: true, value: true },
                orderBy: { time: 'asc' }
            }
        }
    });
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
    const game = await loadGame((await params).id);
    if (!game) return { title: 'Game not found' };
    const side = (t: number) => game.players.filter((p) => p.team === t).map((p) => p.name).join(' & ');
    return { title: `Watch ${side(0)} ${game.blueScore}–${game.orangeScore} ${side(1)}` };
}

function num(v: string | string[] | undefined): number | undefined {
    const n = Number(Array.isArray(v) ? v[0] : v);
    return v != null && Number.isFinite(n) ? n : undefined;
}

function parseInitial(q: Record<string, string | string[] | undefined>, playerIds: Set<string>): WatchInitial {
    const t = num(q.t);
    const clipRaw = typeof q.clip === 'string' ? q.clip : undefined;
    let clip: [number, number] | null = null;
    const m = clipRaw?.match(/^(-?[\d.]+)-(-?[\d.]+)$/);
    if (m && Number(m[2]) > Number(m[1])) clip = [Number(m[1]), Number(m[2])];
    else if (t != null && clipRaw !== 'off') clip = [t - CLIP_BEFORE, t + CLIP_AFTER];
    const player = typeof q.player === 'string' && playerIds.has(q.player) ? q.player : undefined;
    const moments = isMomentType(q.moments) ? q.moments : undefined;
    return { t, clip, player, moments };
}

export default async function WatchPage({
    params,
    searchParams
}: {
    params: Promise<{ id: string }>;
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<React.ReactElement> {
    const [{ id }, q] = await Promise.all([params, searchParams]);
    const game = await loadGame(id);
    if (!game) notFound();

    const byId = new Map(game.players.map((p) => [p.id, p]));
    const moments: Moment[] = game.events.map((e) => {
        const actor = e.playerId ? byId.get(e.playerId) : undefined;
        const other = e.targetId ? byId.get(e.targetId) : undefined;
        const hard = e.type === 'touch';
        return {
            id: e.id.toString(),
            type: hard ? 'touch-hard' : (e.type as Moment['type']),
            time: e.time,
            player: e.playerId,
            target: e.targetId,
            team: e.team ?? actor?.team ?? 0,
            actor: actor?.name ?? 'Unknown',
            other: other?.name ?? null,
            detail: hard && e.value != null ? `${Math.round(kph(e.value))} km/h` : null,
            value: e.value
        };
    });

    const initial = parseInitial(q, new Set(byId.keys()));
    const side = (t: number) => game.players.filter((p) => p.team === t);

    return (
        <div className="flex flex-col gap-5">
            <header className="flex flex-wrap items-center gap-x-5 gap-y-3">
                <Link
                    href={`/games/${game.id}`}
                    className="flex items-center gap-1.5 text-[13px] text-fg-3 transition-colors hover:text-fg"
                >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Game stats
                </Link>
                <span className="h-4 w-px bg-line-2" />
                <div className="flex min-w-0 items-center gap-3 text-[15px]">
                    <Names players={side(0)} className="text-right" />
                    <span className="num flex items-center gap-1.5 font-mono text-[17px] font-semibold">
                        <span className={cn('text-blue', game.blueScore < game.orangeScore && 'opacity-55')}>{game.blueScore}</span>
                        <span className="text-fg-4">–</span>
                        <span className={cn('text-orange', game.orangeScore < game.blueScore && 'opacity-55')}>{game.orangeScore}</span>
                    </span>
                    <Names players={side(1)} />
                </div>
                <div className="ml-auto flex items-center gap-3">
                    {game.mapName && <span className="label">{game.mapName}</span>}
                    <span className="label">
                        {game.teamSize}v{game.teamSize}
                    </span>
                </div>
            </header>

            <WatchClient
                gameId={game.id}
                hasReplay={!!game.rawKey}
                players={game.players.map((p) => ({ id: p.id, name: p.name, team: p.team }))}
                moments={moments}
                initial={initial}
            />
        </div>
    );
}

function Names({ players, className }: { players: { id: string; name: string }[]; className?: string }): React.ReactElement {
    return <span className={cn('truncate font-medium text-fg', className)}>{players.map((p) => p.name).join(' & ')}</span>;
}
