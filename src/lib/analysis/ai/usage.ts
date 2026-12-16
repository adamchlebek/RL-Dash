/**
 * Rate limiting and cost tracking on the AiUsage table. A client is a salted
 * hash of IP + user agent (never stored raw). Each request reserves a row up
 * front so bursts can't slip past the limit, then records its tokens.
 */
import { createHash } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { AI } from './config';

export function clientId(headers: Headers): string {
    const ip = headers.get('x-forwarded-for')?.split(',')[0]?.trim() || headers.get('x-real-ip') || 'local';
    const ua = headers.get('user-agent') ?? '';
    const salt = process.env.AI_CLIENT_SALT ?? 'rl-dash';
    return createHash('sha256').update(`${salt}|${ip}|${ua}`).digest('hex').slice(0, 24);
}

export type Limit = { ok: true } | { ok: false; reason: 'client' | 'global'; message: string; retryAfter: number };

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Checks the per-client hourly chat limit and the global daily cap. */
export async function checkLimits(client: string | null): Promise<Limit> {
    const now = Date.now();
    const [global, mine] = await Promise.all([
        prisma.aiUsage.count({ where: { createdAt: { gte: new Date(now - DAY) } } }),
        client ? prisma.aiUsage.findMany({ where: { client, kind: 'chat', createdAt: { gte: new Date(now - HOUR) } }, select: { createdAt: true }, orderBy: { createdAt: 'asc' } }) : Promise.resolve([])
    ]);
    if (global >= AI.dailyCap)
        return { ok: false, reason: 'global', message: 'Claude has hit its daily limit for the whole site. The stats above still work; check back tomorrow.', retryAfter: 3600 };
    if (client && mine.length >= AI.chatPerHour) {
        const wait = Math.max(60, Math.ceil((mine[0].createdAt.getTime() + HOUR - now) / 1000));
        return {
            ok: false,
            reason: 'client',
            message: `That's ${AI.chatPerHour} questions this hour, which is the limit. Try again in about ${Math.ceil(wait / 60)} minute${wait > 60 ? 's' : ''}.`,
            retryAfter: wait
        };
    }
    return { ok: true };
}

export async function reserve(client: string, kind: string): Promise<bigint> {
    const row = await prisma.aiUsage.create({ data: { client, kind }, select: { id: true } });
    return row.id;
}

export async function record(id: bigint, usage: { inputTokens?: number; outputTokens?: number } | undefined): Promise<void> {
    try {
        await prisma.aiUsage.update({ where: { id }, data: { inputTokens: usage?.inputTokens ?? 0, outputTokens: usage?.outputTokens ?? 0 } });
    } catch (e) {
        console.error('[ai] failed to record usage', e);
    }
}
