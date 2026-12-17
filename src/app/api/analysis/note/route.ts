import { generateNote, type NoteKind } from '@/lib/analysis/ai/notes';
import { clientId } from '@/lib/analysis/ai/usage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const KINDS: NoteKind[] = ['group', 'trends', 'scout', 'teams'];

/**
 * Returns a Claude note, generating it if it's missing or the data changed.
 * Cheap to call repeatedly: fresh notes come straight from the cache, and a
 * note can only be regenerated once per data change.
 */
export async function POST(req: Request): Promise<Response> {
    let body: { kind?: unknown; key?: unknown };
    try {
        body = await req.json();
    } catch {
        return Response.json({ error: 'Bad request.' }, { status: 400 });
    }
    const kind = body.kind as NoteKind;
    const key = typeof body.key === 'string' ? body.key.slice(0, 64) : '';
    if (!KINDS.includes(kind) || !key) return Response.json({ error: 'Bad request.' }, { status: 400 });

    const res = await generateNote(kind, key, clientId(req.headers));
    if (!res.ok) return Response.json({ error: res.message }, { status: res.status });
    return Response.json(res.note);
}
