/**
 * Read-only tools the chat can call. Each wraps an existing query and returns
 * compact JSON. No free-form queries: the model only picks names and stats.
 */
import { tool } from 'ai';
import { z } from 'zod';
import { getOverview, type StatRecord } from '@/lib/aggregate';
import { getGoalProfiles, getPairings, getSessions } from '@/lib/insights';
import { FEATURE, FEATURES } from '../features';
import type { Analysis } from '../index';
import { EVIDENCE_LABEL } from '../stats';
import { groupContext, nightContext, playerContext, r1, r2, splitLine } from './context';

const STATS = ['rating', 'winRate', 'skillAdjustedWin', ...FEATURES.map((f) => f.key)] as const;

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function buildTools(a: Analysis) {
    const find = (name: string) => {
        const n = norm(name);
        return (
            a.players.find((p) => norm(p.name) === n) ??
            a.players.find((p) => norm(p.name).startsWith(n)) ??
            a.players.find((p) => n.length >= 3 && norm(p.name).includes(n)) ??
            null
        );
    };
    const unknown = (name: string) => ({ error: `No player called "${name}". Players: ${a.players.map((p) => p.name).join(', ')}` });

    return {
        listPlayers: tool({
            description: 'Every player with games played, win rate and average match rating (out of 10). Call this first if unsure of names.',
            inputSchema: z.object({}),
            execute: async () => ({
                totals: { games: a.totals.games, nights: a.totals.nights, sample: a.totals.sample },
                players: a.means.map((m) => ({ name: m.name, games: m.games, wins: m.wins, winPct: r1((m.wins / m.games) * 100), avgRating: r2(m.rating) }))
            })
        }),
        playerReport: tool({
            description:
                "Full profile of one player vs the group: rating and what drives it, form, consistency, playstyle archetype, per-game stats with group rank, what happens in their wins vs losses, teammates (with chemistry vs expectation), opponents, and how they score.",
            inputSchema: z.object({ name: z.string().describe('Player name (case-insensitive, prefix ok)') }),
            execute: async ({ name }) => {
                const p = find(name);
                return p ? await playerContext(a, p.id) : unknown(name);
            }
        }),
        leaderboard: tool({
            description: `Rank every player on one stat (per-game averages; counts are per 5 minutes, time stats are % shares). Stats: ${STATS.join(', ')}. Use e.g. saves/defThird/behind for defending, goals/shots/xg for attacking, passes for playmaking, demos for aggression.`,
            inputSchema: z.object({ stat: z.enum(STATS), lowestFirst: z.boolean().optional() }),
            execute: async ({ stat, lowestFirst }) => {
                const rows = a.means.map((m) => {
                    const s = a.duos.strengths.find((x) => x.playerId === m.playerId);
                    const v = stat === 'rating' ? m.rating : stat === 'winRate' ? (m.wins / m.games) * 100 : stat === 'skillAdjustedWin' ? (s?.impact ?? null) : m.means[stat];
                    return { name: m.name, games: m.games, v };
                });
                const sorted = rows.filter((r) => r.v != null).sort((x, y) => (lowestFirst ? x.v! - y.v! : y.v! - x.v!));
                const f = FEATURE[stat];
                return {
                    stat: f ? `${f.label} (${f.unit})` : stat === 'rating' ? 'Average match rating (out of 10)' : stat === 'winRate' ? 'Win %' : 'Skill-adjusted win % (with average teammates vs average opponents)',
                    rows: sorted.map((r, i) => ({ rank: i + 1, name: r.name, games: r.games, value: f ? f.fmt(r.v!) : r1(r.v) }))
                };
            }
        }),
        pair: tool({
            description: 'Two players: their record as teammates (with chemistry vs what their individual strengths predict) and head-to-head as opponents.',
            inputSchema: z.object({ a: z.string(), b: z.string() }),
            execute: async (input) => {
                const pa = find(input.a);
                const pb = find(input.b);
                if (!pa) return unknown(input.a);
                if (!pb) return unknown(input.b);
                const pairings = await getPairings();
                const together = pairings.together.find((x) => (x.a.playerId === pa.id && x.b.playerId === pb.id) || (x.a.playerId === pb.id && x.b.playerId === pa.id));
                const vs = pairings.against.find((x) => x.a.playerId === pa.id && x.b.playerId === pb.id);
                const chem = a.duos.duos.find((d) => (d.a.playerId === pa.id && d.b.playerId === pb.id) || (d.a.playerId === pb.id && d.b.playerId === pa.id));
                return {
                    together: together
                        ? {
                              games: together.games,
                              wins: together.wins,
                              goalsFor: together.goalsFor,
                              goalsAgainst: together.goalsAgainst,
                              expectedWins: r1(chem?.expected),
                              chemistryPts: r1(chem?.chemistry),
                              evidence: chem ? EVIDENCE_LABEL[chem.evidence].toLowerCase() : null,
                              ratingVsUsual: { [pa.name]: together.a.playerId === pa.id ? together.ratingDeltaA : together.ratingDeltaB, [pb.name]: together.a.playerId === pa.id ? together.ratingDeltaB : together.ratingDeltaA }
                          }
                        : 'Never teamed up',
                    headToHead: vs ? { games: vs.games, [`${pa.name} wins`]: vs.wins, [`${pb.name} wins`]: vs.games - vs.wins } : 'Never played against each other'
                };
            }
        }),
        nights: tool({
            description: 'Recent nights (sessions) newest first: date, games, each player\'s W-L and rating, series results. Pass detail=true with index (0 = latest) for a game-by-game breakdown of one night.',
            inputSchema: z.object({ limit: z.number().int().min(1).max(10).optional(), index: z.number().int().min(0).max(50).optional(), detail: z.boolean().optional() }),
            execute: async ({ limit, index, detail }) => {
                const sessions = await getSessions();
                if (detail) {
                    const s = sessions[index ?? 0];
                    return s ? await nightContext(s) : { error: 'No such night' };
                }
                return sessions.slice(0, limit ?? 5).map((s) => ({
                    date: s.start.toISOString().slice(0, 10),
                    games: s.games.length,
                    players: s.players.map((p) => `${p.name} ${p.wins}-${p.games - p.wins}, rating ${p.rating ?? '–'}`),
                    series: s.series.length
                }));
            }
        }),
        goalProfiles: tool({
            description: 'How players score: goal styles (aerial, flick, power…), assisted vs solo, clutch goals (game winners, equalizers, overtime). Optional name for one player.',
            inputSchema: z.object({ name: z.string().optional() }),
            execute: async ({ name }) => {
                const p = name ? find(name) : null;
                if (name && !p) return unknown(name);
                const profiles = await getGoalProfiles();
                return profiles
                    .filter((g) => !p || g.playerId === p.id)
                    .map((g) => ({
                        name: g.name,
                        goals: g.goals,
                        main: g.main,
                        signature: g.signature ? { style: g.signature.style, timesGroupRate: r1(g.signature.vsGroup) } : null,
                        styles: Object.fromEntries(Object.entries(g.styles).filter(([, n]) => n > 0)),
                        assisted: g.assisted,
                        solo: g.solo,
                        clutch: Object.fromEntries(Object.entries(g.clutch).filter(([, n]) => n > 0)),
                        fastestMph: g.list.reduce((m, x) => Math.max(m, x.speed ?? 0), 0) ? Math.round(g.list.reduce((m, x) => Math.max(m, x.speed ?? 0), 0) * 0.0223694) : null
                    }));
            }
        }),
        records: tool({
            description: 'All-time single-game records (most goals, saves, hardest hit, best rating…) and game records (biggest win, comebacks).',
            inputSchema: z.object({}),
            execute: async () => {
                const o = await getOverview('all');
                const fmt = (r: StatRecord | null) => (r ? { value: r.display, who: r.who.map((w) => w.name).join(', '), date: r.game?.playedAt.toISOString().slice(0, 10) } : null);
                const all = (rec: object) => Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, fmt(v as StatRecord | null)]));
                return { singleGame: all(o.lineRecords), goals: all(o.goalRecords), games: all(o.gameRecords), streaks: all(o.achievements) };
            }
        }),
        analysis: tool({
            description:
                'Group-level statistics: whatWins (stats that separate wins from losses, per player), duos (chemistry vs expectation), form (hot/cold), consistency (rating spread), archetypes (playstyle clusters), nights (warm-up/fatigue by game number), scoring (first goal, leads, comebacks, goals by minute), finishing (goals vs xG).',
            inputSchema: z.object({ section: z.enum(['whatWins', 'duos', 'form', 'consistency', 'archetypes', 'nights', 'scoring', 'finishing']) }),
            execute: async ({ section }) => {
                const g = groupContext(a);
                switch (section) {
                    case 'whatWins':
                        return { group: g.whatWinsGroup, players: a.wins.players.map((p) => ({ name: p.name, games: p.games, splits: p.splits.map((s) => splitLine(p.name, s)) })) };
                    case 'duos':
                        return { duos: g.duos, strengths: a.duos.strengths.map((s) => ({ name: s.name, games: s.games, winPct: r1(s.winRate), skillAdjustedWinPct: r1(s.impact) })) };
                    case 'form':
                        return g.players.map((p) => ({ name: p.name, ...p.form }));
                    case 'consistency':
                        return a.form.consistency.map((c) => ({ name: c.name, games: c.games, avg: r2(c.mean), sd: r2(c.sd), floor: r1(c.floor), ceiling: r1(c.ceiling), best: r1(c.max), worst: r1(c.min) }));
                    case 'archetypes':
                        return { archetypes: g.archetypes, players: g.players.map((p) => ({ name: p.name, archetype: p.archetype, standout: p.standout })), styleShifts: g.styleShifts };
                    case 'nights':
                        return { ...g.nights, byGameNumber: a.nights.buckets.map((b) => ({ game: b.label, games: b.games, avgRating: r2(b.rating), vsUsual: r2(b.vsUsual), goalsPerGame: r1(b.goals) })) };
                    case 'scoring':
                        return g.scoring;
                    case 'finishing':
                        return g.finishing;
                }
            }
        })
    };
}
