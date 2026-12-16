import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { mph } from '@/lib/format';
import { cn } from '@/lib/utils';
import { WatchClient } from '@/components/viewer/WatchClient';
import type {
    GameInfo,
    Moment,
    RosterPlayer,
    ViewerCamera,
    WatchInitial
} from '@/components/viewer/types';
import { CLIP_AFTER, CLIP_BEFORE, isCamMode, isMomentType } from '@/components/viewer/links';
import { accentHex, primaryHex, type TeamPaint } from '@/components/viewer/palette';

export const dynamic = 'force-dynamic';

const EVENT_TYPES = [
    'goal',
    'shot',
    'save',
    'demo',
    'flick',
    'flip_reset',
    'air_dribble',
    'one_timer',
    'wall_shot',
    'pass',
    'fifty'
];

async function loadGame(id: string) {
    return prisma.game.findUnique({
        where: { id },
        select: {
            id: true,
            playedAt: true,
            mapName: true,
            teamSize: true,
            overtime: true,
            blueScore: true,
            orangeScore: true,
            rawKey: true,
            players: {
                select: { id: true, name: true, team: true, loadout: true, camera: true },
                orderBy: [{ team: 'asc' }, { score: 'desc' }]
            },
            events: {
                where: { type: { in: [...EVENT_TYPES, 'touch'] } },
                select: {
                    id: true,
                    type: true,
                    time: true,
                    playerId: true,
                    targetId: true,
                    team: true,
                    value: true,
                    tags: true
                },
                orderBy: { time: 'asc' }
            }
        }
    });
}

export async function generateMetadata({
    params
}: {
    params: Promise<{ id: string }>;
}): Promise<Metadata> {
    const game = await loadGame((await params).id);
    if (!game) return { title: 'Game not found' };
    const side = (t: number) =>
        game.players
            .filter((p) => p.team === t)
            .map((p) => p.name)
            .join(' & ');
    return { title: `Watch ${side(0)} ${game.blueScore}–${game.orangeScore} ${side(1)}` };
}

function num(v: string | string[] | undefined): number | undefined {
    const n = Number(Array.isArray(v) ? v[0] : v);
    return v != null && Number.isFinite(n) ? n : undefined;
}

function parseInitial(
    q: Record<string, string | string[] | undefined>,
    playerIds: Set<string>
): WatchInitial {
    const t = num(q.t);
    const clipRaw = typeof q.clip === 'string' ? q.clip : undefined;
    let clip: [number, number] | null = null;
    const m = clipRaw?.match(/^(-?[\d.]+)-(-?[\d.]+)$/);
    if (m && Number(m[2]) > Number(m[1])) clip = [Number(m[1]), Number(m[2])];
    else if (t != null && clipRaw !== 'off') clip = [t - CLIP_BEFORE, t + CLIP_AFTER];
    const player = typeof q.player === 'string' && playerIds.has(q.player) ? q.player : undefined;
    const moments = isMomentType(q.moments) ? q.moments : undefined;
    const cam = isCamMode(q.cam) ? q.cam : undefined;
    return { t, clip, player, moments, cam };
}

type Json = Record<string, unknown> | null;
const obj = (v: unknown): Json =>
    v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const numOr = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** GamePlayer.loadout / .camera JSON → what the viewer draws with. */
function rosterPlayer(p: {
    id: string;
    name: string;
    team: number;
    loadout: unknown;
    camera: unknown;
}): RosterPlayer {
    const loadout = obj(p.loadout);
    const items = obj(loadout?.items);
    const item = (slot: string) => str(obj(items?.[slot])?.name);
    const paintOf = (slot: string) => str(obj(obj(items?.[slot])?.paint)?.name);
    const paint = obj(loadout?.teamPaint) as TeamPaint | null;
    const cam = obj(p.camera);
    let camera: ViewerCamera | null = null;
    if (cam && numOr(cam.fov) != null && numOr(cam.distance) != null) {
        camera = {
            fov: numOr(cam.fov)!,
            height: numOr(cam.height) ?? 100,
            pitch: numOr(cam.pitch) ?? -3,
            distance: numOr(cam.distance)!,
            stiffness: numOr(cam.stiffness) ?? 0.5,
            swivel: numOr(cam.swivel_speed) ?? 5,
            transition: numOr(cam.transition_speed),
            ballCamPct: numOr(cam.ball_cam_pct)
        };
    }
    return {
        id: p.id,
        name: p.name,
        team: p.team,
        car: str(loadout?.car) ?? item('body'),
        primary: paint ? primaryHex(p.team, paint.primary_color) : null,
        accent: paint ? accentHex(paint.accent_color) : null,
        camera,
        goalExplosion: item('goal_explosion'),
        boost: item('boost'),
        boostPaint: paintOf('boost'),
        trail: item('trail'),
        trailPaint: paintOf('trail'),
        title: str(loadout?.title)
    };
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
    const index = new Map(game.players.map((p, i) => [p.id, i]));
    // Every touch, compactly, for the HUD's last-touch and possession readouts.
    const touches: [number, number][] = game.events
        .filter((e) => e.type === 'touch' && e.playerId && index.has(e.playerId))
        .map((e) => [Math.round(e.time * 100) / 100, index.get(e.playerId!)!]);
    const moments: Moment[] = game.events
        .filter((e) => e.type !== 'touch' || e.tags.includes('hard_hit'))
        .map((e) => {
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
                detail: hard && e.value != null ? `${Math.round(mph(e.value))} mph` : null,
                value: e.value,
                tags: e.type === 'goal' ? e.tags : undefined
            };
        });
    const info: GameInfo = {
        blueScore: game.blueScore,
        orangeScore: game.orangeScore,
        overtime: game.overtime,
        mapName: game.mapName
    };

    const initial = parseInitial(q, new Set(byId.keys()));
    const side = (t: number) => game.players.filter((p) => p.team === t);

    return (
        <div className="flex flex-col gap-5">
            <header className="flex flex-wrap items-center gap-x-5 gap-y-3">
                <Link
                    href={`/games/${game.id}`}
                    className="text-fg-3 hover:text-fg flex items-center gap-1.5 text-[13px] transition-colors"
                >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Game stats
                </Link>
                <span className="bg-line-2 h-4 w-px" />
                <div className="flex min-w-0 items-center gap-3 text-[15px]">
                    <Names players={side(0)} className="text-right" />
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
                players={game.players.map(rosterPlayer)}
                moments={moments}
                touches={touches}
                info={info}
                initial={initial}
            />
        </div>
    );
}

function Names({
    players,
    className
}: {
    players: { id: string; name: string }[];
    className?: string;
}): React.ReactElement {
    return (
        <span className={cn('text-fg truncate font-medium', className)}>
            {players.map((p) => p.name).join(' & ')}
        </span>
    );
}
