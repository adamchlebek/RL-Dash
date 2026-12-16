import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Everything the command palette can jump to: every player and the latest games. */
export async function GET(): Promise<NextResponse> {
    const [players, games] = await Promise.all([
        prisma.player.findMany({
            select: { id: true, name: true, imageUrl: true, _count: { select: { games: true } } },
            orderBy: { games: { _count: 'desc' } }
        }),
        prisma.game.findMany({
            orderBy: { playedAt: 'desc' },
            take: 60,
            select: {
                id: true,
                playedAt: true,
                teamSize: true,
                mapName: true,
                blueScore: true,
                orangeScore: true,
                players: { select: { name: true, team: true }, orderBy: [{ team: 'asc' }, { score: 'desc' }] }
            }
        })
    ]);
    return NextResponse.json({
        players: players.map((p) => ({ id: p.id, name: p.name, img: p.imageUrl, games: p._count.games })),
        games
    });
}
