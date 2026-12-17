import { NextResponse } from 'next/server';
import { checkUploadKey } from '@/lib/auth';
import { reanalyzeGame, type ReanalyzeOutcome } from '@/lib/admin';
import { prisma } from '@/lib/prisma';
import { recalibrateRatings } from '@/lib/ratingCalibration';
import { maybeRetrainRatingWeights } from '@/lib/ratingRetrain';
import { after } from 'next/server';

export const runtime = 'nodejs';
export const maxDuration = 60;

/** Stop starting new games after this long so one request stays under the 60s limit. */
const BUDGET_MS = 35_000;
const MAX_PER_CALL = 25;

/**
 * Re-analyze stored games in chunks. Call repeatedly, passing back `cursor`,
 * until `cursor` is null. Games are walked in id order so the cursor is stable.
 */
export async function POST(req: Request): Promise<NextResponse> {
    if (!checkUploadKey(req)) return NextResponse.json({ error: 'Wrong password' }, { status: 401 });
    const body = (await req.json().catch(() => ({}))) as { cursor?: string | null };
    const cursor = typeof body.cursor === 'string' ? body.cursor : null;

    const [total, before, batch] = await Promise.all([
        prisma.game.count(),
        cursor ? prisma.game.count({ where: { id: { lte: cursor } } }) : 0,
        prisma.game.findMany({
            where: cursor ? { id: { gt: cursor } } : {},
            orderBy: { id: 'asc' },
            take: MAX_PER_CALL,
            select: { id: true }
        })
    ]);

    const start = Date.now();
    const results: ReanalyzeOutcome[] = [];
    let last: string | null = cursor;
    for (const { id } of batch) {
        if (results.length > 0 && Date.now() - start > BUDGET_MS) break;
        results.push(await reanalyzeGame(id));
        last = id;
    }
    let next: string | null = null;
    if (results.length < batch.length) next = last;
    else if (batch.length === MAX_PER_CALL && last) {
        const more = await prisma.game.findFirst({ where: { id: { gt: last } }, select: { id: true } });
        if (more) next = last;
    }
    // Finished a full pass: refit the rating calibration on the freshly analysed games.
    if (!next && results.some((r) => r.status === 'replaced')) {
        try {
            await recalibrateRatings({ refit: true });
        } catch (error) {
            console.error('reanalyze: rating refit failed', error);
        }
        // Then retrain the learned weights on the new parts (after the response; adopts only if better).
        after(() => maybeRetrainRatingWeights({ force: true }).catch((error) => console.error('reanalyze: weight retrain failed', error)));
    }
    return NextResponse.json({ total, done: before + results.length, results, cursor: next });
}
