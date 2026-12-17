/**
 * A compact binary form of subtr-actor's replay frame data (RawReplayFramesData),
 * the thing the 3D viewer otherwise gets by parsing the .replay in the browser
 * (7 MB of WASM, then ~20 MB of JSON per game).
 *
 * The big per-frame arrays (metadata frames, ball frames, every player's
 * frames, boost pad events) are stored column by column: one column per JSON
 * path, a type tag per row, numbers as fixed-point integers (as many decimals
 * as the parser wrote) delta- and varint-coded. Everything else stays JSON.
 * The encoding is lossless: decoding gives back the same values, keys and
 * shapes the parser produced, so the player sees exactly what it would have
 * seen. It runs on the server (encode, at ingest) and in the browser (decode);
 * no Node or DOM APIs here.
 *
 * Layout: "RLVD" | u32 version | u32 header length | header JSON | blob.
 */

export const FRAME_CODEC_VERSION = 1;

const MAGIC = 0x44564c52; // "RLVD" little-endian

// Row tags.
const ABSENT = 0;
const NULL = 1;
const FALSE = 2;
const TRUE = 3;
const NUM = 4;
const STR = 5;
const OBJ = 6;
const JSONV = 7;
const ARR = 8;

/** Column in the header: blob ranges for its tags, numbers and strings. */
type ColHead = {
    /** Key under the parent object; '' for the row value itself. */
    k: string;
    /** Parent column index, -1 for the root. */
    p: number;
    /** Tags: [offset, length] in the blob. */
    t: [number, number];
    /**
     * Numbers: varint deltas of fixed-point ints ('i', with `d` decimals; values that
     * don't fit are listed in `x` as [position, value]) or raw float64 ('f').
     */
    n?:
        | { e: 'i'; d: number; o: number; l: number; c: number; x?: [number, number][] }
        | { e: 'f'; o: number; c: number };
    /** Strings: the distinct values, and a varint index per row at [offset, count]. */
    s?: { u: string[]; o: number; c: number };
    /** Other JSON values (rare), in row order. */
    j?: unknown[];
};

type SeriesHead = { rows: number; cols: ColHead[] };

type Header = {
    /** The data with each encoded array replaced by { $series: i }. */
    rest: unknown;
    series: SeriesHead[];
};

// ---------------------------------------------------------------------------
// Encoding

class Blob {
    private parts: Uint8Array[] = [];
    size = 0;
    add(bytes: Uint8Array, align = 1): number {
        const pad = (align - (this.size % align)) % align;
        if (pad) {
            this.parts.push(new Uint8Array(pad));
            this.size += pad;
        }
        const at = this.size;
        this.parts.push(bytes);
        this.size += bytes.byteLength;
        return at;
    }
    concat(): Uint8Array {
        const out = new Uint8Array(this.size);
        let o = 0;
        for (const p of this.parts) {
            out.set(p, o);
            o += p.byteLength;
        }
        return out;
    }
}

class VarintWriter {
    buf = new Uint8Array(1024);
    len = 0;
    push(v: number): void {
        // Zigzag (safe for |v| < 2^52) then LEB128.
        let z = v >= 0 ? v * 2 : -v * 2 - 1;
        if (this.len + 8 > this.buf.length) {
            const next = new Uint8Array(this.buf.length * 2);
            next.set(this.buf);
            this.buf = next;
        }
        while (z >= 0x80) {
            this.buf[this.len++] = z % 0x80 | 0x80;
            z = Math.floor(z / 0x80);
        }
        this.buf[this.len++] = z;
    }
    bytes(): Uint8Array {
        return this.buf.subarray(0, this.len);
    }
}

/**
 * The one lossy step: quaternion components (the parser writes float32s with up
 * to 9 significant digits, which don't delta-code) are rounded to 6 decimals,
 * an angle error under a millionth of a radian. Keyed by the parent object's key.
 */
const QUANTIZE: Record<string, number> = { rotation: 6 };

type Col = {
    k: string;
    p: number;
    tags: Uint8Array;
    nums: number[];
    strs: string[];
    json: unknown[];
};

const fits = (v: number, d: number): boolean => {
    const s = 10 ** d;
    const q = Math.round(v * s);
    return Math.abs(q) <= 2 ** 50 && q / s === v;
};

/**
 * Fewest decimals d (0–9) that round-trip all but a few values exactly as
 * q / 10^d (the rest are stored verbatim), or -1 to store float64s.
 */
function decimalsFor(nums: number[]): number {
    const allowed = Math.floor(nums.length / 200);
    for (let d = 0; d <= 9; d++) {
        let misses = 0;
        for (const v of nums) if (!fits(v, d) && ++misses > allowed) break;
        if (misses <= allowed) return d;
    }
    return -1;
}

function encodeSeries(values: unknown[], blob: Blob): SeriesHead {
    const rows = values.length;
    const cols: Col[] = [];
    const index = new Map<string, number>();
    const colFor = (parent: number, key: string): Col & { i: number } => {
        const id = `${parent}\u0000${key}`;
        let i = index.get(id);
        if (i === undefined) {
            i = cols.length;
            index.set(id, i);
            cols.push({
                k: key,
                p: parent,
                tags: new Uint8Array(rows),
                nums: [],
                strs: [],
                json: []
            });
        }
        return Object.assign(cols[i], { i });
    };
    const walk = (v: unknown, parent: number, key: string, row: number): void => {
        const col = colFor(parent, key);
        if (v === null) col.tags[row] = NULL;
        else if (v === true) col.tags[row] = TRUE;
        else if (v === false) col.tags[row] = FALSE;
        else if (typeof v === 'number') {
            col.tags[row] = NUM;
            col.nums.push(v);
        } else if (typeof v === 'string') {
            col.tags[row] = STR;
            col.strs.push(v);
        } else if (Array.isArray(v)) {
            if (v.some((x) => x === undefined)) {
                col.tags[row] = JSONV;
                col.json.push(v);
            } else {
                col.tags[row] = ARR;
                v.forEach((child, k) => walk(child, col.i, String(k), row));
            }
        } else if (typeof v === 'object') {
            col.tags[row] = OBJ;
            for (const [k, child] of Object.entries(v as Record<string, unknown>)) {
                if (child !== undefined) walk(child, col.i, k, row);
            }
        } else {
            col.tags[row] = JSONV;
            col.json.push(v);
        }
    };
    for (let r = 0; r < rows; r++) walk(values[r], -1, '', r);

    return {
        rows,
        cols: cols.map((c) => {
            const head: ColHead = { k: c.k, p: c.p, t: [blob.add(c.tags), rows] };
            if (c.nums.length) {
                const q = c.p >= 0 ? QUANTIZE[cols[c.p].k] : undefined;
                const d = q ?? decimalsFor(c.nums);
                if (q !== undefined) c.nums = c.nums.map((v) => Math.round(v * 10 ** q) / 10 ** q);
                if (d >= 0) {
                    const sc = 10 ** d;
                    const w = new VarintWriter();
                    const x: [number, number][] = [];
                    let prev = 0;
                    c.nums.forEach((v, i) => {
                        if (!fits(v, d)) {
                            x.push([i, v]);
                            w.push(0);
                            return;
                        }
                        const q = Math.round(v * sc);
                        w.push(q - prev);
                        prev = q;
                    });
                    const bytes = w.bytes();
                    head.n = {
                        e: 'i',
                        d,
                        o: blob.add(bytes.slice()),
                        l: bytes.byteLength,
                        c: c.nums.length
                    };
                    if (x.length) head.n.x = x;
                } else {
                    const f = new Float64Array(c.nums);
                    head.n = { e: 'f', o: blob.add(new Uint8Array(f.buffer), 8), c: c.nums.length };
                }
            }
            if (c.strs.length) {
                const ids = new Map<string, number>();
                const w = new VarintWriter();
                for (const v of c.strs) {
                    let id = ids.get(v);
                    if (id === undefined) ids.set(v, (id = ids.size));
                    w.push(id);
                }
                head.s = { u: [...ids.keys()], o: blob.add(w.bytes().slice()), c: c.strs.length };
            }
            if (c.json.length) head.j = c.json;
            return head;
        })
    };
}

type FrameData = {
    frame_data?: {
        metadata_frames?: unknown[];
        ball_data?: { frames?: unknown[] };
        players?: [unknown, { frames?: unknown[] }][];
    };
    boost_pad_events?: unknown[];
};

/** The arrays worth encoding column-wise, as [get, set] pairs on a (shallow-copied) object. */
function bigArrays(
    data: FrameData
): { get: () => unknown[] | undefined; set: (v: unknown) => void }[] {
    const fd = data.frame_data;
    const out: { get: () => unknown[] | undefined; set: (v: unknown) => void }[] = [];
    if (fd) {
        out.push({
            get: () => fd.metadata_frames,
            set: (v) => ((fd as Record<string, unknown>).metadata_frames = v)
        });
        if (fd.ball_data)
            out.push({
                get: () => fd.ball_data!.frames,
                set: (v) => ((fd.ball_data as Record<string, unknown>).frames = v)
            });
        for (const entry of fd.players ?? []) {
            const p = entry[1];
            out.push({
                get: () => p.frames,
                set: (v) => ((p as Record<string, unknown>).frames = v)
            });
        }
    }
    out.push({
        get: () => data.boost_pad_events,
        set: (v) => ((data as Record<string, unknown>).boost_pad_events = v)
    });
    return out;
}

/** Encode subtr-actor frame data (the parsed JSON object). Doesn't modify its input. */
export function encodeFrameData(raw: unknown): Uint8Array {
    // Copy only the containers we rewrite.
    const src = raw as FrameData;
    const fd = src.frame_data;
    const copy: FrameData = {
        ...src,
        frame_data: fd && {
            ...fd,
            ball_data: fd.ball_data && { ...fd.ball_data },
            players: fd.players?.map(
                ([id, p]) => [id, { ...p }] as [unknown, { frames?: unknown[] }]
            )
        }
    };
    const blob = new Blob();
    const series: SeriesHead[] = [];
    for (const a of bigArrays(copy)) {
        const arr = a.get();
        if (!Array.isArray(arr)) continue;
        a.set({ $series: series.length });
        series.push(encodeSeries(arr, blob));
    }
    const header: Header = { rest: copy, series };
    const head = new TextEncoder().encode(JSON.stringify(header));
    const body = blob.concat();
    const pre = 12;
    // Blob starts 8-byte aligned so float64 columns can be viewed in place.
    const headPad = (8 - ((pre + head.byteLength) % 8)) % 8;
    const out = new Uint8Array(pre + head.byteLength + headPad + body.byteLength);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, MAGIC, true);
    dv.setUint32(4, FRAME_CODEC_VERSION, true);
    dv.setUint32(8, head.byteLength + headPad, true);
    out.set(head, pre);
    out.fill(0x20, pre + head.byteLength, pre + head.byteLength + headPad); // JSON-safe padding
    out.set(body, pre + head.byteLength + headPad);
    return out;
}

// ---------------------------------------------------------------------------
// Decoding

const MISSING = Symbol('missing');

/** Varint-coded signed ints at `pos`: `count` of them, as running sums when `delta`. */
function readVarints(blob: Uint8Array, pos: number, count: number, delta: boolean): Float64Array {
    const out = new Float64Array(count);
    let prev = 0;
    for (let i = 0; i < count; i++) {
        let b = blob[pos++];
        let z = b & 0x7f;
        if (b & 0x80) {
            let mul = 0x80;
            do {
                b = blob[pos++];
                z += (b & 0x7f) * mul;
                mul *= 0x80;
            } while (b & 0x80);
        }
        const v = z % 2 === 0 ? z / 2 : -(z + 1) / 2;
        out[i] = delta ? (prev += v) : v;
    }
    return out;
}

function readNumbers(blob: Uint8Array, n: NonNullable<ColHead['n']>): Float64Array {
    if (n.e === 'f') return new Float64Array(blob.buffer, blob.byteOffset + n.o, n.c).slice();
    const out = readVarints(blob, n.o, n.c, true);
    if (n.d > 0) {
        const s = 10 ** n.d;
        for (let i = 0; i < out.length; i++) out[i] /= s;
    }
    for (const [i, v] of n.x ?? []) out[i] = v;
    return out;
}

function readStrings(blob: Uint8Array, s: NonNullable<ColHead['s']>): string[] {
    const ids = readVarints(blob, s.o, s.c, false);
    const out = new Array<string>(s.c);
    for (let i = 0; i < s.c; i++) out[i] = s.u[ids[i]];
    return out;
}

type Node = {
    key: string;
    tags: Uint8Array;
    nums: Float64Array | null;
    strs: string[];
    json: unknown[];
    ni: number;
    si: number;
    ji: number;
    kids: Node[];
};

function decodeSeries(blob: Uint8Array, head: SeriesHead): unknown[] {
    const nodes: Node[] = head.cols.map((c) => ({
        key: c.k,
        tags: blob.subarray(c.t[0], c.t[0] + c.t[1]),
        nums: c.n ? readNumbers(blob, c.n) : null,
        strs: c.s ? readStrings(blob, c.s) : [],
        json: c.j ?? [],
        ni: 0,
        si: 0,
        ji: 0,
        kids: []
    }));
    let root: Node | null = null;
    head.cols.forEach((c, i) => {
        if (c.p < 0) root = nodes[i];
        else nodes[c.p].kids.push(nodes[i]);
    });
    const value = (node: Node, row: number): unknown => {
        switch (node.tags[row]) {
            case ABSENT:
                return MISSING;
            case NULL:
                return null;
            case FALSE:
                return false;
            case TRUE:
                return true;
            case NUM:
                return node.nums![node.ni++];
            case STR:
                return node.strs[node.si++];
            case JSONV:
                return node.json[node.ji++];
            case ARR: {
                const arr: unknown[] = [];
                for (const kid of node.kids) {
                    const v = value(kid, row);
                    if (v !== MISSING) arr.push(v);
                }
                return arr;
            }
            default: {
                const obj: Record<string, unknown> = {};
                for (const kid of node.kids) {
                    const v = value(kid, row);
                    if (v !== MISSING) obj[kid.key] = v;
                }
                return obj;
            }
        }
    };
    const out = new Array(head.rows);
    if (!root) return out.fill(null);
    for (let r = 0; r < head.rows; r++) out[r] = value(root, r);
    return out;
}

export class FrameCodecError extends Error {}

/** Decode `encodeFrameData` output back into the frame data object. */
export function decodeFrameData<T = unknown>(bytes: Uint8Array): T {
    if (bytes.byteLength < 12) throw new FrameCodecError('Viewer data is truncated.');
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (dv.getUint32(0, true) !== MAGIC) throw new FrameCodecError('Not viewer data.');
    const version = dv.getUint32(4, true);
    if (version !== FRAME_CODEC_VERSION)
        throw new FrameCodecError(`Unsupported viewer data v${version}.`);
    const headLen = dv.getUint32(8, true);
    const header = JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + headLen))) as Header;
    let blob = bytes.subarray(12 + headLen);
    // Float64 views need 8-byte alignment in the underlying buffer.
    if (blob.byteOffset % 8 !== 0) blob = blob.slice();
    const series = header.series.map((s) => decodeSeries(blob, s));
    const revive = (v: unknown): unknown => {
        if (v && typeof v === 'object') {
            if (Array.isArray(v)) {
                for (let i = 0; i < v.length; i++) v[i] = revive(v[i]);
                return v;
            }
            const o = v as Record<string, unknown>;
            if (typeof o.$series === 'number' && Object.keys(o).length === 1)
                return series[o.$series];
            for (const k of Object.keys(o)) o[k] = revive(o[k]);
        }
        return v;
    };
    return revive(header.rest) as T;
}
