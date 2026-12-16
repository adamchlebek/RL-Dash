/**
 * Forgiving search scoring for the site search (⌘K / ⌘F).
 *
 * Every query word has to match something in a result (title, keywords or
 * subtitle), but a match can be exact, a prefix ("flip" → "flip resets"), a
 * substring, an acronym ("gwg" → "game winning goal") or a typo ("smokey" →
 * "SmokeyFishJr", "fip rset" → "flip reset").
 */

export interface SearchDoc {
    id: string;
    kind: 'page' | 'section' | 'player' | 'stat' | 'style' | 'game' | 'night';
    title: string;
    subtitle?: string;
    keywords?: string[];
    href: string;
    img?: string | null;
    /** Small ranking nudge (e.g. players with more games). 0–1. */
    boost?: number;
    /** When it happened (games, nights): the browser adds local date words. */
    at?: string;
    /** For combos: the player id, or the stat slug. */
    ref?: string;
}

export function normalize(text: string): string {
    return text
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[–—]/g, '-')
        .replace(/50\s*\/\s*50/g, '5050')
        .replace(/[^a-z0-9\- ]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

const tokens = (text: string) => normalize(text).split(' ').filter(Boolean);

/** Damerau-Levenshtein distance, bailing out early past `max`. */
function editDistance(a: string, b: string, max: number): number {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
        let rowMin = Infinity;
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
            rowMin = Math.min(rowMin, d[i][j]);
        }
        if (rowMin > max) return max + 1;
    }
    return d[a.length][b.length];
}

/** How well one query word matches one word of the text (0–1). */
function wordScore(q: string, w: string): number {
    if (q === w) return 1;
    if (w.startsWith(q)) return 0.75 + 0.2 * (q.length / w.length);
    // Inside a word ("ross" in "cross") counts for less than the start of one.
    if (q.length >= 3 && w.includes(q)) return 0.4;
    // Typos: one edit for 4+ letters (3 if the first letter matches), two for 7+.
    // Also against the word's prefix ("smokey" vs "smokeyfishjr").
    const max = q.length >= 7 ? 2 : q.length >= 4 || (q.length === 3 && q[0] === w[0] && w.length >= 4) ? 1 : 0;
    if (max) {
        if (editDistance(q, w, max) <= max) return 0.55;
        if (w.length > q.length && editDistance(q, w.slice(0, q.length), max) <= max) return 0.5;
    }
    return 0;
}

/** Initials of a phrase: "game winning goal" → "gwg". */
const acronym = (words: string[]) => words.map((w) => w[0]).join('');

interface Field {
    words: string[];
    joined: string;
    weight: number;
}

/** Pre-split fields so scoring a doc is cheap. */
export interface Indexed {
    doc: SearchDoc;
    fields: Field[];
}

export function indexDoc(doc: SearchDoc): Indexed {
    const field = (text: string, weight: number): Field => {
        const words = tokens(text);
        return { words, joined: words.join(' '), weight };
    };
    return {
        doc,
        fields: [field(doc.title, 1), ...(doc.keywords ?? []).map((k) => field(k, 0.85)), ...(doc.subtitle ? [field(doc.subtitle, 0.6)] : [])]
    };
}

/** Score one query word against a doc: the best match over its fields. */
function tokenScore(q: string, ix: Indexed): number {
    let best = 0;
    for (const f of ix.fields) {
        for (const w of f.words) best = Math.max(best, wordScore(q, w) * f.weight);
        if (q.length >= 2 && f.words.length > 1 && acronym(f.words) === q) best = Math.max(best, 0.8 * f.weight);
        // "flipreset" → "flip reset"
        if (q.length >= 5 && f.joined.replace(/ /g, '').startsWith(q)) best = Math.max(best, 0.8 * f.weight);
    }
    return best;
}

const KIND_BOOST: Record<SearchDoc['kind'], number> = {
    player: 0.12,
    stat: 0.1,
    page: 0.08,
    section: 0.05,
    style: 0.04,
    night: 0.02,
    game: 0
};

/** Score a doc for a query (0 = no match). Every query word must match. */
export function scoreDoc(query: string, ix: Indexed): number {
    const qs = tokens(query);
    if (!qs.length) return 0;
    let sum = 0;
    for (const q of qs) {
        const s = tokenScore(q, ix);
        if (s === 0) return 0;
        sum += s;
    }
    let score = sum / qs.length;
    const q = normalize(query);
    const title = ix.fields[0].joined;
    if (title === q) score += 0.5;
    else if (title.startsWith(q)) score += 0.25;
    return score + KIND_BOOST[ix.doc.kind] + 0.05 * (ix.doc.boost ?? 0);
}

/** Which query words a doc matches (for splitting combos like "ross demos"). */
export function matchedWords(query: string, ix: Indexed): Set<string> {
    return new Set(tokens(query).filter((q) => tokenScore(q, ix) > 0));
}

export { tokens as queryWords };
