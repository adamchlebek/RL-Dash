/**
 * Claude-written notes (state of the group, how the group plays, teamwork, scouting reports),
 * cached in AiNote and regenerated only when the data behind them changes.
 */
import { generateText } from 'ai';
import { prisma } from '@/lib/prisma';
import { getAnalysis, dataFingerprint, type Analysis } from '../index';
import { AI, aiConfigured, aiErrorMessage } from './config';
import { groupContext, playerContext, teamsContext } from './context';
import { checkLimits, record, reserve } from './usage';

export type NoteKind = 'group' | 'trends' | 'scout' | 'teams';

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
- One short plain-text paragraph only. Be brief: a TL;DR, not an essay. No headings, no bullet lists, no tables, no emoji. Bold (**like this**) at most a few key phrases.
- Speeds are in mph. "σ" means standard deviations from the group average; say "well above the group" rather than quoting σ.
- Ratings are out of 10; an ordinary game is about 7.0.
- Refer to players by name, or as "they"/"them". Never assume anyone's gender or use he/she.`;

const TASKS: Record<NoteKind, string> = {
    group: 'TL;DR "State of the group" across ALL games: exactly 3 short, punchy sentences, under 60 words total. Who is carrying, who is slumping, and the one duo worth knowing about. No intro, no sign-off, never about a single night or game.',
    trends: 'TL;DR "How this group plays" across ALL games: exactly 3 short, punchy sentences, under 60 words total. The general patterns: what tends to win games, how goals usually come, and one quirky habit of the group. No intro, no sign-off, never about a single night or game.',
    teams: 'TL;DR on the group\'s teamwork across ALL games, for the Teams page: exactly 3 short, punchy sentences, under 60 words total. The duo that clicks best and why (use their chemistry and team-play scores and strength), the duo that clashes and how (their friction), and one teamwork habit of the whole group. Only duos with a score count as judged; call early scores early, and don’t call two duos different when their scores are within each other’s ±. No intro, no sign-off.',
    scout: 'TL;DR scouting report on this player across ALL their games: exactly 3 short, punchy sentences, under 60 words total. Their style, their biggest strength, and the weakness to exploit. Address the player as "you". No intro, no sign-off.'
};

/** Data version every note is based on: all notes cover the whole history. */
async function versionFor(): Promise<string> {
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
    const versions = await Promise.all(wanted.map(() => versionFor()));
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
    if (kind === 'group' || kind === 'trends') return a.totals.games ? groupContext(a) : null;
    if (kind === 'teams') return a.duos.duos.length ? teamsContext(a) : null;
    return a.players.some((p) => p.id === key) ? playerContext(a, key) : null;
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
            maxRetries: 1,
            providerOptions: { gateway: { caching: 'auto' } }
        });
        await record(usageId, res.totalUsage);
        const text = res.text.trim();
        if (!text) throw new Error('empty response');
        const version = await versionFor();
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
