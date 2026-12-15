import { NextRequest, NextResponse } from 'next/server';
import { getStatLeaders } from '@/lib/insights';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest): Promise<NextResponse> {
    const minGames = Number(req.nextUrl.searchParams.get('minGames') ?? 3) || 0;
    try {
        return NextResponse.json(await getStatLeaders(minGames));
    } catch (error) {
        console.error('Failed to compute stat leaders:', error);
        return NextResponse.json({ error: 'Failed to compute stat leaders' }, { status: 500 });
    }
}
