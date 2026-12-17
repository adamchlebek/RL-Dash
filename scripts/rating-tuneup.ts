/**
 * The rating tune-up from the command line (same job as "Tune up ratings" on
 * /upload; see src/lib/ratingTuneup.ts): refit the calibration if due, retrain
 * the learned weights, fit Power's β / τ once there are enough games, run the
 * ratings health check, store the result and drop the page cache.
 *
 *   npx tsx scripts/rating-tuneup.ts          # against DATABASE_URL; writes
 *   npx tsx scripts/rating-tuneup.ts --dry    # compute and print only, writes nothing
 */
import { runTuneup } from '../src/lib/ratingTuneup';
import { chanceRange } from '../src/lib/ratingHealth';
import { prisma } from '../src/lib/prisma';

const pct = (h: { hits: number; n: number }) => (h.n ? `${((h.hits / h.n) * 100).toFixed(0)}% of ${h.n}` : '–');
const f = (v: number | null, d = 2) => (v == null ? '–' : v.toFixed(d));

async function main(): Promise<void> {
    const dry = process.argv.includes('--dry');
    const r = await runTuneup({ save: !dry });
    const h = r.health;
    const [lo, hi] = chanceRange(h.heldOut.winner.n);
    console.log(`${dry ? 'DRY RUN (nothing written)' : 'Stored'} · ${r.games} games · ${r.ms} ms`);
    console.log(`calibration: ${r.calibration.refitted ?? 'not due'} (${r.calibration.updated} ratings rewritten)`);
    console.log(`weights: ${r.weights.ran ? `${r.weights.decision}: ${r.weights.reason}` : `not run (${r.weights.reason})`}`);
    console.log(`power: β ${r.power.beta} τ ${r.power.tau} σ goals ${r.power.sigmaGoals.toFixed(2)} σ xG ${r.power.sigmaXg.toFixed(2)} (${r.power.note})`);
    console.log('\nsanity (circular by design)');
    console.log(`  winning team has the higher average rating: ${pct(h.sanity.winnerHigherAvg)}`);
    console.log(`  top-rated player is the in-game MVP: ${pct(h.sanity.topRatedIsMvp)}`);
    console.log(`  correlation of a game's rating with winning: ${f(h.sanity.ratingWinCorr)}`);
    console.log(`process-only rating vs same-game goal diff: r = ${f(h.processVsGoalDiff.r)} (${h.processVsGoalDiff.n} games)`);
    console.log(`held out (avg from other games): goal diff r = ${f(h.heldOut.goalR)}, xG diff r = ${f(h.heldOut.xgR)}, winner ${pct(h.heldOut.winner)} (chance: ${(lo * 100).toFixed(0)}–${(hi * 100).toFixed(0)}%)`);
    console.log(`Power without the game picks the winner: ${pct(h.powerLoo)}`);
    console.log(`split-half reliability: ${f(h.splitHalf.r)} (${h.splitHalf.players} players) · ICC rating ${f(h.icc.rating)} process ${f(h.icc.process)}`);
    console.log(`\nforward chaining (${h.forward.n} games, from game ${h.forward.start + 1})`);
    for (const m of h.forward.models) console.log(`  ${m.label.padEnd(28)} log loss ${m.logLoss.toFixed(3)}  Brier ${m.brier.toFixed(3)}  acc ${(m.acc * 100).toFixed(0)}%  RMSE ${f(m.rmse)}`);
    console.log('\nper line (wins vs losses, ICC)');
    for (const l of h.perLine) console.log(`  ${l.key.padEnd(14)} win ${l.win.toFixed(3).padStart(7)}  loss ${l.loss.toFixed(3).padStart(7)}  ICC ${f(l.icc)}`);
}

main()
    .catch((e) => {
        console.error(e);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
