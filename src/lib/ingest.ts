import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { mapName } from './maps';
import { MIN_YEAR } from './replayHeader';
import { nearestPad } from './field';
import { annotateGoals, goalShotFor } from './goalStyle';
import { performanceRating } from './rating';
import { ANALYSIS_VERSION, ingestVersionOf } from './version';
import { getRatingCalibration } from './ratingCalibration';
import { EMPTY_PLAY_COLUMNS, playsForIngest } from './rating/ingestPlays';
import { namedLoadout, productName } from './parser/products';
import type { Analysis, AnalysisModule, MetaPlayer, RemoteId, Stats } from './parser/types';

/** Boost in replays is a 0–255 byte; everything user-facing is 0–100. */
const BOOST = 255 / 100;
const REGULATION = 300;

type Json = Prisma.InputJsonValue;

const keyOf = (id: unknown) => JSON.stringify(id ?? null);
const n = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const div = (a: number, b: number) => (b > 0 ? a / b : 0);
const round = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;

export function identity(remote: RemoteId): { platform: string; platformId: string } {
    const [kind, value] = Object.entries(remote ?? {})[0] ?? ['unknown', ''];
    let id: string;
    if (typeof value === 'string' || typeof value === 'number') id = String(value);
    else if (value && typeof value === 'object') {
        const v = value as Record<string, unknown>;
        id = String(v.online_id ?? v.OnlineId ?? v.name ?? JSON.stringify(v));
    } else id = String(value);
    return { platform: kind.toLowerCase(), platformId: id };
}

/** player_stats of one module keyed by remote id. */
function byPlayer(mod: AnalysisModule | undefined): Map<string, Stats> {
    const out = new Map<string, Stats>();
    for (const p of mod?.player_stats ?? []) out.set(keyOf(p.player_id), p.stats);
    return out;
}

function vec(v: unknown): { x?: number; y?: number; z?: number } {
    if (Array.isArray(v)) return { x: n(v[0]), y: n(v[1]), z: n(v[2]) };
    if (v && typeof v === 'object') {
        const o = v as Record<string, unknown>;
        return { x: n(o.x), y: n(o.y), z: n(o.z) };
    }
    return {};
}

function playedAt(header: Record<string, unknown>): Date {
    const epoch = Number(header.MatchStartEpoch);
    if (Number.isFinite(epoch) && epoch > 1_000_000_000) return new Date(epoch * 1000);
    const m = String(header.Date ?? '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2})[-:](\d{2})[-:](\d{2})/);
    if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
    return new Date();
}

export interface IngestInput {
    analysis: Analysis;
    fileName?: string | null;
    rawKey?: string | null;
    analysisKey?: string | null;
    rawSize?: number | null;
    /** Replace an existing game with the same guid (keeps its id). */
    replace?: boolean;
}

export type IngestResult = { status: 'created' | 'replaced'; gameId: string } | { status: 'duplicate'; gameId: string };

export function guidOf(analysis: Analysis): string {
    const h = analysis.header;
    return String(h.Id ?? h.MatchGUID ?? '').trim();
}

export async function ingestAnalysis(input: IngestInput): Promise<IngestResult> {
    const { analysis } = input;
    const h = analysis.header;
    const guid = guidOf(analysis);
    if (!guid) throw new Error('Replay has no Id in its header');
    // Last line of defence for the site rule: private matches from MIN_YEAR on.
    if (String(h.MatchType) !== 'Private') throw new Error(`Not a private match (${String(h.MatchType)})`);
    if (playedAt(h).getUTCFullYear() < MIN_YEAR) throw new Error(`Played before ${MIN_YEAR}`);
    if (Number(h.TeamSize) === 1) throw new Error('1v1 games are not tracked');

    if (analysis.version !== ANALYSIS_VERSION)
        console.warn(`ingest: parser produced analysis v${analysis.version} but src/lib/version.ts says v${ANALYSIS_VERSION}; keep them in step`);

    const existing = await prisma.game.findUnique({ where: { guid }, select: { id: true } });
    if (existing && !input.replace) return { status: 'duplicate', gameId: existing.id };
    const gameId = existing?.id ?? randomUUID();

    const m = analysis.modules;
    const mod = (name: string) => byPlayer(m[name]);
    const core = mod('core');
    const boost = mod('boost');
    const movement = mod('movement');
    const positioning = mod('positioning');
    const powerslide = mod('powerslide');
    const rotation = mod('rotation');
    const touch = mod('touch');
    const pass = mod('pass');
    const center = mod('center');
    const oneTimer = mod('one_timer');
    const fifty = mod('fifty_fifty');
    const kickoff = mod('kickoff');
    const bump = mod('bump');
    const demo = mod('demo');
    const whiff = mod('whiff');
    const flick = mod('flick');
    const wallAerial = mod('wall_aerial');
    const speedFlip = mod('speed_flip');
    const wavedash = mod('wavedash');
    const halfFlip = mod('half_flip');
    const carry = mod('ball_carry');
    const control = mod('controlled_play');
    const doubleTap = mod('double_tap');
    const halfVolley = mod('half_volley');
    const backboard = mod('backboard');
    const xg = new Map(analysis.xg.players.map((p) => [keyOf(p.player_id), p.stats ?? {}]));
    const metaByKey = new Map((analysis.players_meta ?? []).map((p) => [keyOf(p.player_id), p]));
    const heat = new Map(analysis.heatmaps.players.map((p) => [keyOf(p.player_id), p.grid]));

    const eventCount = (moduleName: string, field = 'player') => {
        const counts = new Map<string, number>();
        for (const e of (m[moduleName]?.events ?? []) as Record<string, unknown>[]) {
            const k = keyOf(e[field] ?? e.player_id);
            counts.set(k, (counts.get(k) ?? 0) + 1);
        }
        return counts;
    };
    const flipResets = eventCount('flip_reset');
    const airDribbles = eventCount('air_dribble');

    // Boost pad usage per player.
    const pads = new Map<string, Record<string, number>>();
    for (const e of (m.boost?.pickup_events ?? []) as Record<string, unknown>[]) {
        if (e.activity && e.activity !== 'active') continue;
        const p = vec(e.player_position);
        const pad = nearestPad(p.x ?? 0, p.y ?? 0, e.pad_type === 'big');
        const k = keyOf(e.player_id);
        const rec = pads.get(k) ?? {};
        rec[pad] = (rec[pad] ?? 0) + 1;
        pads.set(k, rec);
    }

    // Score & result.
    const blueScore = n(h.Team0Score);
    const orangeScore = n(h.Team1Score);
    const winner =
        h.WinningTeam === 0 || h.WinningTeam === 1 ? (h.WinningTeam as number) : blueScore >= orangeScore ? 0 : 1;
    const duration = n(h.TotalSecondsPlayed, analysis.activity?.live_play_seconds ?? 0);
    // Regulation can run a few seconds past 5:00 (the ball has to land), so the
    // clock alone can't tell us about overtime. An OT game ends on a golden goal:
    // past regulation, decided by one, with the last goal right at the end.
    const headerGoals = (Array.isArray(h.Goals) ? h.Goals : []) as { frame?: number }[];
    const lastGoalFrame = n(headerGoals.at(-1)?.frame, -1);
    const endsOnGoal = lastGoalFrame >= 0 && n(h.NumFrames) - lastGoalFrame <= 150;
    const overtime = duration > REGULATION && endsOnGoal && Math.abs(blueScore - orangeScore) === 1;

    // Players.
    const roster: { meta: MetaPlayer; team: number }[] = [
        ...(analysis.replay_meta.team_zero ?? []).map((meta) => ({ meta, team: 0 })),
        ...(analysis.replay_meta.team_one ?? []).map((meta) => ({ meta, team: 1 }))
    ];
    if (roster.length === 0) throw new Error('Replay has no players');

    const people = await Promise.all(
        roster.map(async ({ meta }) => {
            const { platform, platformId } = identity(meta.remote_id);
            return prisma.player.upsert({
                where: { platform_platformId: { platform, platformId } },
                create: { platform, platformId, name: meta.name },
                update: { name: meta.name },
                select: { id: true }
            });
        })
    );

    const lines = roster.map(({ meta, team }, i) => {
        const k = keyOf(meta.remote_id);
        const c = core.get(k) ?? {};
        const hs = (meta.stats ?? {}) as Record<string, unknown>;
        const b = boost.get(k) ?? {};
        const mv = movement.get(k) ?? {};
        const ps = positioning.get(k) ?? {};
        const rot = rotation.get(k) ?? {};
        const t = touch.get(k) ?? {};
        const pa = pass.get(k) ?? {};
        const ff = fifty.get(k) ?? {};
        const ko = kickoff.get(k) ?? {};
        const bu = bump.get(k) ?? {};
        const de = demo.get(k) ?? {};
        const wh = whiff.get(k) ?? {};
        const x = xg.get(k) ?? {};
        const sf = speedFlip.get(k) ?? {};
        const pm = metaByKey.get(k);
        // Newer builds carry the game's own counter (resets gained); otherwise used resets.
        const gameResets = pm?.game_stats?.flip_resets;
        const bTracked = n(b.tracked_time);
        const mTracked = n(mv.tracked_time);
        const pTracked = n(ps.tracked_time);

        const raw: Record<string, Stats> = {};
        for (const [name, module] of Object.entries(m)) {
            const s = byPlayer(module).get(k);
            if (s) raw[name] = s;
        }

        return {
            id: randomUUID(),
            gameId,
            playerId: people[i].id,
            team,
            name: meta.name,
            won: team === winner,
            score: n(c.score, n(hs.Score)),
            goals: n(c.goals, n(hs.Goals)),
            assists: n(c.assists, n(hs.Assists)),
            saves: n(c.saves, n(hs.Saves)),
            shots: n(c.shots, n(hs.Shots)),
            xg: typeof x.xg === 'number' ? round(x.xg as number, 4) : null,
            threatAdded: typeof x.threat_added === 'number' ? round(x.threat_added as number, 4) : null,

            bpm: round(div(n(b.amount_used) / BOOST, bTracked / 60), 2),
            avgBoost: round(div(n(b.boost_integral), bTracked) / BOOST, 2),
            boostCollected: round(n(b.amount_collected) / BOOST, 1),
            boostStolen: round(n(b.amount_stolen) / BOOST, 1),
            boostUsed: round(n(b.amount_used) / BOOST, 1),
            boostOverfill: round(n(b.overfill_total) / BOOST, 1),
            boostUsedSupersonic: round(n(b.amount_used_while_supersonic) / BOOST, 1),
            bigPads: n(b.big_pads_collected),
            smallPads: n(b.small_pads_collected),
            bigPadsStolen: n(b.big_pads_stolen),
            smallPadsStolen: n(b.small_pads_stolen),
            timeZeroBoost: round(n(b.time_zero_boost)),
            timeFullBoost: round(n(b.time_hundred_boost)),
            timeBoost0to25: round(n(b.time_boost_0_25)),
            timeBoost25to50: round(n(b.time_boost_25_50)),
            timeBoost50to75: round(n(b.time_boost_50_75)),
            timeBoost75to100: round(n(b.time_boost_75_100)),

            trackedTime: round(mTracked),
            avgSpeed: round(div(n(mv.speed_integral), mTracked), 1),
            distance: round(n(mv.total_distance), 0),
            timeSupersonic: round(n(mv.time_supersonic_speed)),
            timeBoostSpeed: round(n(mv.time_boost_speed)),
            timeSlow: round(n(mv.time_slow_speed)),
            timeGround: round(n(mv.time_on_ground)),
            timeLowAir: round(n(mv.time_low_air)),
            timeHighAir: round(n(mv.time_high_air)),
            powerslides: n(powerslide.get(k)?.press_count),
            powerslideTime: round(n(powerslide.get(k)?.total_duration)),

            timeDefThird: round(n(ps.time_defensive_third)),
            timeNeutralThird: round(n(ps.time_neutral_third)),
            timeOffThird: round(n(ps.time_offensive_third)),
            timeDefHalf: round(n(ps.time_defensive_half)),
            timeOffHalf: round(n(ps.time_offensive_half)),
            timeBehindBall: round(n(ps.time_behind_ball)),
            timeInFrontBall: round(n(ps.time_in_front_of_ball)),
            timeMostBack: round(n(ps.time_most_back)),
            timeMostForward: round(n(ps.time_most_forward)),
            timeClosestToBall: round(n(ps.time_closest_to_ball_team)),
            timeFarthestFromBall: round(n(ps.time_farthest_from_ball)),
            avgDistToBall: round(div(n(ps.sum_distance_to_ball), pTracked), 1),
            avgDistToMates: round(div(n(ps.sum_distance_to_teammates), pTracked - n(ps.time_no_teammates)), 1),
            timeHasPossession: round(n(ps.time_has_possession)),

            timeFirstMan: round(n(rot.time_first_man)),
            timeSecondMan: round(n(rot.time_second_man)),
            timeThirdMan: round(n(rot.time_third_man)),

            touches: n(t.touch_count),
            aerialTouches: n(t.aerial_touch_count),
            highAerialTouches: n(t.high_aerial_touch_count),
            wallTouches: n(t.wall_touch_count),
            hardHits: n(t.hard_hit_count),
            firstTouches: n(t.first_touch_count),
            ballAdvance: round(n(t.total_ball_advance_distance), 0),
            maxHitSpeed: round(n(t.max_ball_speed_change), 0),

            passes: n(pa.completed_pass_count),
            passesReceived: n(pa.received_pass_count),
            passDistance: round(n(pa.total_pass_distance), 0),
            centers: n(center.get(k)?.count),
            oneTimers: n(oneTimer.get(k)?.count),

            fiftyWins: n(ff.wins),
            fiftyLosses: n(ff.losses),
            fiftyNeutral: n(ff.neutral_outcomes),
            kickoffs: n(ko.count),
            kickoffWins: n(ff.kickoff_wins),
            kickoffLosses: n(ff.kickoff_losses),
            bumps: n(bu.bumps_inflicted),
            bumpsTaken: n(bu.bumps_taken),
            demos: n(de.demos_inflicted),
            demosTaken: n(de.demos_taken),
            whiffs: n(wh.whiff_count),
            beatenToBall: n(wh.beaten_to_ball_count),

            flicks: n(flick.get(k)?.count),
            flipResets: typeof gameResets === 'number' ? gameResets : (flipResets.get(k) ?? 0),
            airDribbles: airDribbles.get(k) ?? 0,
            wallAerials: n(wallAerial.get(k)?.count),
            speedFlips: n(speedFlip.get(k)?.count),
            wavedashes: n(wavedash.get(k)?.count),
            halfFlips: n(halfFlip.get(k)?.count),

            concededLastBack: 0,
            caughtAhead: n(c.caught_ahead_of_play_on_conceded_goals),
            concededLowBoost: 0,
            timeDemolished: round(n(ps.time_demolished)),
            timeShadowDefense: round(n(ps.time_shadow_defense)),

            kickoffGoals: n(c.kickoff_goal_count),
            counterGoals: n(c.counter_attack_goal_count),
            pressureGoals: n(c.sustained_pressure_goal_count),
            winningGoals: 0,
            equalizers: 0,
            clutchGoals: 0,
            otGoals: 0,

            kickoffFakes: n(ko.fakes),
            kickoffCheats: n(ko.support_cheats),
            kickoffGoBoost: n(ko.support_go_for_boosts),
            kickoffBoostAfter:
                n(ko.boost_after_sample_count) > 0
                    ? round(n(ko.cumulative_boost_after) / n(ko.boost_after_sample_count) / BOOST, 1)
                    : null,
            speedFlipQuality:
                n(sf.quality_sample_count) > 0 ? round(n(sf.cumulative_quality) / n(sf.quality_sample_count), 3) : null,
            speedFlipsClean: n(sf.clean_count),

            carries: n(carry.get(k)?.carry_count),
            carryTime: round(n(carry.get(k)?.total_carry_time)),
            longestCarry: round(n(carry.get(k)?.longest_carry_time)),
            controlTime: round(n(control.get(k)?.total_time)),
            doubleTaps: n(doubleTap.get(k)?.count),
            halfVolleys: n(halfVolley.get(k)?.count),
            backboards: n(backboard.get(k)?.count),
            mustyFlicks: 0,

            firstManStints: n(rot.first_man_stint_count),
            longestFirstMan: round(n(rot.longest_first_man_stint_time)),

            rating: null as number | null,
            ...EMPTY_PLAY_COLUMNS,

            loadout: pm?.loadout
                ? ({
                      items: namedLoadout(pm),
                      car: productName(pm.loadout.items.body?.id) ?? null,
                      teamPaint: pm.team_paint ?? null,
                      title: pm.title ?? null,
                      platform: pm.platform ?? null,
                      partyLeader: pm.party_leader ? keyOf(pm.party_leader) : null
                  } as unknown as Json)
                : undefined,
            camera: pm?.camera ? (pm.camera as unknown as Json) : undefined,
            ping: pm?.ping ? round(pm.ping.avg_ms, 1) : null,

            heatmap: (heat.get(k) ?? null) as Json,
            boostPads: (pads.get(k) ?? {}) as Json,
            raw: raw as unknown as Json,
            mvp: false,
            _key: k
        };
    });

    // MVP: top score on the winning side (Rocket League's own rule).
    const winners = lines.filter((l) => l.won).sort((a, b) => b.score - a.score);
    if (winners[0]) winners[0].mvp = true;

    const lineByKey = new Map(lines.map((l) => [l._key, l.id]));
    const pid = (id: unknown) => (id == null ? null : (lineByKey.get(keyOf(id)) ?? null));
    const { rows: events, strike } = buildEvents(analysis, gameId, pid);
    const ratingCal = await getRatingCalibration();
    const notes = annotateGoals(events, { winner, overtime, strikeTime: strike });
    for (const l of lines) {
        const t = notes.perPlayer.get(l.id);
        if (t) {
            l.winningGoals = t.winning;
            l.equalizers = t.equalizers;
            l.clutchGoals = t.clutch;
            l.otGoals = t.ot;
            l.concededLastBack = t.lastBack;
            l.concededLowBoost = t.lowBoost;
        }
        l.mustyFlicks = events.filter((e) => e.type === 'flick' && e.playerId === l.id && e.tags.includes('musty')).length;
    }
    // Play-by-play (parser v3+): rating moments, turnovers, rotation errors, save
    // difficulty, xG on shot/goal/save/whiff rows, missed open nets.
    const plays = playsForIngest(analysis, winner, (k) => lineByKey.get(k) ?? null);
    plays.enrich(events);
    events.push(...(plays.missRows(gameId) as EventRow[]).map((r) => ({ ...r, tags: [...(r.tags as string[])] })));
    events.push(...(plays.teamRows(gameId) as EventRow[]).map((r) => ({ ...r, tags: [] })));
    for (const l of lines) {
        Object.assign(l, plays.columns.get(l._key) ?? {});
        l.rating = performanceRating(l, duration, ratingCal, n(h.TeamSize, roster.length / 2));
    }

    const teamStats = (team: 0 | 1) => {
        const side = team === 0 ? 'team_zero' : 'team_one';
        const possession = (m.possession?.stats as { labeled_time?: { entries?: { labels: { key: string; value: string }[]; value: number }[] } })
            ?.labeled_time?.entries;
        const possessionSeconds = (possession ?? [])
            .filter((e) => e.labels.some((l) => l.key === 'possession_state' && l.value === side))
            .reduce((s, e) => s + e.value, 0);
        const xgTeam = analysis.xg.teams.find((t) => t.is_team_0 === (team === 0))?.stats ?? null;
        return {
            possession: round(possessionSeconds, 2),
            xg: typeof xgTeam?.xg === 'number' ? round(xgTeam.xg as number, 4) : null,
            threat: typeof xgTeam?.threat_integral === 'number' ? round(xgTeam.threat_integral as number, 4) : null,
            core: (m.core?.[side] ?? null) as Json,
            boost: (m.boost?.[side] ?? null) as Json,
            movement: (m.movement?.[side] ?? null) as Json,
            positioning: (m.positioning?.[side] ?? null) as Json,
            pass: (m.pass?.[side] ?? null) as Json
        } as Json;
    };

    const mapCode = h.MapName ? String(h.MapName) : null;
    const gameData = {
        guid,
        fileName: input.fileName ?? null,
        rawKey: input.rawKey ?? null,
        analysisKey: input.analysisKey ?? null,
        analysisVersion: analysis.version,
        ingestVersion: ingestVersionOf(analysis.version),
        parser: analysis.parser,
        rawSize: input.rawSize ?? null,
        playedAt: playedAt(h),
        mapCode,
        mapName: mapName(mapCode),
        matchType: String(h.MatchType ?? 'Unknown'),
        teamSize: n(h.TeamSize, Math.max(analysis.replay_meta.team_zero.length, analysis.replay_meta.team_one.length)),
        buildVersion: h.BuildVersion ? String(h.BuildVersion) : null,
        duration: round(duration, 2),
        liveSeconds: round(n(analysis.activity?.live_play_seconds), 2),
        overtime,
        overtimeSeconds: overtime ? round(duration - REGULATION, 2) : null,
        blueScore,
        orangeScore,
        winner,
        forfeit: !overtime && duration < REGULATION - 5,
        blueStats: teamStats(0),
        orangeStats: teamStats(1),
        momentum: analysis.momentum as unknown as Json,
        ballHeatmap: analysis.heatmaps.ball as unknown as Json,
        comeback: notes.comeback,
        maxDeficit: notes.maxDeficit,
        processedAt: new Date()
    };

    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- strip the lookup key
    const playerRows = lines.map(({ _key, ...row }) => row);
    await prisma.$transaction([
        ...(existing ? [prisma.game.delete({ where: { id: gameId } })] : []),
        prisma.game.create({ data: { id: gameId, ...gameData } }),
        prisma.gamePlayer.createMany({ data: playerRows }),
        prisma.gameEvent.createMany({ data: events })
    ]);

    return { status: existing ? 'replaced' : 'created', gameId };
}

type EventRow = Omit<Prisma.GameEventCreateManyInput, 'tags'> & { tags: string[] };

function buildEvents(
    analysis: Analysis,
    gameId: string,
    pid: (id: unknown) => string | null
): { rows: EventRow[]; strike: Map<EventRow, number> } {
    const m = analysis.modules;
    const rows: EventRow[] = [];
    const list = (mod: string, key = 'events') => (m[mod]?.[key] ?? []) as Record<string, unknown>[];
    const team = (isTeam0: unknown) => (isTeam0 === true ? 0 : isTeam0 === false ? 1 : null);
    const base = (e: Record<string, unknown>) => ({
        gameId,
        time: round(n(e.time ?? e.sample_time ?? e.start_time), 3),
        frame: Math.round(n(e.frame ?? e.sample_frame ?? e.start_frame))
    });
    const at = (v: unknown) => {
        const p = vec(v);
        return { x: p.x ?? null, y: p.y ?? null, z: p.z ?? null };
    };
    const ballAt = (v: unknown) => {
        const p = vec(v);
        return { ballX: p.x ?? null, ballY: p.y ?? null, ballZ: p.z ?? null };
    };
    const tagValues = (tags: unknown) =>
        Array.isArray(tags)
            ? tags.map((t) => (t && typeof t === 'object' ? String((t as { value?: unknown }).value) : String(t)))
            : [];

    // Goals, shots, saves, assists — enriched with goal context.
    const timeline = list('core', 'timeline');
    const contexts = list('core', 'goal_context');
    const assists = timeline.filter((e) => e.kind === 'Assist');
    for (const e of timeline) {
        const kind = String(e.kind ?? '').toLowerCase();
        if (kind === 'assist') continue;
        const row: EventRow = {
            ...base(e),
            type: kind,
            playerId: pid(e.player_id),
            team: team(e.is_team_0),
            ...at(e.player_position),
            tags: []
        };
        if (kind === 'goal') {
            const frame = n(e.frame);
            const ctx = contexts.find((c) => Math.abs(n(c.frame) - frame) <= 3);
            const assist = assists.find((a) => Math.abs(n(a.frame) - frame) <= 3);
            row.targetId = assist ? pid(assist.player_id) : null;
            if (ctx) {
                Object.assign(row, ballAt(ctx.ball_position));
                row.value = round(n(ctx.ball_speed_at_goal), 1);
                row.tags = [String(ctx.goal_buildup ?? 'other')];
                row.data = {
                    airTime: round(n(ctx.ball_air_time_before_goal), 2),
                    defendingMostBack: pid(ctx.defending_team_most_back_player),
                    shot: goalShotFor(analysis, contexts.indexOf(ctx), pid),
                    players: ((ctx.players ?? []) as Record<string, unknown>[]).map((p) => ({
                        id: pid(p.player),
                        team: team(p.is_team_0),
                        boost: round(n(p.boost_amount) / BOOST, 1),
                        avgBoostLeadup: round(n(p.average_boost_in_leadup) / BOOST, 1),
                        mostBack: p.is_most_back === true,
                        ...vec(p.position)
                    }))
                } as Json;
            }
        }
        rows.push(row);
    }

    for (const e of list('touch')) {
        rows.push({
            ...base(e),
            type: 'touch',
            playerId: pid(e.player),
            team: team(e.is_team_0),
            ...at(e.player_position),
            ...ballAt(e.ball_position),
            value: round(n(e.ball_speed_change), 1),
            tags: [...tagValues(e.tags), ...(e.role ? [`role:${e.role}`] : []), ...(e.play_depth ? [`depth:${e.play_depth}`] : [])]
        });
    }

    for (const e of list('pass')) {
        const to = vec(e.receiver_position);
        rows.push({
            ...base(e),
            type: 'pass',
            playerId: pid(e.passer),
            targetId: pid(e.receiver),
            team: team(e.is_team_0),
            ...at(e.passer_position),
            value: round(n(e.ball_travel_distance), 0),
            tags: e.pass_kind ? [String(e.pass_kind)] : [],
            data: { to, advance: round(n(e.ball_advance_distance), 0), duration: round(n(e.duration), 2) } as Json
        });
    }

    for (const e of list('fifty_fifty')) {
        const winTeam = team(e.winning_team_is_team_0);
        rows.push({
            gameId,
            type: 'fifty',
            time: round(n(e.start_time), 3),
            frame: Math.round(n(e.start_frame)),
            playerId: pid(e.team_zero_player),
            targetId: pid(e.team_one_player),
            team: winTeam,
            ...at(e.midpoint),
            tags: e.is_kickoff ? ['kickoff'] : [],
            data: { possessionTeam: team(e.possession_team_is_team_0) } as Json
        });
    }

    for (const e of list('kickoff')) {
        rows.push({
            gameId,
            type: 'kickoff',
            time: round(n(e.start_time), 3),
            frame: Math.round(n(e.start_frame)),
            playerId: pid(e.advantage_player),
            team: team(e.advantage_team_is_team_0),
            value: round(n(e.exit_speed), 0),
            tags: e.advantage ? [String(e.advantage)] : []
        });
    }

    for (const e of list('demo', 'demolitions')) {
        rows.push({
            ...base(e),
            type: 'demo',
            playerId: pid(e.attacker),
            targetId: pid(e.victim),
            team: team(e.attacker_is_team_0),
            ...at(e.victim_position),
            tags: [],
            data: { attacker: vec(e.attacker_position) } as Json
        });
    }

    for (const e of list('bump')) {
        rows.push({
            ...base(e),
            type: 'bump',
            playerId: pid(e.initiator),
            targetId: pid(e.victim),
            team: team(e.initiator_is_team_0),
            ...at(e.victim_position),
            value: round(n(e.strength), 0),
            tags: e.is_team_bump ? ['team'] : []
        });
    }

    for (const e of list('whiff')) {
        rows.push({
            ...base(e),
            type: 'whiff',
            playerId: pid(e.player),
            targetId: pid(e.disrupted_by),
            team: team(e.is_team_0),
            ...at(e.player_position),
            value: round(n(e.closest_approach_distance), 0),
            tags: [String(e.kind ?? 'whiff'), ...(e.aerial ? ['aerial'] : [])]
        });
    }

    // Mechanics & playmaking moments.
    for (const [mod, type] of [
        ['flick', 'flick'],
        ['flip_reset', 'flip_reset'],
        ['air_dribble', 'air_dribble'],
        ['center', 'center'],
        ['one_timer', 'one_timer'],
        ['wall_aerial_shot', 'wall_shot']
    ] as const) {
        for (const e of list(mod)) {
            rows.push({
                ...base(e),
                type,
                playerId: pid(e.player ?? e.player_id),
                team: team(e.is_team_0),
                ...at(e.player_position),
                ...ballAt(e.ball_position),
                value: e.ball_speed_change != null ? round(n(e.ball_speed_change), 1) : null,
                tags: [e.kind, e.direction].filter(Boolean).map(String)
            });
        }
    }

    const strike = anchorShotsToTouches(rows);
    return { rows, strike };
}

/**
 * Shot/save/goal stat events fire when the game *credits* them, often a second
 * or more after the ball was struck, so their player position isn't where the
 * shot came from. Move each to the ball position at that player's last touch
 * (within 4s before), which is what a shot map should plot.
 */
function anchorShotsToTouches(rows: EventRow[]): Map<EventRow, number> {
    const strike = new Map<EventRow, number>();
    const touches = new Map<string, EventRow[]>();
    for (const r of rows) {
        if (r.type !== 'touch' || !r.playerId || r.ballX == null) continue;
        const list = touches.get(r.playerId) ?? [];
        list.push(r);
        touches.set(r.playerId, list);
    }
    for (const list of touches.values()) list.sort((a, b) => a.time - b.time);
    for (const r of rows) {
        if ((r.type !== 'shot' && r.type !== 'save' && r.type !== 'goal') || !r.playerId) continue;
        const touch = (touches.get(r.playerId) ?? [])
            .filter((t) => t.time <= r.time + 0.1 && t.time >= r.time - 4)
            .at(-1);
        if (!touch) continue;
        strike.set(r, touch.time);
        r.x = touch.ballX;
        r.y = touch.ballY;
        r.z = touch.ballZ;
        // Goals keep their goal-line ball position; shots and saves get the strike point.
        if (r.type !== 'goal') Object.assign(r, { ballX: touch.ballX, ballY: touch.ballY, ballZ: touch.ballZ });
    }
    return strike;
}
