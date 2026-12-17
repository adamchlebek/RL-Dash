import { after, NextResponse } from 'next/server';
import { checkUploadKey } from '@/lib/auth';
import { afterDelete, deleteGame } from '@/lib/admin';
import { kick, originOf } from '@/lib/jobs/reparse';

export const runtime = 'nodejs';

/** Delete a game, its stats and events, and its stored replay + analysis. */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
    if (!checkUploadKey(req)) return NextResponse.json({ error: 'Wrong password' }, { status: 401 });
    const { id } = await params;
    try {
        const deleted = await deleteGame(id);
        if (!deleted) return NextResponse.json({ error: 'Game not found' }, { status: 404 });
        // Refit if the group shrank enough, then the tick rebuilds snapshots and warms the pages.
        const origin = originOf(req);
        after(async () => {
            await afterDelete();
            await kick(origin);
        });
        return NextResponse.json({ deleted: true, gameId: id });
    } catch (error) {
        console.error(`delete game ${id}:`, error);
        return NextResponse.json({ error: 'Could not delete the game' }, { status: 500 });
    }
}
