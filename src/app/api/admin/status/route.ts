import { NextResponse } from 'next/server';
import { checkUploadKey } from '@/lib/auth';
import { adminStatus } from '@/lib/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request): Promise<NextResponse> {
    if (!checkUploadKey(req)) return NextResponse.json({ error: 'Wrong password' }, { status: 401 });
    return NextResponse.json(await adminStatus());
}
