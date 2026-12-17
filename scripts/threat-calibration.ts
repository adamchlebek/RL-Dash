/**
 * Offline check of the threat model (V = P(team scores within ~5 s)) against
 * the group's own games. Report only: nothing is written.
 *
 *   npx tsx scripts/threat-calibration.ts            # stored analyses of every game in DATABASE_URL's schema
 *   npx tsx scripts/threat-calibration.ts --dir DIR  # or a folder of analysis .json files
 *
 * The trained model is subtr-actor's entity MLP, run inside the parser (2v2
 * only); its weights live in the Rust crate, so refitting it here isn't
 * possible, and retraining a neural net on a few dozen games would only
 * overfit. What can be learned safely is a recalibration on top of it:
 *     logit V' = a + b · logit V
 * with a prior pulling (a, b) to (0, 1) (the shipped model, SD 0.25 each), fitted
 * by Newton's method on every live 15 Hz sample, and scored by
 * leave-one-game-out log loss and Brier score against what actually happened
 * (did that team score within 5 s?). Adopting it would mean re-rating from
 * the stored tracks (`scripts/ingest.ts --reingest`) with V' applied in
 * rating/value.ts; this script tells you whether that's worth doing (it
 * isn't, unless the held-out log loss drops clearly and the reliability
 * table shows a systematic bias).
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Analysis } from '../src/lib/parser/types';
import { FrameTrack } from '../src/lib/rating/track';

const HORIZON = 5;
const PRIOR_SD = 0.25;
const args = process.argv.slice(2);
const dirArg = args.includes('--dir') ? args[args.indexOf('--dir') + 1] : null;

interface Sample {
    game: number;
    z: number;
    y: 0 | 1;
}

const logit = (p: number) => Math.log(Math.min(0.999, Math.max(0.001, p)) / (1 - Math.min(0.999, Math.max(0.001, p))));
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

function samplesOf(a: Analysis, game: number): Sample[] {
    if (!a.track) return [];
    const tr = new FrameTrack(a.track);
    if (!tr.hasThreat) return [];
    const goals = ((a.modules?.core?.timeline ?? []) as { kind?: string; time?: number; is_team_0?: boolean }[])
        .filter((e) => e.kind === 'Goal')
        .map((e) => ({ t: e.time ?? 0, team: e.is_team_0 ? 0 : 1 }));
    const out: Sample[] = [];
    for (let i = 0; i < tr.n; i++) {
        if (!tr.isLive(i)) continue;
        const t = tr.t[i];
        const span = tr.spanOf(t);
        for (const team of [0, 1] as const) {
            const v = tr.threat(team, i);
            if (v == null) continue;
            const y = goals.some((g) => g.team === team && g.t > t && g.t <= t + HORIZON && (!span || g.t <= span[1] + 0.5)) ? 1 : 0;
            out.push({ game, z: logit(v), y });
        }
    }
    return out;
}

/** MAP fit of (a, b) with N((0, 1), PRIOR_SD²) priors, Newton's method. */
function fit(s: Sample[]): [number, number] {
    let a = 0;
    let b = 1;
    const l = 1 / (PRIOR_SD * PRIOR_SD);
    for (let it = 0; it < 25; it++) {
        let ga = l * a;
        let gb = l * (b - 1);
        let haa = l;
        let hab = 0;
        let hbb = l;
        for (const x of s) {
            const p = sigmoid(a + b * x.z);
            const w = p * (1 - p);
            ga += p - x.y;
            gb += (p - x.y) * x.z;
            haa += w;
            hab += w * x.z;
            hbb += w * x.z * x.z;
        }
        const det = haa * hbb - hab * hab;
        const da = (hbb * ga - hab * gb) / det;
        const db = (haa * gb - hab * ga) / det;
        a -= da;
        b -= db;
        if (Math.abs(da) + Math.abs(db) < 1e-7) break;
    }
    return [a, b];
}

const score = (s: Sample[], a: number, b: number) => {
    let ll = 0;
    let br = 0;
    for (const x of s) {
        const p = Math.min(1 - 1e-6, Math.max(1e-6, sigmoid(a + b * x.z)));
        ll -= x.y ? Math.log(p) : Math.log(1 - p);
        br += (p - x.y) ** 2;
    }
    return { ll: ll / s.length, brier: br / s.length };
};

async function load(): Promise<Analysis[]> {
    if (dirArg) return fs.readdirSync(dirArg).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(dirArg, f), 'utf8')) as Analysis);
    const { prisma } = await import('../src/lib/prisma');
    const { getJsonGz } = await import('../src/lib/storage');
    const games = await prisma.game.findMany({ select: { analysisKey: true } });
    const out: Analysis[] = [];
    for (const g of games) {
        const a = g.analysisKey ? await getJsonGz<Analysis>(g.analysisKey) : null;
        if (a) out.push(a);
    }
    await prisma.$disconnect();
    return out;
}

async function main() {
    const analyses = await load();
    const all = analyses.flatMap((a, i) => samplesOf(a, i));
    const games = [...new Set(all.map((s) => s.game))];
    console.log(`${games.length} games with the trained model, ${all.length} live team-samples, base rate ${((all.filter((s) => s.y).length / all.length) * 100).toFixed(1)}%`);
    const [a, b] = fit(all);
    console.log(`recalibration on all games: logit V' = ${a.toFixed(3)} + ${b.toFixed(3)} · logit V`);
    // Leave one game out.
    const held = { shipped: { ll: 0, brier: 0 }, recal: { ll: 0, brier: 0 } };
    for (const g of games) {
        const test = all.filter((s) => s.game === g);
        const [ga, gb] = fit(all.filter((s) => s.game !== g));
        const s0 = score(test, 0, 1);
        const s1 = score(test, ga, gb);
        held.shipped.ll += s0.ll * test.length;
        held.shipped.brier += s0.brier * test.length;
        held.recal.ll += s1.ll * test.length;
        held.recal.brier += s1.brier * test.length;
    }
    const n = all.length;
    console.log(
        `held out (leave one game out): log loss shipped ${(held.shipped.ll / n).toFixed(4)} vs recalibrated ${(held.recal.ll / n).toFixed(4)} · Brier ${(held.shipped.brier / n).toFixed(4)} vs ${(held.recal.brier / n).toFixed(4)}`
    );
    console.log('reliability (shipped V bins): predicted → observed (n)');
    for (const [lo, hi] of [[0, 0.05], [0.05, 0.1], [0.1, 0.2], [0.2, 0.35], [0.35, 0.5], [0.5, 1]]) {
        const bin = all.filter((s) => sigmoid(s.z) >= lo && sigmoid(s.z) < hi);
        if (!bin.length) continue;
        const p = bin.reduce((t, s) => t + sigmoid(s.z), 0) / bin.length;
        const o = bin.filter((s) => s.y).length / bin.length;
        console.log(`  ${lo.toFixed(2)}–${hi.toFixed(2)}: ${(p * 100).toFixed(1)}% → ${(o * 100).toFixed(1)}% (${bin.length})`);
    }
}

main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
