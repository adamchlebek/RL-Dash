/**
 * Analyze .replay files and load them into the database configured by
 * DATABASE_URL (same pipeline as uploads: parse → R2/.storage → Postgres).
 *
 *   npx tsx scripts/ingest.ts <file-or-folder>... [--replace]
 *   npx tsx scripts/ingest.ts --reanalyze        # re-run every stored game
 *   npx tsx scripts/ingest.ts --reingest         # rebuild rows from stored analysis JSON (no parsing)
 *   npx tsx scripts/ingest.ts --refit            # just refit the rating calibration and rewrite ratings
 *   npx tsx scripts/ingest.ts --retrain          # retrain the learned rating weights now (ratingRetrain.ts)
 *   npx tsx scripts/ingest.ts --viewer [--force] # build missing 3D viewer data from stored replays (viewerData.ts)
 *
 * The rating calibration is refitted after --reanalyze / --reingest / --refit,
 * otherwise only when it's due (see ratingCalibration.ts).
 *
 * Same rule as uploads: only private matches from 2026 onward are kept.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { analyzeReplay } from '../src/lib/parser/analyze';
import { guidOf, ingestAnalysis } from '../src/lib/ingest';
import type { Analysis } from '../src/lib/parser/types';
import { analysisKeyFor, getJsonGz, getObject, putJsonGz, putObject, rawKeyFor, storageBackend } from '../src/lib/storage';
import { parseReplayHeader, rejectReason } from '../src/lib/replayHeader';
import { prisma } from '../src/lib/prisma';
import { afterIngest } from '../src/lib/admin';
import { recalibrateRatings } from '../src/lib/ratingCalibration';
import { maybeRetrainRatingWeights } from '../src/lib/ratingRetrain';
import { storeViewerData, VIEWER_DATA_VERSION } from '../src/lib/viewerData';
import { viewerKeyFor } from '../src/lib/storage';

const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const replace = flag('--replace') || flag('--reanalyze') || flag('--reingest');

async function files(inputs: string[]): Promise<string[]> {
    const out: string[] = [];
    for (const input of inputs) {
        const stat = await fs.stat(input);
        if (stat.isDirectory()) {
            for (const f of await fs.readdir(input)) if (f.endsWith('.replay')) out.push(path.join(input, f));
        } else out.push(input);
    }
    return out;
}

async function ingestBytes(bytes: Uint8Array, fileName: string) {
    const reason = rejectReason(parseReplayHeader(bytes));
    if (reason) return `skipped (${reason})`;
    const t = performance.now();
    const { analysis, json } = await analyzeReplay(bytes);
    const guid = guidOf(analysis);
    const rawKey = rawKeyFor(guid);
    const analysisKey = analysisKeyFor(guid, analysis.version);
    await putObject(rawKey, bytes, 'application/octet-stream');
    await putJsonGz(analysisKey, json);
    const res = await ingestAnalysis({ analysis, fileName, rawKey, analysisKey, rawSize: bytes.length, replace });
    if (res.status !== 'duplicate') await afterIngest(res.gameId);
    await storeViewerData(guid, bytes);
    return `${res.status} ${res.gameId} (${analysis.header.MatchType}, ${(performance.now() - t).toFixed(0)}ms)`;
}

async function main() {
    console.log(`storage: ${storageBackend} · db: ${new URL(process.env.DATABASE_URL!).searchParams.get('schema') ?? 'public'}`);
    if (flag('--retrain') || flag('--refit')) return;
    if (flag('--viewer')) {
        // Viewer data for every stored replay that doesn't have it yet (all of them with --force).
        const games = await prisma.game.findMany({ where: { rawKey: { not: null } }, select: { rawKey: true, guid: true } });
        let built = 0;
        for (const g of games) {
            if (!flag('--force') && (await getObject(viewerKeyFor(g.guid, VIEWER_DATA_VERSION)).catch(() => null))) continue;
            const bytes = await getObject(g.rawKey!);
            if (!bytes) {
                console.log(`${g.guid}: raw replay missing, skipped`);
                continue;
            }
            const t = performance.now();
            const ok = await storeViewerData(g.guid, bytes);
            if (ok) built++;
            console.log(`${g.guid}: viewer data ${ok ? `built (${(performance.now() - t).toFixed(0)}ms)` : 'FAILED'}`);
        }
        console.log(`viewer data: ${built} built, ${games.length - built} already there or skipped`);
        return;
    }
    if (flag('--reingest')) {
        const games = await prisma.game.findMany({
            select: { analysisKey: true, rawKey: true, rawSize: true, fileName: true, guid: true }
        });
        for (const g of games) {
            const analysis = g.analysisKey ? await getJsonGz<Analysis>(g.analysisKey) : null;
            if (!analysis) {
                console.log(`${g.guid}: stored analysis missing, skipped`);
                continue;
            }
            const res = await ingestAnalysis({ ...g, analysis, replace: true });
            console.log(`${g.fileName ?? g.guid}: ${res.status} ${res.gameId}`);
        }
        return;
    }
    if (flag('--reanalyze')) {
        const games = await prisma.game.findMany({ select: { rawKey: true, fileName: true, guid: true } });
        for (const g of games) {
            const bytes = g.rawKey ? await getObject(g.rawKey) : null;
            if (!bytes) {
                console.log(`${g.guid}: raw replay missing, skipped`);
                continue;
            }
            console.log(`${g.fileName ?? g.guid}: ${await ingestBytes(bytes, g.fileName ?? `${g.guid}.replay`)}`);
        }
        return;
    }
    const list = await files(args.filter((a) => !a.startsWith('--')));
    for (const f of list) {
        try {
            console.log(`${path.basename(f)}: ${await ingestBytes(new Uint8Array(await fs.readFile(f)), path.basename(f))}`);
        } catch (error) {
            console.log(`${path.basename(f)}: FAILED ${error instanceof Error ? error.message : error}`);
        }
    }
}

main()
    .then(async () => {
        if (flag('--viewer')) return;
        const { calibration, updated, refitted } = await recalibrateRatings({ refit: flag('--reingest') || flag('--reanalyze') || flag('--refit') });
        console.log(
            `rating calibration${refitted ? ` refitted (${refitted})` : ' kept'}: start ${calibration.start}, scale ${calibration.scale} (${calibration.n} player-games, model v${calibration.model ?? '?'}) · ${updated} ratings updated`
        );
        const r = await maybeRetrainRatingWeights({ force: flag('--retrain') || flag('--reingest') || flag('--reanalyze') });
        if (!r.ran) console.log(`rating weights: not retrained (${r.why})`);
        else {
            const d = r.diagnostics;
            console.log(`rating weights ${d.decision} on ${d.games} games: ${d.reason} · LOGO MSE current ${d.cv.current} / defaults ${d.cv.defaults} / refit ${d.cv.candidate} · ${r.updated} ratings updated`);
        }
    })
    .catch((e) => {
        console.error(e);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
