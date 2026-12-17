import { NextResponse } from 'next/server';
import { checkUploadKey } from '@/lib/auth';
import { maybeRetrainRatingWeights } from '@/lib/ratingRetrain';
import { invalidateData } from '@/lib/cache';

export const runtime = 'nodejs';
export const maxDuration = 60;

/** Retrain the learned rating weights now (ignores the upload debounce); adopts only if it beats the weights in use. */
export async function POST(req: Request): Promise<NextResponse> {
    if (!checkUploadKey(req)) return NextResponse.json({ error: 'Wrong password' }, { status: 401 });
    const r = await maybeRetrainRatingWeights({ force: true });
    if (!r.ran) return NextResponse.json({ error: r.why }, { status: 409 });
    if (r.updated > 0) invalidateData('weights adopted');
    return NextResponse.json({ diagnostics: r.diagnostics, updated: r.updated });
}
