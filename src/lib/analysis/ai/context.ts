/**
 * Compact JSON of the real numbers, for Claude to write from (and for the chat
 * tools to return). Rounded, short keys, no ids the model doesn't need.
 */
import { minGamesFor } from '../../minGames';
import { CHEM_MIN_GAMES, CHEM_SOLID_GAMES } from '@/lib/chemistry';
import { getGoalProfiles, getPairings, getRatingBreakdown, getSessionDetail, getSessions, type Session } from '@/lib/insights';
import { RATING_EVENTS } from '@/lib/rating';
import { POWER_MEAN, POWER_SHRINK_GAMES } from '@/lib/power';
import { FEATURE, FEATURES } from '../features';
import type { Analysis } from '../index';
import { EVIDENCE_LABEL, mean } from '../stats';

export const r1 = (v: number | null | undefined): number | null => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
export const r2 = (v: number | null | undefined): number | null => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);
const pct = (k: number, n: number) => (n ? Math.round((k / n) * 100) : null);
const ev = (e: keyof typeof EVIDENCE_LABEL) => EVIDENCE_LABEL[e].toLowerCase();

export function splitLine(name: string, s: Analysis['wins']['group'][number]) {
    return {
        player: name,
        stat: s.label,
        when: `${name} ${s.more} than usual`,
        winPctAbove: pct(s.above.wins, s.above.games),
        gamesAbove: s.above.games,
        winPctBelow: pct(s.below.wins, s.below.games),
        gamesBelow: s.below.games,
        evidence: ev(s.evidence)
    };
}

/** One duo's chemistry for Claude (chemistry.ts): the 0–100 score, results vs expected, and the plain-words read. */
export function duoLine(d: Analysis['duos']['duos'][number]) {
    return {
        duo: `${d.a.name} + ${d.b.name}`,
        mode: `${d.mode}v${d.mode}`,
        games: d.games,
        wins: d.wins,
        chemistry: d.score == null ? `not rated yet (needs 5 games)` : `${d.score}/100 ± ${d.pm ?? '?'}${d.early ? ' (early, under 10 games)' : ''}`,
        teamPlay: d.teamPlay == null ? null : `${d.teamPlay}/100 ± ${d.teamPlayPm ?? '?'}`,
        pillarsVsAverage: d.score == null ? undefined : Object.fromEntries(d.pillars.map((p) => [p.label, p.z >= 0.1 ? 'better' : p.z <= -0.1 ? 'worse' : 'average'])),
        goalsPerGameVsExpected: r2(d.vsExpected),
        strength: d.strength,
        friction: d.friction,
        read: d.summary
    };
}

/** The whole group's teamwork, for the Teams page TL;DR. */
export function teamsContext(a: Analysis) {
    const c = a.chemistry;
    return {
        note: `Two scores, both 0–100 where 50 is an ordinary pairing in this group. Team play is how well the pair plays together: seven pillars from the replays (structure: last man, dives, open net, support; rotation & challenge order: right man, same-ball clashes, hesitations, ball-side exits; defending together: stagger, cover; link-up & pressure; transitions; resources & set plays: boost sharing, kickoffs; results vs expected). Chemistry is the part that is about the pairing itself: what is left once each player’s usual level with anyone and the opponents are taken out. Both carry a ± from resampling their games; differences inside the ± are noise. Under ${CHEM_MIN_GAMES} games together there is no score; under ${CHEM_SOLID_GAMES} it is early.`,
        games: a.totals.games,
        duos: a.duos.duos.map((d) => duoLine(d)),
        trios: c.trios.map((t) => ({ trio: t.players.map((p) => p.name).join(' + '), games: t.games, wins: t.wins, chemistry: t.score == null ? 'not rated yet (needs 8 games)' : `${t.score}/100`, read: t.summary }))
    };
}

/** One player's Power for Claude: the 1–99 group overall, its rank and the two parts. */
export function powerLine(a: Analysis, playerId: string) {
    const r = a.power.rows.find((x) => x.playerId === playerId);
    if (!r) return null;
    if (r.power == null) return { power: `not rated yet (needs ${r.needs} more ${r.needs === 1 ? 'game' : 'games'})` };
    const band = a.power.bands[playerId];
    const tier = band ? Object.entries(a.power.bands).filter(([, b]) => b.tier === band.tier).map(([id]) => id) : [];
    const nameOf = (id: string) => a.players.find((p) => p.id === id)?.name ?? '?';
    return {
        power: r.power,
        powerRank: `${r.rank} of ${a.power.of}`,
        early: r.early || undefined,
        ...(band
            ? {
                  powerLikelyRange80: `${band.low}–${band.high}`,
                  rankLikelyRange80: band.rankLow === band.rankHigh ? `#${band.rankLow}` : `#${band.rankLow}–#${band.rankHigh}`,
                  chanceOfBeingNo1: `${Math.round(band.pTop * 100)}%`,
                  tooCloseToCallWith: band.tierSize > 1 ? tier.filter((id) => id !== playerId).map(nameOf) : undefined
              }
            : {}),
        teamImpactGoalsPerGame: `${r2(r.apm)} ± ${r2(r.sd)}`,
        startingGuessFromRatingsGoalsPerGame: r2(r.mu),
        ratingZWithoutResultLines: r2(r.z)
    };
}

export const POWER_NOTE = `Power is a 1–99 overall relative to this group (like a FIFA overall). Under it is one Bayesian regression: each player's value to their team in goals a game ("team impact"), starting from a guess based on their match ratings (without the win / clutch-goal lines, so results don't count twice) and moving toward their team's real goal and xG difference when they play, adjusted for teammates and opponents, as games pile up. Power = ${POWER_MEAN} + 14 × (value − group mean) / group SD, so ${POWER_MEAN} is the middle of the group; 80 means one of the best in this group, not good at Rocket League. Each player has an 80% likely range for Power and for rank and a chance of being #1; players whose ranks overlap a lot are "too close to call", so never call one better than another inside the same group. "Early" up to ${POWER_SHRINK_GAMES} games. It is the headline ranking on the overview.`;

/** Group-level summary of every analysis section. */
export function groupContext(a: Analysis) {
    const name = (id: string) => a.players.find((p) => p.id === id)?.name ?? '?';
    const arch = new Map(a.archetypes.archetypes.map((x) => [x.id, x.name]));
    return {
        totals: { games: a.totals.games, players: a.totals.players, nights: a.totals.nights, sample: a.totals.sample, first: a.totals.first?.toISOString().slice(0, 10), last: a.totals.last?.toISOString().slice(0, 10) },
        powerNote: POWER_NOTE,
        players: a.duos.strengths.map((s) => {
            const c = a.form.consistency.find((x) => x.playerId === s.playerId);
            const f = a.form.rows.find((x) => x.playerId === s.playerId);
            const st = a.archetypes.players.find((x) => x.playerId === s.playerId);
            return {
                name: s.name,
                games: s.games,
                ...powerLine(a, s.playerId),
                winPct: r1(s.winRate),
                skillAdjustedWinPct: r1(s.impact),
                ...(() => {
                    const m = a.means.find((x) => x.playerId === s.playerId);
                    return { avgRating: r2(m?.rating), avgRatingSe: r2(m?.ratingSe), ratingEarly: m?.ratingEarly || undefined };
                })(),
                ratingSd: r2(c?.sd),
                form: f ? { status: f.status, recentGames: f.recent.games, recentRating: r2(f.recent.rating), before: r2(f.before?.rating), evidence: ev(f.evidence), streak: f.streak } : null,
                archetype: st?.archetype != null ? arch.get(st.archetype) : null,
                standout: st?.traits.slice(0, 3).map((t) => `${t.label} ${t.z > 0 ? '+' : ''}${r1(t.z)}σ (${t.display})`)
            };
        }),
        whatWinsGroup: a.wins.group.slice(0, 6).map((s) => splitLine('a player', s)),
        whatWinsPlayers: a.wins.players.map((p) => p.splits[0] && splitLine(p.name, p.splits[0])).filter(Boolean),
        duos: a.duos.duos.map((d) => duoLine(d)),
        archetypes: a.archetypes.archetypes.map((x) => ({ name: x.name, members: x.members.map(name), blurb: x.blurb })),
        styleShifts: a.archetypes.shifts.slice(0, 3).map((s) => ({ player: s.name, changes: s.moves.slice(0, 2).map((m) => `${m.label} ${m.from} → ${m.to} (${ev(m.evidence)})`) })),
        nights: {
            count: a.nights.nights,
            avgGames: r1(a.nights.avgLength),
            ratingTrendPerGame: r2(a.nights.trend.slope),
            trendEvidence: ev(a.nights.trend.evidence),
            players: a.nights.players.map((p) => ({ name: p.name, perGame: r2(p.slope), early: r2(p.early), late: r2(p.late), evidence: ev(p.evidence) }))
        },
        scoring: {
            firstGoalWinPct: r1(a.scoring.firstGoal.pct),
            comebackPct: r1(a.scoring.comeback.pct),
            leadHolds: a.scoring.leads.map((l) => ({ minute: l.minute, holdPct: r1(l.rate.pct), games: l.rate.n })),
            goalsPerGame: r1(a.scoring.goalsPerGame),
            byMinute: a.scoring.byMinute.map((m) => ({ m: m.label, perGame: r2(m.perGame) })),
            sameTeamScoresNextPct: r1(a.scoring.nextGoal.pct),
            blueWinPct: r1(a.scoring.blueWins.pct),
            oneGoalGamesPct: r1(a.scoring.oneGoal.pct),
            overtimePct: r1(a.scoring.overtime.pct)
        },
        finishing: a.scoring.finishing.map((f) => ({ name: f.name, goals: f.goals, xg: r1(f.xg), diffPerGame: r2(f.diff), evidence: ev(f.evidence) }))
    };
}

/** Everything about one player, relative to the group. */
export async function playerContext(a: Analysis, playerId: string) {
    const p = a.players.find((x) => x.id === playerId);
    if (!p) return null;
    const [pairings, profiles, ratings] = await Promise.all([getPairings(), getGoalProfiles(), getRatingBreakdown()]);
    const me = a.means.find((m) => m.playerId === playerId)!;
    const others = a.means.filter((m) => m.games >= minGamesFor(a.means.map((x) => x.games)));
    const stats = FEATURES.map((f) => {
        const v = me.means[f.key];
        const vals = others.map((o) => o.means[f.key]).filter((x): x is number => x != null);
        const rank = v == null ? null : vals.filter((x) => x > v).length + 1;
        return { stat: f.label, unit: f.unit, value: v == null ? null : f.fmt(v), groupAvg: vals.length ? f.fmt(mean(vals)) : null, rank, of: vals.length };
    });
    const st = a.archetypes.players.find((x) => x.playerId === playerId);
    const arch = st?.archetype != null ? a.archetypes.archetypes.find((x) => x.id === st.archetype) : null;
    const f = a.form.rows.find((x) => x.playerId === playerId);
    const c = a.form.consistency.find((x) => x.playerId === playerId);
    const s = a.duos.strengths.find((x) => x.playerId === playerId);
    const w = a.wins.players.find((x) => x.playerId === playerId);
    const gp = profiles.find((x) => x.playerId === playerId);
    const rr = ratings.find((x) => x.playerId === playerId);
    const label = (k: string) => RATING_EVENTS.find((e) => e.key === k)?.label ?? k;
    const shift = a.archetypes.shifts.find((x) => x.playerId === playerId);
    return {
        name: p.name,
        games: p.games,
        ...powerLine(a, playerId),
        powerNote: POWER_NOTE,
        winPct: r1(s?.winRate),
        skillAdjustedWinPct: r1(s?.impact),
        ratingRank: ratings.findIndex((x) => x.playerId === playerId) + 1 || null,
        rating: rr ? { avg: r2(rr.rating), se: r2(rr.se), early: rr.early || undefined, best: r1(rr.best?.rating), worst: r1(rr.worst?.rating), sd: r2(c?.sd), lastFive: rr.form.map(r1), adds: Object.entries(rr.events).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k, v]) => `${label(k)} +${r2(v)}/game`), costs: Object.entries(rr.events).filter(([, v]) => v < 0).sort((x, y) => x[1] - y[1]).slice(0, 3).map(([k, v]) => `${label(k)} ${r2(v)}/game`) } : null,
        form: f ? { status: f.status, recentGames: f.recent.games, recentRating: r2(f.recent.rating), recentWins: f.recent.wins, before: r2(f.before?.rating), evidence: ev(f.evidence), streak: f.streak } : null,
        archetype: arch ? { name: arch.name, blurb: arch.blurb } : null,
        standout: st?.traits.map((t) => `${t.label} ${t.z > 0 ? '+' : ''}${r1(t.z)}σ vs group (${t.display})`),
        styleChange: shift?.moves.slice(0, 2).map((m) => `${m.label} ${m.from} → ${m.to} (${ev(m.evidence)})`),
        whatWins: w?.splits.map((x) => splitLine(p.name, x)) ?? [],
        perGame: stats,
        teammates: pairings.together
            .filter((x) => x.a.playerId === playerId || x.b.playerId === playerId)
            .map((x) => {
                const mate = x.a.playerId === playerId ? x.b : x.a;
                const d = a.duos.duos.find((y) => (y.a.playerId === playerId && y.b.playerId === mate.playerId) || (y.b.playerId === playerId && y.a.playerId === mate.playerId));
                return { with: mate.name, games: x.games, wins: x.wins, ...(d ? duoLine(d) : {}) };
            }),
        opponents: pairings.against.filter((x) => x.a.playerId === playerId).map((x) => ({ vs: x.b.name, games: x.games, wins: x.wins })),
        goals: gp
            ? {
                  total: gp.goals,
                  main: gp.main,
                  signature: gp.signature?.style ?? null,
                  styles: Object.fromEntries(Object.entries(gp.styles).filter(([, n]) => n > 0)),
                  assisted: gp.assisted,
                  solo: gp.solo,
                  clutch: Object.fromEntries(Object.entries(gp.clutch).filter(([, n]) => n > 0))
              }
            : null
    };
}

/** One night: games, scores, who did what. */
export async function nightContext(session: Session) {
    const detail = await getSessionDetail(session);
    const lines = new Map(detail.lines.map((l) => [l.gpId, l]));
    return {
        date: session.start.toISOString().slice(0, 10),
        games: session.games.length,
        players: session.players.map((p) => ({
            name: p.name,
            games: p.games,
            wins: p.wins,
            goals: p.goals,
            assists: p.assists,
            saves: p.saves,
            avgRating: p.rating,
            seriesWon: p.seriesWon,
            seriesLost: p.seriesLost,
            sweeps: p.sweeps,
            swept: p.swept
        })),
        series: session.series.map((s) => {
            const nm = (ids: string[]) => ids.map((id) => session.players.find((p) => p.playerId === id)?.name ?? '?').join(' + ');
            return { sideA: nm(s.sideA), sideB: nm(s.sideB), score: `${s.winsA}-${s.winsB}`, sweep: s.sweep };
        }),
        gameByGame: session.games.map((g, i) => {
            const gd = detail.games[g.id];
            return {
                n: i + 1,
                blue: g.players.filter((p) => p.team === 0).map((p) => p.name).join(' + '),
                orange: g.players.filter((p) => p.team === 1).map((p) => p.name).join(' + '),
                score: `${g.blueScore}-${g.orangeScore}`,
                overtime: g.overtime,
                comebackFrom: gd?.comeback ? gd.maxDeficit : undefined,
                lines: g.players.map((p) => {
                    const l = lines.get(p.gpId);
                    return {
                        name: p.name,
                        rating: p.rating,
                        g: p.goals,
                        a: p.assists,
                        sv: p.saves,
                        demos: l?.demos,
                        beatenLastBack: l?.concededLastBack || undefined,
                        caughtUpfield: l?.caughtAhead || undefined,
                        winners: l?.winningGoals || undefined
                    };
                })
            };
        }),
        star: session.star ? { name: session.players.find((p) => p.playerId === session.star!.playerId)?.name, rating: session.star.rating } : null,
        goalHighlights: detail.goals
            .filter((g) => g.style !== 'ground' || g.clutch.length)
            .slice(0, 25)
            .map((g) => ({ by: g.name, style: g.style, clutch: g.clutch.length ? g.clutch : undefined, mph: g.speed ? Math.round(g.speed * 0.0223694) : undefined }))
    };
}

export async function latestNight(): Promise<Session | null> {
    return (await getSessions())[0] ?? null;
}

export const FEATURE_KEYS = FEATURES.map((f) => f.key);
export { FEATURE };
