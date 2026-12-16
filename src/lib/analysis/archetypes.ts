/**
 * Playstyle archetypes: each player's average per-game style vector,
 * standardised across the group, clustered with k-means. k is picked by the
 * best silhouette among 2 … ⌊players / 2⌋ (so every archetype can hold two
 * people), and each cluster is named from the traits its centroid leans on.
 */
import type { Dataset } from './data';
import { FEATURE, FEATURES } from './features';
import { evidence, kmeans, mean, sd, silhouette, welch, zscores, type Evidence } from './stats';

const STYLE = FEATURES.filter((f) => f.style);

/** Noun when a trait is a cluster's strongest, adjective when it's second. */
const NAMES: Record<string, { noun: string; adj: string; low: string }> = {
    goals: { noun: 'Striker', adj: 'Clinical', low: 'rarely scores' },
    shots: { noun: 'Gunner', adj: 'Trigger-happy', low: 'shoots less' },
    saves: { noun: 'Keeper', adj: 'Safe-hands', low: 'few saves' },
    passes: { noun: 'Playmaker', adj: 'Unselfish', low: 'rarely passes' },
    demos: { noun: 'Enforcer', adj: 'Physical', low: 'avoids contact' },
    stolen: { noun: 'Boost thief', adj: 'Thieving', low: 'leaves their boost alone' },
    bpm: { noun: 'Boost burner', adj: 'Boost-hungry', low: 'boost-thrifty' },
    speed: { noun: 'Speedster', adj: 'Fast', low: 'plays slow' },
    air: { noun: 'Aerialist', adj: 'Airborne', low: 'stays grounded' },
    defThird: { noun: 'Anchor', adj: 'Defensive', low: 'lives upfield' },
    firstMan: { noun: 'Chaser', adj: 'Aggressive', low: 'hangs back' },
    possession: { noun: 'Dribbler', adj: 'Ball-hogging', low: 'gives the ball up' }
};

export interface Trait {
    key: string;
    label: string;
    /** Standard deviations from the group. */
    z: number;
    /** The underlying value, formatted. */
    display: string;
}

export interface Archetype {
    id: number;
    name: string;
    blurb: string;
    traits: Trait[];
    members: string[];
}

export interface StylePlayer {
    playerId: string;
    name: string;
    img: string | null;
    games: number;
    archetype: number | null;
    /** How far from their archetype's centre vs the next nearest (0 = textbook, 1 = halfway). */
    fit: number | null;
    nextNearest: number | null;
    traits: Trait[];
}

export interface StyleShift {
    playerId: string;
    name: string;
    img: string | null;
    early: number;
    late: number;
    /** RMS change across style stats, in group standard deviations. */
    shift: number;
    moves: { key: string; label: string; z: number; from: string; to: string; p: number; evidence: Evidence }[];
}

export interface ArchetypeResult {
    minGames: number;
    k: number;
    silhouette: number | null;
    /** Clusters were tried; false with too few players. */
    clustered: boolean;
    archetypes: Archetype[];
    players: StylePlayer[];
    shifts: StyleShift[];
    features: { key: string; label: string; unit: string }[];
}

function nameCluster(c: number[], used: Set<string>): { name: string; traits: Trait[]; lows: string[] } {
    const ranked = STYLE.map((f, i) => ({ key: f.key, label: f.label, z: c[i] })).sort((a, b) => b.z - a.z);
    const high = ranked.filter((t) => t.z > 0.25);
    const lows = ranked.filter((t) => t.z < -0.5).reverse().slice(0, 2).map((t) => NAMES[t.key]?.low).filter(Boolean) as string[];
    let name = 'All-rounder';
    if (high.length) {
        const noun = NAMES[high[0].key]?.noun ?? high[0].label;
        const adjs = high.slice(1).map((t) => NAMES[t.key]?.adj).filter(Boolean) as string[];
        name = adjs.length ? `${adjs[0]} ${noun.toLowerCase()}` : noun;
        for (let i = 1; used.has(name) && i < adjs.length; i++) name = `${adjs[i]} ${noun.toLowerCase()}`;
    }
    if (used.has(name)) name = `${name} ${used.size + 1}`;
    used.add(name);
    return { name, traits: ranked.map((t) => ({ ...t, display: '' })), lows };
}

export function computeArchetypes(ds: Dataset): ArchetypeResult {
    const maxGames = Math.max(0, ...[...ds.players.values()].map((p) => p.games));
    const minGames = Math.min(3, Math.max(1, maxGames));
    const lines = ds.games.flatMap((g) => g.lines);
    const byPlayer = new Map<string, typeof lines>();
    for (const l of lines) (byPlayer.get(l.playerId) ?? byPlayer.set(l.playerId, []).get(l.playerId)!).push(l);

    // Per-line spread of each stat, for "how much did their style change".
    const lineSd = Object.fromEntries(
        STYLE.map((f) => [f.key, sd(lines.map((l) => l.f[f.key]).filter((v): v is number => v != null))])
    );
    const groupMean = Object.fromEntries(
        STYLE.map((f) => [f.key, mean(lines.map((l) => l.f[f.key]).filter((v): v is number => v != null))])
    );
    const avg = (ls: typeof lines, key: string) => {
        const v = ls.map((l) => l.f[key]).filter((x): x is number => x != null);
        return v.length ? mean(v) : groupMean[key];
    };

    const eligible = [...ds.players.values()].filter((p) => p.games >= minGames && byPlayer.has(p.id)).sort((a, b) => b.games - a.games);
    const raw = eligible.map((p) => STYLE.map((f) => avg(byPlayer.get(p.id)!, f.key)));
    // Standardise each stat across players; flat stats (no variation) drop to 0.
    const cols = STYLE.map((_, j) => zscores(raw.map((r) => r[j] ?? 0)));
    const points = raw.map((_, i) => cols.map((c) => (Number.isFinite(c[i]) ? c[i] : 0)));

    const fmt = (key: string, v: number) => (Number.isFinite(v) ? FEATURE[key].fmt(v) : '–');
    const traitsFor = (i: number): Trait[] =>
        STYLE.map((f, j) => ({ key: f.key, label: f.label, z: points[i][j], display: fmt(f.key, raw[i][j]) })).sort((a, b) => Math.abs(b.z) - Math.abs(a.z));

    let archetypes: Archetype[] = [];
    let labels: number[] = [];
    let k = 0;
    let sil: number | null = null;
    let centroids: number[][] = [];
    const maxK = Math.min(6, Math.floor(eligible.length / 2));
    if (maxK >= 2) {
        let best: { k: number; s: number; labels: number[]; centroids: number[][] } | null = null;
        for (let kk = 2; kk <= maxK; kk++) {
            const res = kmeans(points, kk);
            if (!res.labels.length) continue;
            // An archetype of one is just a player; every cluster needs two people.
            if (Array.from({ length: kk }, (_, c) => res.labels.filter((l) => l === c).length).some((n) => n < 2)) continue;
            const s = silhouette(points, res.labels);
            if (Number.isFinite(s) && (!best || s > best.s + 1e-9)) best = { k: kk, s, labels: res.labels, centroids: res.centroids };
        }
        if (best) {
            k = best.k;
            sil = best.s;
            labels = best.labels;
            centroids = best.centroids;
            const used = new Set<string>();
            // Name the biggest clusters first so they get the plainest names.
            const order = centroids.map((_, i) => i).sort((a, b) => labels.filter((l) => l === b).length - labels.filter((l) => l === a).length);
            const named = new Map<number, Archetype>();
            for (const ci of order) {
                const { name, traits, lows } = nameCluster(centroids[ci], used);
                const members = eligible.filter((_, i) => labels[i] === ci).map((p) => p.id);
                const top = traits.filter((t) => t.z > 0.25).slice(0, 3);
                const blurb = [
                    top.length ? `Above the group on ${top.map((t) => t.label.toLowerCase()).join(', ')}` : 'Close to the group average on everything',
                    lows.length ? lows.join(', ') : null
                ]
                    .filter(Boolean)
                    .join('; ');
                const memberIdx = eligible.map((_, i) => i).filter((i) => labels[i] === ci);
                named.set(ci, {
                    id: ci,
                    name,
                    blurb,
                    traits: traits.slice(0, 4).map((t) => ({
                        ...t,
                        display: fmt(t.key, mean(memberIdx.map((i) => raw[i][STYLE.findIndex((f) => f.key === t.key)])))
                    })),
                    members
                });
            }
            archetypes = order.map((ci) => named.get(ci)!);
        }
    }

    const dist = (a: number[], b: number[]) => Math.sqrt(a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0));
    const players: StylePlayer[] = eligible.map((p, i) => {
        let archetype: number | null = null;
        let fit: number | null = null;
        let nextNearest: number | null = null;
        if (centroids.length) {
            archetype = labels[i];
            const ds2 = centroids.map((c, ci) => ({ ci, d: dist(points[i], c) })).sort((a, b) => a.d - b.d);
            const own = ds2.find((x) => x.ci === archetype)!;
            const other = ds2.find((x) => x.ci !== archetype);
            nextNearest = other?.ci ?? null;
            fit = other ? own.d / (own.d + other.d) : 0;
        }
        return { playerId: p.id, name: p.name, img: p.img, games: p.games, archetype, fit, nextNearest, traits: traitsFor(i).slice(0, 5) };
    });

    // Style changes: first half of a player's games vs the second half.
    const shifts: StyleShift[] = [];
    for (const p of eligible) {
        const ls = byPlayer.get(p.id)!;
        const half = Math.floor(ls.length / 2);
        if (half < 3) continue;
        const gameOrder = new Map(ds.games.map((g, i) => [g.id, i]));
        const sorted = [...ls].sort((a, b) => gameOrder.get(a.gameId)! - gameOrder.get(b.gameId)!);
        const early = sorted.slice(0, half);
        const late = sorted.slice(-half);
        const moves = STYLE.map((f) => {
            const a = early.map((l) => l.f[f.key]).filter((v): v is number => v != null);
            const b = late.map((l) => l.f[f.key]).filter((v): v is number => v != null);
            const w = welch(b, a);
            const s = lineSd[f.key];
            const z = s > 0 && Number.isFinite(w.diff) ? w.diff / s : 0;
            return { key: f.key, label: f.label, z, from: fmt(f.key, mean(a)), to: fmt(f.key, mean(b)), p: w.p, evidence: evidence(w.p, a.length + b.length) };
        });
        const shift = Math.sqrt(mean(moves.map((m) => m.z * m.z)));
        shifts.push({
            playerId: p.id,
            name: p.name,
            img: p.img,
            early: early.length,
            late: late.length,
            shift,
            moves: moves.sort((a, b) => Math.abs(b.z) - Math.abs(a.z)).slice(0, 3)
        });
    }
    shifts.sort((a, b) => b.shift - a.shift);

    return {
        minGames,
        k,
        silhouette: sil,
        clustered: archetypes.length > 0,
        archetypes,
        players,
        shifts,
        features: STYLE.map((f) => ({ key: f.key, label: f.label, unit: f.unit }))
    };
}
