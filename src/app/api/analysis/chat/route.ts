import { createUIMessageStreamResponse, isStepCount, streamText, toUIMessageStream, type ModelMessage } from 'ai';
import { getAnalysis } from '@/lib/analysis';
import { AI, aiConfigured, aiErrorMessage } from '@/lib/analysis/ai/config';
import { buildTools } from '@/lib/analysis/ai/tools';
import { checkLimits, clientId, record, reserve } from '@/lib/analysis/ai/usage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const SYSTEM = `You are the stats analyst for RL Dash, a site for one friend group's private Rocket League matches. People ask about themselves and their mates.

- Answer ONLY from tool results. Call tools for every number you use; never guess or invent stats, players or games. If the tools don't have it, say so.
- Cite the actual numbers (e.g. "61% over 23 games"). Mention sample size, and say clearly when data is thin or a pattern is marked as possibly noise or tentative.
- Keep it short: 2–5 sentences or a short bullet list (it shows in a narrow chat panel, so no tables and no headings). Friendly trash talk welcome, never mean.
- Speeds in mph. Ratings are out of 10, an ordinary game is about 7.0. Per-game counts from tools are per 5 minutes of play.
- "Best defender" etc. are judgement calls: pick a few relevant stats (e.g. saves, defensive third, behind the ball, beaten as last back) and say what you based it on.
- Stay on topic (this group's Rocket League stats). Politely decline anything else.
- Refer to players by name, or as "they"/"them". Never assume anyone's gender or use he/she.`;

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

interface IncomingPart {
    type?: unknown;
    text?: unknown;
}
interface IncomingMessage {
    role?: unknown;
    parts?: unknown;
}

/** Keep only the text of the last few user/assistant turns, trimmed. Tool traffic is re-fetched, not replayed. */
function sanitize(raw: unknown): ModelMessage[] | null {
    if (!Array.isArray(raw)) return null;
    const out: ModelMessage[] = [];
    for (const m of raw.slice(-AI.chatMaxMessages) as IncomingMessage[]) {
        if (m?.role !== 'user' && m?.role !== 'assistant') continue;
        const parts = Array.isArray(m.parts) ? (m.parts as IncomingPart[]) : [];
        const text = parts
            .filter((p) => p?.type === 'text' && typeof p.text === 'string')
            .map((p) => p.text as string)
            .join('\n')
            .trim()
            .slice(0, AI.chatMaxChars);
        if (text) out.push({ role: m.role, content: text });
    }
    while (out.length && out[0].role !== 'user') out.shift();
    return out.length && out.at(-1)!.role === 'user' ? out : null;
}

export async function POST(req: Request): Promise<Response> {
    if (!aiConfigured()) return json(503, { error: 'Claude is not set up on this deployment yet.' });
    let body: { messages?: unknown };
    try {
        body = await req.json();
    } catch {
        return json(400, { error: 'Bad request.' });
    }
    const messages = sanitize(body.messages);
    if (!messages) return json(400, { error: 'Ask a question first.' });

    const client = clientId(req.headers);
    const limit = await checkLimits(client);
    if (!limit.ok) return json(429, { error: limit.message }, { 'retry-after': String(limit.retryAfter) });

    const usageId = await reserve(client, 'chat');
    const analysis = await getAnalysis();
    const result = streamText({
        model: AI.model,
        instructions: SYSTEM,
        messages,
        tools: buildTools(analysis),
        stopWhen: isStepCount(6),
        maxOutputTokens: AI.chatMaxOutput,
        reasoning: 'low',
        maxRetries: 1,
        abortSignal: req.signal,
        onEnd: ({ totalUsage }) => record(usageId, totalUsage),
        onError: ({ error }) => console.error('[ai] chat failed', error)
    });

    return createUIMessageStreamResponse({
        stream: toUIMessageStream({ stream: result.stream, onError: aiErrorMessage })
    });
}
