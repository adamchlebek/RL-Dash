import { NextRequest, NextResponse } from 'next/server';
import { getPlayerInsights } from '@/lib/insights';

export const dynamic = 'force-dynamic';

export async function GET(
    _req: NextRequest,
    context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
    const { id } = await context.params;
    try {
        const insights = await getPlayerInsights(id);
        if (!insights) return NextResponse.json({ error: 'Player not found' }, { status: 404 });
        return NextResponse.json(insights);
    } catch (error) {
        console.error('Failed to compute player insights:', error);
        return NextResponse.json({ error: 'Failed to compute player insights' }, { status: 500 });
    }
}
