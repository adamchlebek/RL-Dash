/**
 * Glue between the play-by-play analysis and ingest: per-player columns and
 * rating parts/moments, extra data on shot/goal/save/whiff event rows, and
 * `miss` event rows for clear chances the game never counted as a shot.
 */
import type { Prisma } from '@prisma/client';
import type { Analysis } from '../parser/types';
import { analyzePlays, type Moment } from './plays';
import type { PairStats, TeamClip } from './teamplay';
import type { TeamPillars } from './pillars';

/** Version of the `teamplay` event row's data (bump when PairStats changes meaning). 2: + chemistry v2 pillar counts. */
export const TEAMPLAY_ROW_VERSION = 2;

/** `teamplay` GameEvent data: one per team per game, player ids are GamePlayer ids. */
export interface TeamPlayRow {
    v: number;
    seconds: number;
    pairs: (PairStats & { a: string; b: string })[];
    trio: { frames: number; lastMan: number } | null;
    clips: (TeamClip & { keys: string[] })[];
    /** v2+: the seven pillars' counts (rating/pillars.ts), player keys as GamePlayer ids. */
    pillars?: TeamPillars | null;
}
import type { StoredMoment } from '../rating';

type Json = Prisma.InputJsonValue;

export interface PlayColumns {
    ratingParts: Json | undefined;
    ratingMoments: Json | undefined;
    valueAdded: number | null;
    turnovers: number;
    turnoversOwnThird: number;
    possessionsWon: number;
    outOfPlayTime: number;
    doubleCommits: number;
    overcommits: number;
    errorsToShot: number;
    errorsToGoal: number;
    emptyTankTime: number;
    savesXg: number;
    clutchSaves: number;
    shotsFaced: number;
    xgFaced: number;
    goalsFaced: number;
    openNetMisses: number;
    ownGoals: number;
    pointDrought: number;
    pointDroughtAt: number | null;
    postsMunched: number;
    postMunchTimes: number[];
}

export const EMPTY_PLAY_COLUMNS: PlayColumns = {
    ratingParts: undefined,
    ratingMoments: undefined,
    valueAdded: null,
    turnovers: 0,
    turnoversOwnThird: 0,
    possessionsWon: 0,
    outOfPlayTime: 0,
    doubleCommits: 0,
    overcommits: 0,
    errorsToShot: 0,
    errorsToGoal: 0,
    emptyTankTime: 0,
    savesXg: 0,
    clutchSaves: 0,
    shotsFaced: 0,
    xgFaced: 0,
    goalsFaced: 0,
    openNetMisses: 0,
    ownGoals: 0,
    pointDrought: 0,
    pointDroughtAt: null,
    postsMunched: 0,
    postMunchTimes: []
};

interface EventRowLike {
    type: string;
    time: number;
    playerId?: string | null;
    tags: string[];
    data?: unknown;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const r1 = (v: number) => Math.round(v * 10) / 10;
/** Moments smaller than this are summed into the parts but not listed. */
const LIST_MIN = 0.005;
/** Fields in event-note data that hold player keys. */
const PLAYER_FIELDS = ['facedBy', 'ownGoalBy', 'deflectedBy', 'shooter'];

export function playsForIngest(analysis: Analysis, winner: number, idOf: (key: string) => string | null) {
    const res = analyzePlays(analysis, winner);
    const columns = new Map<string, PlayColumns>();
    if (!res) return { columns, model: null, enrich: () => {}, missRows: () => [] as Prisma.GameEventCreateManyInput[], teamRows: () => [] as Prisma.GameEventCreateManyInput[] };

    const byPlayer = new Map<string, Moment[]>();
    for (const m of res.moments) {
        const list = byPlayer.get(m.p) ?? [];
        list.push(m);
        byPlayer.set(m.p, list);
    }
    for (const [key, s] of res.stats) {
        const mine = byPlayer.get(key) ?? [];
        const parts: Record<string, number> = {};
        for (const m of mine) parts[m.k] = (parts[m.k] ?? 0) + m.d;
        for (const k of Object.keys(parts)) parts[k] = r3(parts[k]);
        const moments: StoredMoment[] = mine
            // Waived blame (bumped just before) is listed at 0 so the breakdown can say why.
            // So are zero-point info lines (away from the controls).
            .filter((m) => Math.abs(m.d) >= LIST_MIN || !!m.why?.endsWith('bumped') || m.why === 'away' || m.k === 'afk')
            .map((m): StoredMoment => {
                const out: StoredMoment = { t: m.t, k: m.k, d: m.d };
                for (const f of ['why', 'v', 'dur', 'x', 'y', 'bx', 'by'] as const) if (m[f] != null) (out as unknown as Record<string, unknown>)[f] = m[f];
                if (m.w) out.w = idOf(m.w) ?? undefined;
                return out;
            });
        columns.set(key, {
            ratingParts: parts as Json,
            ratingMoments: moments as unknown as Json,
            valueAdded: r3(s.valueAdded),
            turnovers: s.turnovers,
            turnoversOwnThird: s.turnoversOwnThird,
            possessionsWon: s.possessionsWon,
            outOfPlayTime: r1(s.outOfPlaySeconds),
            doubleCommits: s.doubleCommits,
            overcommits: s.overcommits,
            errorsToShot: s.errorsToShot,
            errorsToGoal: s.errorsToGoal,
            emptyTankTime: r1(s.emptyTankSeconds),
            savesXg: r3(s.savesXg),
            clutchSaves: s.clutchSaves,
            shotsFaced: s.shotsFaced,
            xgFaced: r3(s.xgFaced),
            goalsFaced: s.goalsFaced,
            openNetMisses: s.openNetMisses,
            ownGoals: s.ownGoals,
            pointDrought: s.pointDrought,
            pointDroughtAt: s.pointDroughtAt,
            postsMunched: s.postMunches.length,
            postMunchTimes: s.postMunches
        });
    }

    const mapData = (data: Record<string, unknown>) => {
        const out: Record<string, unknown> = { ...data };
        for (const f of PLAYER_FIELDS) if (typeof out[f] === 'string') out[f] = idOf(out[f] as string);
        return out;
    };

    /**
     * Merge xG / save difficulty / own goal / whiff consequences into the
     * matching shot, goal, save and whiff rows (same type, player and time).
     */
    const enrich = (rows: EventRowLike[]) => {
        for (const n of res.notes) {
            const pid = idOf(n.key);
            const row = rows.find((r) => r.type === n.type && r.playerId === pid && Math.abs(r.time - n.t) < 0.02);
            if (!row) continue;
            const prev = row.data && typeof row.data === 'object' && !Array.isArray(row.data) ? (row.data as Record<string, unknown>) : {};
            row.data = { ...prev, ...mapData(n.data) };
            for (const t of n.tags) if (!row.tags.includes(t)) row.tags.push(t);
        }
    };

    const missRows = (gameId: string): Prisma.GameEventCreateManyInput[] =>
        res.misses.map((m) => ({
            gameId,
            type: 'miss',
            time: m.t,
            frame: m.frame,
            playerId: idOf(m.key),
            team: m.team,
            x: m.x,
            y: m.y,
            z: m.z,
            ballX: m.x,
            ballY: m.y,
            ballZ: m.z,
            value: (m.data.xgOnTarget as number) ?? null,
            tags: m.tags,
            data: m.data as Json
        }));

    /**
     * One `teamplay` row per team: the per-pair team-play counts chemistry is built from
     * (rating/teamplay.ts → chemistry.ts), with player keys swapped for GamePlayer ids.
     */
    const teamRows = (gameId: string): Prisma.GameEventCreateManyInput[] =>
        res.teamplay.flatMap((tp) => {
            const pairs = tp.pairs.map((p) => ({ ...p, a: idOf(p.a), b: idOf(p.b) })).filter((p) => p.a && p.b);
            if (!pairs.length) return [];
            const clips = tp.clips.map((c) => ({ ...c, keys: c.keys.map(idOf).filter(Boolean) })).filter((c) => c.keys.length >= 2);
            const pl = tp.pillars;
            const pillars: TeamPillars | null = pl
                ? {
                      ...pl,
                      roles: Object.fromEntries(Object.entries(pl.roles).flatMap(([k, r]) => (idOf(k) ? [[idOf(k)!, r]] : []))),
                      clips: pl.clips.map((c) => ({ ...c, keys: c.keys.map(idOf).filter((k): k is string => !!k) }))
                  }
                : null;
            const data: TeamPlayRow = { v: TEAMPLAY_ROW_VERSION, seconds: tp.seconds, pairs: pairs as TeamPlayRow['pairs'], trio: tp.trio ?? null, clips: clips as TeamPlayRow['clips'], pillars };
            return [{ gameId, type: 'teamplay', time: 0, frame: 0, team: tp.team, tags: [], data: data as unknown as Json }];
        });

    return { columns, model: res.model, enrich, missRows, teamRows };
}
