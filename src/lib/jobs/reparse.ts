/**
 * Background re-parse: re-runs the analyzer on stored replays and rewrites
 * their rows, in resumable chunks that each fit in one serverless call.
 *
 * A job is a row in `jobs`. It walks games in id order (`cursor`), either all
 * of them (started from /upload or /settings) or only games whose
 * `ingestVersion` is below CURRENT_INGEST_VERSION (started automatically by
 * `tick()` after a parser or rating-model bump). Each chunk:
 *
 *   1. claims the job (`lockedUntil` in the past → now + LOCK_MS; a crashed
 *      chunk's claim simply expires),
 *   2. re-parses games until CHUNK_BUDGET_MS is spent, saving progress after
 *      each one (done / cursor / current / failed),
 *   3. on the last chunk refits the rating calibration, retrains the learned
 *      weights, rebuilds the derived snapshots and drops the page cache.
 *
 * Idempotent: re-parsing a game twice gives the same rows; a chunk that dies
 * mid-game is redone by the next one. Chunks are chained by the API routes
 * (each one kicks off the next with a self-request, see `kick()`), the cron
 * (`/api/admin/jobs/tick` every 5 minutes) picks up anything left behind.
 */
import type { Job, Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { CURRENT_INGEST_VERSION } from '../version';
import { invalidateData } from '../cache';

/** Stop starting new games after this long (route maxDuration is 60 s). */
export const CHUNK_BUDGET_MS = 45_000;
/** A chunk owns its job for this long; longer than any function can run. */
const LOCK_MS = 70_000;

export type JobKind = 'reparse';
export interface JobFailure {
    id: string;
    name: string;
    message: string;
}
export interface JobView {
    id: string;
    kind: string;
    status: string;
    all: boolean;
    total: number;
    done: number;
    current: string | null;
    failed: JobFailure[];
    startedAt: string;
    finishedAt: string | null;
}

export function viewOf(job: Job): JobView {
    return {
        id: job.id,
        kind: job.kind,
        status: job.status,
        all: job.all,
        total: job.total,
        done: job.done,
        current: job.current,
        failed: (job.failed as unknown as JobFailure[]) ?? [],
        startedAt: job.startedAt.toISOString(),
        finishedAt: job.finishedAt?.toISOString() ?? null
    };
}

const staleWhere = { ingestVersion: { lt: CURRENT_INGEST_VERSION } } satisfies Prisma.GameWhereInput;

/** Games ingested by an older parser or rating model. */
export function staleCount(): Promise<number> {
    return prisma.game.count({ where: staleWhere });
}

export function runningJob(): Promise<Job | null> {
    return prisma.job.findFirst({ where: { status: 'running' }, orderBy: { startedAt: 'desc' } });
}

/** The running job, else the most recent one (for the progress UI). */
export async function currentJob(): Promise<Job | null> {
    return (await runningJob()) ?? (await prisma.job.findFirst({ orderBy: { startedAt: 'desc' } }));
}

/** Start a re-parse (or return the one already running). */
export async function startJob({ all }: { all: boolean }): Promise<Job> {
    const running = await runningJob();
    if (running) return running;
    const total = all ? await prisma.game.count() : await staleCount();
    return prisma.job.create({
        data: { kind: 'reparse', all, total, lockedUntil: new Date(0) }
    });
}

export type ChunkResult = { ran: false; why: string; job: Job | null } | { ran: true; job: Job; more: boolean };

/** Run one chunk of the running job, if any and nobody else is on it. */
export async function runChunk(budgetMs = CHUNK_BUDGET_MS): Promise<ChunkResult> {
    const job = await runningJob();
    if (!job) return { ran: false, why: 'no running job', job: null };
    const now = new Date();
    const claim = await prisma.job.updateMany({
        where: { id: job.id, status: 'running', lockedUntil: { lt: now } },
        data: { lockedUntil: new Date(now.getTime() + LOCK_MS) }
    });
    if (claim.count === 0) return { ran: false, why: 'another chunk is running', job };

    // Imported here: the analyzer pulls in the parser WASM, which only the job routes ship.
    const { reanalyzeGame } = await import('../admin');
    const start = Date.now();
    let { cursor, done } = job;
    const failed = [...((job.failed as unknown as JobFailure[]) ?? [])];
    const after_ = (c: string | null): Prisma.GameWhereInput => ({ ...(job.all ? {} : staleWhere), ...(c ? { id: { gt: c } } : {}) });
    let more = true;
    try {
        // Don't start a game that probably won't finish inside the budget (each one takes a few seconds).
        let slowest = 0;
        while (Date.now() - start + slowest < budgetMs) {
            const next = await prisma.game.findFirst({
                where: after_(cursor),
                orderBy: { id: 'asc' },
                select: { id: true, fileName: true, guid: true }
            });
            if (!next) {
                more = false;
                break;
            }
            await prisma.job.update({ where: { id: job.id }, data: { current: next.fileName ?? next.guid } });
            const t = Date.now();
            const r = await reanalyzeGame(next.id);
            slowest = Math.max(slowest, Date.now() - t);
            if (r.status !== 'replaced') failed.push({ id: r.id, name: r.name, message: r.message ?? r.status });
            cursor = next.id;
            done++;
            await prisma.job.update({
                where: { id: job.id },
                data: { cursor, done, failed: failed as unknown as Prisma.InputJsonValue, total: Math.max(job.total, done) }
            });
        }
        if (more) more = !!(await prisma.game.findFirst({ where: after_(cursor), select: { id: true } }));
        // New games were re-parsed: anything cached from before is out of date.
        if (done > job.done) invalidateData('re-parse chunk');
        // The refit + retrain at the end take a few seconds of their own: late in the budget, leave them to the next chunk.
        if (!more && Date.now() - start > budgetMs / 2) more = true;
        else if (!more) await finish(job.id, done > 0);
    } finally {
        // Release the claim so the next chunk can start right away.
        await prisma.job.update({ where: { id: job.id }, data: { lockedUntil: new Date(0), ...(more ? {} : { current: null }) } }).catch(() => {});
    }
    const fresh = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
    return { ran: true, job: fresh, more };
}

/** Last chunk: refit ratings on the re-parsed games, retrain weights, drop caches (the next tick warms them). */
async function finish(jobId: string, changed: boolean): Promise<void> {
    if (changed) {
        const { recalibrateRatings } = await import('../ratingCalibration');
        try {
            await recalibrateRatings({ refit: true });
        } catch (error) {
            console.error('re-parse: rating refit failed', error);
            await markNeedsRecompute('re-parse refit failed', error);
        }
        // Retrain the learned weights on the new parts (adopted only if they predict better).
        const { maybeRetrainRatingWeights } = await import('../ratingRetrain');
        try {
            await maybeRetrainRatingWeights({ force: true });
        } catch (error) {
            console.error('re-parse: weight retrain failed', error);
            await markNeedsRecompute('re-parse retrain failed', error);
        }
    }
    await prisma.job.update({ where: { id: jobId }, data: { status: 'done', finishedAt: new Date(), current: null } });
    invalidateData('re-parse finished');
}

// ── recompute marker: rating work that failed after an ingest, retried by tick() ──

const RECOMPUTE_KEY = 'needs_recompute';

export async function markNeedsRecompute(reason: string, error?: unknown): Promise<void> {
    const value = { at: Date.now(), reason, error: error instanceof Error ? error.message : error ? String(error) : null };
    await prisma.appSetting
        .upsert({ where: { key: RECOMPUTE_KEY }, create: { key: RECOMPUTE_KEY, value }, update: { value } })
        .catch((e) => console.error('needs_recompute marker:', e));
}

/** Retry the rating refit an ingest couldn't finish. */
async function retryRecompute(): Promise<string | null> {
    const row = await prisma.appSetting.findUnique({ where: { key: RECOMPUTE_KEY } }).catch(() => null);
    if (!row) return null;
    // Same cheap rule as afterIngest: only the refits correctness needs (tuning is the manual tune-up's job).
    const { recalibrateRatings, refitReason, storedCalibration } = await import('../ratingCalibration');
    const reason = refitReason(await storedCalibration(), await prisma.gamePlayer.count());
    if (reason === 'first fit' || reason === 'model changed') await recalibrateRatings();
    await prisma.appSetting.deleteMany({ where: { key: RECOMPUTE_KEY, updatedAt: row.updatedAt } });
    invalidateData('recompute retried');
    return (row.value as { reason?: string })?.reason ?? 'recompute';
}

// ── tick: what the cron, uploads and chained chunks call ──

const FINGERPRINT_KEY = 'cache_fingerprint';

/**
 * One unit of background work: retry a failed recompute, start a re-parse when
 * stale games exist, run a chunk of the running job, and drop the page cache if
 * the data changed behind Next's back (e.g. `scripts/ingest.ts`).
 */
export async function tick(): Promise<{ recompute: string | null; started: boolean; chunk: ChunkResult; stale: number }> {
    let recompute: string | null = null;
    try {
        recompute = await retryRecompute();
    } catch (error) {
        console.error('tick: recompute retry failed', error);
    }
    let started = false;
    const stale = await staleCount();
    if (stale > 0 && !(await runningJob()) && !(await recentlyGaveUp(stale))) {
        await startJob({ all: false });
        started = true;
    }
    const chunk = await runChunk();
    return { recompute, started, chunk, stale };
}

/**
 * Games that failed to re-parse stay stale; don't retry them every 5 minutes.
 * An automatic job that finished in the last few hours and left at least this
 * many failures means there's nothing new to do (a later upload or a manual
 * "Reparse all" still runs).
 */
async function recentlyGaveUp(stale: number): Promise<boolean> {
    const last = await prisma.job.findFirst({ where: { kind: 'reparse', all: false, status: 'done' }, orderBy: { startedAt: 'desc' } });
    if (!last?.finishedAt || Date.now() - last.finishedAt.getTime() > 6 * 3600_000) return false;
    return stale <= ((last.failed as unknown as JobFailure[]) ?? []).length;
}

/**
 * Whether the data changed since the last tick looked (an upload, a re-parse,
 * a delete, `scripts/ingest.ts`, …). Records the new fingerprint.
 */
export async function fingerprintMoved(): Promise<boolean> {
    const { dataFingerprint } = await import('../analysis');
    const fp = await dataFingerprint();
    const row = await prisma.appSetting.findUnique({ where: { key: FINGERPRINT_KEY } });
    if ((row?.value as { fp?: string } | undefined)?.fp === fp) return false;
    await prisma.appSetting.upsert({ where: { key: FINGERPRINT_KEY }, create: { key: FINGERPRINT_KEY, value: { fp } }, update: { value: { fp } } });
    return true;
}

/**
 * Rebuild the derived snapshots and warm the main pages' cache, one runner at
 * a time. Call from a request whose cache invalidation has already happened
 * (entries written before a revalidation are discarded by it).
 */
export async function refreshDerived(): Promise<void> {
    const { takeLock, releaseLock } = await import('../locks');
    if (!(await takeLock(WARM_LOCK, 2 * 60_000))) return;
    try {
        const { rebuildSnapshots } = await import('../snapshots');
        const { warmCaches } = await import('../admin');
        await rebuildSnapshots();
        await warmCaches();
    } finally {
        await releaseLock(WARM_LOCK);
    }
}
const WARM_LOCK = 'warm_lock';

// ── chaining chunks across requests ──

/** Auth for the tick route: Vercel cron's bearer, or the upload password. */
export function tickAuthorized(req: Request): boolean {
    const secret = process.env.CRON_SECRET;
    if (secret && req.headers.get('authorization') === `Bearer ${secret}`) return true;
    const key = process.env.UPLOAD_PASSWORD;
    return !!key && req.headers.get('x-upload-key') === key;
}

/**
 * Ask /api/admin/jobs/tick (a fresh function with its own time budget) to run
 * the next chunk. The route answers right away and works in `after()`, so this
 * only waits for the hand-off. Best effort: the cron catches anything missed.
 */
export async function kick(origin: string): Promise<void> {
    const headers: Record<string, string> = {};
    if (process.env.CRON_SECRET) headers.authorization = `Bearer ${process.env.CRON_SECRET}`;
    else if (process.env.UPLOAD_PASSWORD) headers['x-upload-key'] = process.env.UPLOAD_PASSWORD;
    else return;
    // Vercel deployment protection: let our own request through when a bypass secret is set.
    if (process.env.VERCEL_AUTOMATION_BYPASS_SECRET) headers['x-vercel-protection-bypass'] = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
    try {
        await fetch(new URL('/api/admin/jobs/tick', origin), { method: 'POST', headers, signal: AbortSignal.timeout(10_000), cache: 'no-store' });
    } catch (error) {
        console.warn('jobs: kick failed (the cron will pick it up)', error instanceof Error ? error.message : error);
    }
}

/** Where to send the self-request: the production domain on Vercel, else this request's origin. */
export function originOf(req: Request): string {
    if (process.env.VERCEL_PROJECT_PRODUCTION_URL && process.env.VERCEL_ENV === 'production') return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
    if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
    return new URL(req.url).origin;
}
