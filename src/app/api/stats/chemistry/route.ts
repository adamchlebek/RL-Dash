import { NextRequest, NextResponse } from 'next/server';
import { getChemistry } from '@/lib/insights';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest): Promise<NextResponse> {
    const minGames = Number(req.nextUrl.searchParams.get('minGames') ?? 3) || 0;
    try {
        return NextResponse.json(await getChemistry(minGames));
    } catch (error) {
        console.error('Failed to compute chemistry:', error);
        return NextResponse.json({ error: 'Failed to compute chemistry' }, { status: 500 });
    }
}
