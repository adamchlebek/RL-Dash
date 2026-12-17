import { after, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { currentJob, kick, originOf, staleCount, viewOf } from '@/lib/jobs/reparse';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** A running job nobody has touched for this long lost its chain (crash, timeout): nudge it. */
const STALLED_MS = 90_000;

/** GET: the running (or last) background job's progress, for the progress bar. */
export async function GET(req: Request): Promise<NextResponse> {
    const [job, stale] = await Promise.all([currentJob(), staleCount()]);
    if (job?.status === 'running' && Date.now() - job.updatedAt.getTime() > STALLED_MS && job.lockedUntil.getTime() < Date.now()) {
        // Touch it so concurrent pollers don't all kick, then hand the next chunk to the tick route.
        await prisma.job.update({ where: { id: job.id }, data: { lockedUntil: new Date(0) } }).catch(() => {});
        const origin = originOf(req);
        after(() => kick(origin));
    }
    return NextResponse.json({ job: job ? viewOf(job) : null, stale }, { headers: { 'Cache-Control': 'no-store' } });
}
