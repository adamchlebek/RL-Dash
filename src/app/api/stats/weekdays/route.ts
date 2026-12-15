import { NextRequest, NextResponse } from 'next/server';
import { getWeekdayBreakdown } from '@/lib/insights';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest): Promise<NextResponse> {
    const tz = req.nextUrl.searchParams.get('tz') ?? 'UTC';
    const minGames = Number(req.nextUrl.searchParams.get('minGames') ?? 3) || 0;
    try {
        return NextResponse.json(await getWeekdayBreakdown(tz, minGames));
    } catch (error) {
        console.error('Failed to compute weekday breakdown:', error);
        return NextResponse.json({ error: 'Failed to compute weekday breakdown' }, { status: 500 });
    }
}
