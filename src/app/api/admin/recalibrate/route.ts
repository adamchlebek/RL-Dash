import { NextResponse } from 'next/server';
import { checkUploadKey } from '@/lib/auth';
import { recalibrateRatings } from '@/lib/ratingCalibration';
import { invalidateData } from '@/lib/cache';

export const runtime = 'nodejs';
export const maxDuration = 60;

/** Refit the rating calibration on every rated game now and rewrite stored ratings. */
export async function POST(req: Request): Promise<NextResponse> {
    if (!checkUploadKey(req)) return NextResponse.json({ error: 'Wrong password' }, { status: 401 });
    const { calibration, updated } = await recalibrateRatings({ refit: true });
    if (updated > 0) invalidateData('recalibrated');
    return NextResponse.json({ start: calibration.start, scale: calibration.scale, n: calibration.n, model: calibration.model ?? null, updated });
}
