/**
 * A tiny isomorphic PNG encoder for small alpha masks (heatmaps): grey + alpha,
 * 8 bits, stored (uncompressed) deflate. A 32×24 heat grid becomes a ~1 KB
 * data URL instead of ~1,500 SVG rects.
 */

let crcTable: Uint32Array | null = null;
function crc32(bytes: Uint8Array): number {
    if (!crcTable) {
        crcTable = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
            crcTable[n] = c >>> 0;
        }
    }
    let c = 0xffffffff;
    for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
    let a = 1;
    let b = 0;
    for (const x of bytes) {
        a = (a + x) % 65521;
        b = (b + a) % 65521;
    }
    return ((b << 16) | a) >>> 0;
}

const u32 = (v: number) => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];

function chunk(type: string, data: number[] | Uint8Array): number[] {
    const body = new Uint8Array(4 + data.length);
    for (let i = 0; i < 4; i++) body[i] = type.charCodeAt(i);
    body.set(data, 4);
    return [...u32(data.length), ...body, ...u32(crc32(body))];
}

/** zlib stream with stored blocks (no compression; the data is tiny). */
function zlibStored(raw: Uint8Array): number[] {
    const out = [0x78, 0x01];
    for (let i = 0; i < raw.length || i === 0; i += 65535) {
        const block = raw.subarray(i, i + 65535);
        const last = i + 65535 >= raw.length ? 1 : 0;
        out.push(last, block.length & 0xff, block.length >>> 8, ~block.length & 0xff, (~block.length >>> 8) & 0xff, ...block);
        if (last) break;
    }
    out.push(...u32(adler32(raw)));
    return out;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function base64(bytes: number[]): string {
    let s = '';
    for (let i = 0; i < bytes.length; i += 3) {
        const [a, b = 0, c = 0] = [bytes[i], bytes[i + 1], bytes[i + 2]];
        const n = (a << 16) | (b << 8) | c;
        s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? B64[n & 63] : '=');
    }
    return s;
}

/** White pixels with the given alpha (0–1), row-major, as a PNG data URL. */
export function alphaMaskPng(width: number, height: number, alpha: (x: number, y: number) => number): string {
    const raw = new Uint8Array(height * (1 + width * 2));
    let o = 0;
    for (let y = 0; y < height; y++) {
        raw[o++] = 0; // filter: none
        for (let x = 0; x < width; x++) {
            raw[o++] = 255;
            raw[o++] = Math.round(Math.max(0, Math.min(1, alpha(x, y))) * 255);
        }
    }
    const ihdr = [...u32(width), ...u32(height), 8, 4, 0, 0, 0];
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', ihdr), ...chunk('IDAT', zlibStored(raw)), ...chunk('IEND', [])];
    return `data:image/png;base64,${base64(png)}`;
}
