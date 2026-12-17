/**
 * Rocket League replay header reader.
 *
 * A .replay file starts with a header: sizes/CRC, engine versions, a game
 * type string, then a list of typed properties (MatchType, TeamSize, Date,
 * PlayerStats, …) terminated by "None". We walk that list properly,
 * including nested arrays and bools, to read MatchType without a full parse.
 *
 * Layout reference: the open-source boxcars / rattletrap parsers.
 */

export type HeaderValue = string | number | boolean | bigint | HeaderProps[] | HeaderProps | null;
export interface HeaderProps {
    [key: string]: HeaderValue;
}

export interface ReplayHeader {
    /** e.g. "Private", "Online", "Offline", or "Unknown" when the header can't be read */
    match_type: string;
    properties?: HeaderProps;
    error?: string;
}

const latin1 = new TextDecoder('latin1');
const utf16 = new TextDecoder('utf-16le');

/** Works on both Node Buffers and browser Uint8Arrays. */
class Reader {
    offset = 0;
    private view: DataView;
    constructor(
        private bytes: Uint8Array,
        private end: number
    ) {
        this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    }

    private need(n: number): void {
        if (n < 0 || this.offset + n > this.end) {
            throw new Error(`Header truncated at byte ${this.offset}`);
        }
    }
    u8(): number {
        this.need(1);
        return this.view.getUint8(this.offset++);
    }
    u32(): number {
        this.need(4);
        const v = this.view.getUint32(this.offset, true);
        this.offset += 4;
        return v;
    }
    i32(): number {
        this.need(4);
        const v = this.view.getInt32(this.offset, true);
        this.offset += 4;
        return v;
    }
    f32(): number {
        this.need(4);
        const v = this.view.getFloat32(this.offset, true);
        this.offset += 4;
        return v;
    }
    u64(): bigint {
        this.need(8);
        const v = this.view.getBigUint64(this.offset, true);
        this.offset += 8;
        return v;
    }
    skip(n: number): void {
        this.need(n);
        this.offset += n;
    }
    /** Length-prefixed string; a negative length means UTF-16LE. */
    str(): string {
        const len = this.i32();
        if (len === 0) return '';
        const bytes = len < 0 ? -len * 2 : len;
        if (bytes > 1 << 20) throw new Error('Implausible string length');
        this.need(bytes);
        const slice = this.bytes.subarray(this.offset, this.offset + bytes);
        this.offset += bytes;
        return (len < 0 ? utf16 : latin1).decode(slice).replace(/\0+$/, '');
    }
}

const MAX_DEPTH = 8;

function readProps(r: Reader, depth = 0): HeaderProps {
    if (depth > MAX_DEPTH) throw new Error('Header nesting too deep');
    const props: HeaderProps = {};
    for (let i = 0; i < 4096; i++) {
        const key = r.str();
        if (key === 'None' || key === '') return props;
        const kind = r.str();
        const size = r.u32();
        r.u32(); // array index, always 0 in headers
        props[key] = readValue(r, kind, size, depth);
    }
    throw new Error('Too many header properties');
}

function readValue(r: Reader, kind: string, size: number, depth: number): HeaderValue {
    switch (kind) {
        case 'IntProperty':
            return r.i32();
        case 'StrProperty':
        case 'NameProperty':
            return r.str();
        case 'FloatProperty':
            return r.f32();
        case 'BoolProperty':
            return r.u8() !== 0;
        case 'QWordProperty':
            return r.u64();
        case 'ByteProperty': {
            // Enum name, then the value. Exceptions: an enum named "None" is a
            // raw byte (e.g. Term/Dummy inside PlayerID structs), and older
            // replays store platform enums as the name alone.
            const enumName = r.str();
            if (enumName === 'None') return r.u8();
            if (enumName === 'OnlinePlatform_Steam' || enumName === 'OnlinePlatform_PS4') {
                return enumName;
            }
            return r.str();
        }
        case 'ArrayProperty': {
            const count = r.i32();
            if (count < 0 || count > 10000) throw new Error('Implausible array length');
            const items: HeaderProps[] = [];
            for (let i = 0; i < count; i++) items.push(readProps(r, depth + 1));
            return items;
        }
        case 'StructProperty': {
            r.str(); // struct type name
            return readProps(r, depth + 1);
        }
        default:
            // Unknown type: trust the declared size to skip it.
            r.skip(size);
            return null;
    }
}

/** Bytes needed to parse the header: the size prefix plus the header itself. */
export function headerLength(firstBytes: Uint8Array): number {
    if (firstBytes.byteLength < 4) return 0;
    const view = new DataView(firstBytes.buffer, firstBytes.byteOffset, 4);
    return 8 + view.getUint32(0, true);
}

/**
 * Reads the replay header. Never throws: an unreadable header comes back as
 * match_type "Unknown" so callers can decide how strict to be. Accepts the
 * whole file or just its first headerLength() bytes.
 */
export function parseReplayHeader(bytes: Uint8Array): ReplayHeader {
    try {
        if (bytes.byteLength < 16) throw new Error('File too small to be a replay');
        const r = new Reader(bytes, bytes.byteLength);
        const headerSize = r.u32();
        if (headerSize < 16 || 8 + headerSize > bytes.byteLength) throw new Error('Invalid header size');
        const bounded = new Reader(bytes, 8 + headerSize);
        bounded.skip(8); // header size + CRC
        const major = bounded.u32();
        const minor = bounded.u32();
        if (major >= 868 && minor >= 18) bounded.u32(); // net version

        const gameType = bounded.str();
        if (!gameType.startsWith('TAGame.')) throw new Error(`Unexpected game type "${gameType}"`);

        const properties = readProps(bounded);
        const matchType = properties.MatchType;
        return {
            match_type: typeof matchType === 'string' && matchType ? matchType : 'Unknown',
            properties
        };
    } catch (error) {
        return {
            match_type: 'Unknown',
            error: error instanceof Error ? error.message : 'Unreadable header'
        };
    }
}

/** Human-readable reason a replay was refused by the private-match check. */
export function notPrivateReason(matchType: string): string {
    switch (matchType) {
        case 'Private':
            return '';
        case 'Online':
            return 'Ranked or casual match, not private';
        case 'Offline':
            return 'Offline match vs bots, not private';
        case 'Unknown':
            return "Couldn't read the replay header to confirm it's private";
        default:
            return `${matchType} match, not private`;
    }
}

/** Games before this year aren't kept. */
/**
 * Oldest year of games the site keeps. NEXT_PUBLIC_MIN_YEAR overrides it (the
 * browser checks headers too, so it must be a public env var); default 2026.
 */
export const MIN_YEAR = Number(process.env.NEXT_PUBLIC_MIN_YEAR) || 2026;

/** Year the match was played, from MatchStartEpoch or the Date property. */
export function headerYear(props: HeaderProps | undefined): number | null {
    if (!props) return null;
    const epoch = Number(props.MatchStartEpoch);
    if (Number.isFinite(epoch) && epoch > 1_000_000_000) return new Date(epoch * 1000).getUTCFullYear();
    const m = String(props.Date ?? '').match(/^(\d{4})-/);
    return m ? Number(m[1]) : null;
}

/**
 * Why a replay won't be kept, or '' if it will: it must be a private 2v2+
 * match played in MIN_YEAR or later. Used by the browser, the API and scripts.
 */
export function rejectReason(header: ReplayHeader): string {
    const notPrivate = notPrivateReason(header.match_type);
    if (notPrivate) return notPrivate;
    if (Number(header.properties?.TeamSize) === 1) return '1v1 games aren\'t tracked';
    const year = headerYear(header.properties);
    if (year !== null && year < MIN_YEAR) return `Played in ${year}; only ${MIN_YEAR}+ games are kept`;
    return '';
}
