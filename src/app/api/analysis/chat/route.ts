import { createUIMessageStreamResponse, isStepCount, streamText, toUIMessageStream, type ModelMessage } from 'ai';
import { getAnalysis } from '@/lib/analysis';
import { AI, aiConfigured, aiErrorMessage } from '@/lib/analysis/ai/config';
import { buildTools } from '@/lib/analysis/ai/tools';
import { checkLimits, clientId, record, reserve } from '@/lib/analysis/ai/usage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const SYSTEM = `You are the stats analyst for RL Dash, a site for one friend group's private Rocket League matches. People ask about themselves and their mates in a narrow chat panel.

HARD LIMIT: your written reply is one paragraph of AT MOST 3 SENTENCES (about 50 words). Anything past the third sentence is cut off and never shown, so put the answer in the first sentence, even for big questions like a scouting report or all the records. The cards show the detail.

How answers look:
- Every tool you call renders as a card under your text: leaderboard → ranked board, playerReport → player card, pair → duo card, records → record cards, nights → night cards, goalProfiles → goal-style bars, analysis → findings card. The cards carry the numbers.
- So your text is the verdict, not the data: ONE short paragraph, at most 3 sentences and about 60 words, that answers the question and says why. Use at most two numbers inline. Point at the cards when useful ("the full board's below"). Never walk through a card's rows, and never use bullets, tables, headings or line breaks.
- Example of the right length and tone: "Alex, narrowly: top two in saves and rarely beaten as last back, though 7 games is a small sample. Sam makes more saves but gets caught out more. The boards are below." (names made up)
- Don't narrate ("let me check…"): call the tools first, then write the answer once.
- Call only the tools the answer needs. One leaderboard call takes up to 4 stats (they show as tabs), so put related stats in one call. Pass focus when the question is about one player.

Rules:
- Answer ONLY from tool results. Never guess or invent stats, players or games. If the tools don't have it, say so.
- Mention sample size when it matters, and say plainly when data is thin or a pattern is tentative or could be noise.
- Write player names exactly as the tools spell them (they become links). Refer to players by name or as "they"/"them". Never assume gender or use he/she.
- Write dates like "Dec 11", never ISO. Speeds in mph. Ratings are out of 10, an ordinary game is about 7.0. Analysis per-game counts are per 5 minutes of play; catalog stats (flip resets, mechanics, clutch) are per game.
- "How is X worked out / what does X mean / why did I get X" questions: call howItWorks (and gameRating for a specific game) and explain from what it returns. Name the specific lines or parts that matter; for a game, name the biggest adds and costs. The 3-sentence limit still applies: say the gist and point to "How the rating works" on the overview for the full list.
- "Best defender" etc. are judgement calls: pick a few relevant stats (e.g. saves, defThird, behind, lastBack in one leaderboard call) and say what you weighed.
- Friendly trash talk welcome, never mean. Stay on topic (this group's Rocket League stats); politely decline anything else.

Before you write: 3 sentences max, no line breaks, let the cards carry the numbers.`;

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
        // Let the gateway cache the long system prompt + tool definitions between questions.
        providerOptions: { gateway: { caching: 'auto' } },
        abortSignal: req.signal,
        onEnd: ({ totalUsage }) => record(usageId, totalUsage),
        onError: ({ error }) => console.error('[ai] chat failed', error)
    });

    return createUIMessageStreamResponse({
        stream: toUIMessageStream({ stream: result.stream, onError: aiErrorMessage })
    });
}
