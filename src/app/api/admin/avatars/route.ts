import { NextResponse } from 'next/server';
import { checkUploadKey } from '@/lib/auth';
import { refreshAvatars } from '@/lib/admin';

export const runtime = 'nodejs';
export const maxDuration = 60;

/** Fetch Steam pictures. `{ all: true }` re-checks players who already have one. */
export async function POST(req: Request): Promise<NextResponse> {
    if (!checkUploadKey(req)) return NextResponse.json({ error: 'Wrong password' }, { status: 401 });
    const body = (await req.json().catch(() => ({}))) as { all?: boolean };
    try {
        return NextResponse.json(await refreshAvatars({ all: body.all === true }));
    } catch (error) {
        console.error('avatars:', error);
        return NextResponse.json({ error: 'Could not refresh pictures' }, { status: 500 });
    }
}
