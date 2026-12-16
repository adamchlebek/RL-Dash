/**
 * Claude-written notes (group report, latest-night recap, scouting reports),
 * cached in AiNote and regenerated only when the data behind them changes.
 */
import { generateText } from 'ai';
import { prisma } from '@/lib/prisma';
import { getSessions } from '@/lib/insights';
import { getAnalysis, dataFingerprint, type Analysis } from '../index';
import { AI, aiConfigured, aiErrorMessage } from './config';
import { groupContext, latestNight, nightContext, playerContext } from './context';
import { checkLimits, record, reserve } from './usage';

export type NoteKind = 'group' | 'night' | 'scout';

export interface NoteState {
    kind: NoteKind;
    key: string;
    content: string | null;
    /** Cached text exists but the data has moved on since. */
    stale: boolean;
    model: string | null;
    updatedAt: string | null;
}

const STYLE = `You write for RL Dash, a stats site for a friend group's private Rocket League matches. Everyone in the group reads this to learn about themselves.

Rules:
- Use ONLY the numbers in the JSON you are given. Never invent, estimate or round a number differently than it appears. If something isn't in the data, don't mention it.
- Respect the evidence labels: anything marked "could be noise" or "tentative" must be described as a hint, not a fact. Say plainly when the sample is thin.
- Tone: friendly roast. Warm, funny, a bit of trash talk between mates, never mean-spirited, nothing about real-life traits.
- Plain text paragraphs only. No headings, no bullet lists, no tables, no emoji. Bold (**like this**) at most a few key phrases.
- Speeds are in mph. "σ" means standard deviations from the group average; say "well above the group" rather than quoting σ.
- Ratings are out of 10; an ordinary game is about 7.0.
- Refer to players by name, or as "they"/"them". Never assume anyone's gender or use he/she.`;

const TASKS: Record<NoteKind, string> = {
    group: 'Write the group report: 3 short paragraphs (under 220 words total) on the state of the group — who is carrying, who is on form or slumping, which duos have real chemistry versus just two good players, what actually seems to win games, and one quirky pattern. Lead with the most interesting finding.',
    night: 'Write a recap of this night of games: 2 short paragraphs (under 170 words) — how the night went, the standout performance, the most painful moment or collapse, and who owes the group drinks. Mention series results if they are interesting.',
    scout: 'Write a scouting report on this player: 2–3 short paragraphs (under 200 words) — their playstyle and archetype, strengths, the weakness opponents should exploit, who they play best with, and what tends to happen in their wins vs losses. Address the player as "you".'
};

/** Data version a note of this kind is based on. */
async function versionFor(kind: NoteKind, key: string): Promise<string> {
    if (kind === 'night') {
        const s = (await getSessions()).find((x) => x.id === key);
        return `${AI.promptVersion}:${s ? `${s.games.length}:${s.games.at(-1)!.id.slice(0, 8)}` : 'gone'}`;
    }
    return `${AI.promptVersion}:${await dataFingerprint()}`;
}

/** Cached notes for the page, with staleness. Never calls the model. */
export async function readNotes(wanted: { kind: NoteKind; key: string }[]): Promise<NoteState[]> {
    // Never let the cache break the page (e.g. a missing table or a stale Prisma client).
    let rows: { kind: string; key: string; version: string; content: string; model: string; updatedAt: Date }[] = [];
    try {
        rows = await prisma.aiNote.findMany({ where: { OR: wanted.map((w) => ({ kind: w.kind, key: w.key })) } });
    } catch (e) {
        console.error('[ai] could not read cached notes', e);
    }
    const versions = await Promise.all(wanted.map((w) => versionFor(w.kind, w.key)));
    return wanted.map((w, i) => {
        const row = rows.find((r) => r.kind === w.kind && r.key === w.key);
        return {
            kind: w.kind,
            key: w.key,
            content: row?.content ?? null,
            stale: !row || row.version !== versions[i],
            model: row?.model ?? null,
            updatedAt: row?.updatedAt.toISOString() ?? null
        };
    });
}

async function contextFor(kind: NoteKind, key: string, a: Analysis): Promise<unknown | null> {
    if (kind === 'group') return a.totals.games ? groupContext(a) : null;
    if (kind === 'scout') return a.players.some((p) => p.id === key) ? playerContext(a, key) : null;
    const s = await latestNight();
    // Only the latest night can be generated on demand (older recaps stay cached).
    return s && s.id === key ? nightContext(s) : null;
}

const inflight = new Map<string, Promise<NoteState>>();

export type GenerateResult = { ok: true; note: NoteState } | { ok: false; status: number; message: string };

/** Returns the cached note if fresh; otherwise asks Claude and stores it. */
export async function generateNote(kind: NoteKind, key: string, client: string): Promise<GenerateResult> {
    const [current] = await readNotes([{ kind, key }]);
    if (current.content && !current.stale) return { ok: true, note: current };
    if (!aiConfigured()) return { ok: false, status: 503, message: 'Claude is not set up on this deployment.' };

    const id = `${kind}:${key}`;
    const running = inflight.get(id);
    if (running) return { ok: true, note: await running };

    const limit = await checkLimits(null);
    if (!limit.ok) return { ok: false, status: 429, message: limit.message };

    const a = await getAnalysis();
    const ctx = await contextFor(kind, key, a);
    if (!ctx) return { ok: false, status: 404, message: 'Nothing to write about yet.' };

    const job = (async (): Promise<NoteState> => {
        const usageId = await reserve(client, `note:${kind}`);
        const res = await generateText({
            model: AI.model,
            instructions: STYLE,
            prompt: `${TASKS[kind]}\n\nData (JSON):\n${JSON.stringify(ctx)}`,
            maxOutputTokens: AI.noteMaxOutput,
            reasoning: 'low',
            maxRetries: 1
        });
        await record(usageId, res.totalUsage);
        const text = res.text.trim();
        if (!text) throw new Error('empty response');
        const version = await versionFor(kind, key);
        const row = await prisma.aiNote.upsert({
            where: { kind_key: { kind, key } },
            create: { kind, key, version, content: text, model: AI.model },
            update: { version, content: text, model: AI.model }
        });
        return { kind, key, content: row.content, stale: false, model: row.model, updatedAt: row.updatedAt.toISOString() };
    })();
    inflight.set(id, job);
    try {
        return { ok: true, note: await job };
    } catch (e) {
        console.error('[ai] note failed', kind, key, e);
        return { ok: false, status: 502, message: aiErrorMessage(e) };
    } finally {
        inflight.delete(id);
    }
}
