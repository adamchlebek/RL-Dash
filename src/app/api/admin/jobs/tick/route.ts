import { after, NextResponse } from 'next/server';
import { invalidateData } from '@/lib/cache';
import { fingerprintMoved, kick, originOf, refreshDerived, tick, tickAuthorized } from '@/lib/jobs/reparse';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * The background worker's heartbeat: Vercel cron (every 5 minutes, vercel.json,
 * `Authorization: Bearer $CRON_SECRET`), every upload, and each finished chunk
 * of a running job (chained) call it. Answers at once and works after the
 * response:
 *
 *  - the data changed since the last tick → drop the page cache now, then
 *    rebuild snapshots and warm the main pages (in this call's after()),
 *  - retry rating work an ingest couldn't finish,
 *  - start a re-parse when games from an older parser / rating model exist,
 *  - run one chunk of the running job and, if it did, hand over to a fresh tick.
 */
async function handle(req: Request): Promise<NextResponse> {
    if (!tickAuthorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    // Invalidate in this request's main phase so the warm-up below writes after it.
    const moved = await fingerprintMoved().catch(() => false);
    if (moved) invalidateData('tick: data changed');
    const origin = originOf(req);
    after(async () => {
        const r = await tick();
        if (r.chunk.ran || r.recompute) {
            // Data changed in this call: the next tick invalidates and warms (or runs the next chunk).
            await kick(origin);
            return;
        }
        if (moved) await refreshDerived().catch((error) => console.error('tick: warm-up failed', error));
    });
    return NextResponse.json({ ok: true, moved }, { status: 202 });
}

export const GET = handle;
export const POST = handle;
