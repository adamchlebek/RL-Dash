import { NextResponse } from 'next/server';
import { checkUploadKey } from '@/lib/auth';
import { LockBusyError } from '@/lib/locks';
import { getLastTuneup, runTuneup, TuneupBusyError } from '@/lib/ratingTuneup';

export const runtime = 'nodejs';
export const maxDuration = 60;

/** The last tune-up's summary (no password: the same numbers are on /stats/rating). */
export async function GET(): Promise<NextResponse> {
    const r = await getLastTuneup();
    return NextResponse.json(r ? { ranAt: r.ranAt, games: r.games, ms: r.ms, calibration: r.calibration, weights: r.weights, power: r.power } : null);
}

/**
 * Run the rating tune-up now (ratingTuneup.ts): calibration refit if due,
 * weight retrain, Power's β / τ, the health check; stores the result and
 * drops the page cache. A few seconds on a few hundred games.
 */
export async function POST(req: Request): Promise<NextResponse> {
    if (!checkUploadKey(req)) return NextResponse.json({ error: 'Wrong password' }, { status: 401 });
    try {
        const r = await runTuneup();
        return NextResponse.json({ ranAt: r.ranAt, games: r.games, ms: r.ms, calibration: r.calibration, weights: r.weights, power: r.power });
    } catch (error) {
        if (error instanceof TuneupBusyError || error instanceof LockBusyError) return NextResponse.json({ error: error.message }, { status: 409 });
        throw error;
    }
}
