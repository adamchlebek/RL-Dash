import { after, NextResponse } from 'next/server';
import { checkUploadKey } from '@/lib/auth';
import { kick, originOf, startJob, viewOf } from '@/lib/jobs/reparse';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST { kind: 'reparse', all?: boolean }: start re-parsing stored replays
 * (every game by default), or return the job that's already running. The work
 * runs in the background in chunks; poll GET /api/admin/jobs/current.
 */
export async function POST(req: Request): Promise<NextResponse> {
    if (!checkUploadKey(req)) return NextResponse.json({ error: 'Wrong password' }, { status: 401 });
    const body = (await req.json().catch(() => ({}))) as { kind?: string; all?: boolean };
    if ((body.kind ?? 'reparse') !== 'reparse') return NextResponse.json({ error: 'Unknown job kind' }, { status: 400 });
    const job = await startJob({ all: body.all !== false });
    const origin = originOf(req);
    after(() => kick(origin));
    return NextResponse.json(viewOf(job), { status: 202 });
}
