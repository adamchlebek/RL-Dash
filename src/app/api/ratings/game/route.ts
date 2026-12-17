import { gameRatingInfo } from '@/lib/ratingBreakdown';

import { dataJson } from '@/lib/etag';

export const runtime = 'nodejs';

/** GET ?game=<gameId>&player=<playerId>: how that player's rating in that game was built (no moments). */
export async function GET(req: Request): Promise<Response> {
    const q = new URL(req.url).searchParams;
    const game = q.get('game');
    const player = q.get('player');
    if (!game || !player) return Response.json({ error: 'game and player are required' }, { status: 400 });
    return dataJson(req, async () => (await gameRatingInfo(game, player)) ?? Response.json({ error: 'No rating for that game' }, { status: 404 }));
}
