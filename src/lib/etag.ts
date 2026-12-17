import { fingerprint } from './snapshots';

/**
 * JSON that changes only with the data: revalidated on every use with an ETag
 * of the data fingerprint, so it's never stale after an upload and an unchanged
 * answer is a 304 (and `build` doesn't run).
 */
export async function dataJson(req: Request, build: () => Promise<Response | unknown>, extra = ''): Promise<Response> {
    const etag = `"${(await fingerprint()).replace(/[^\w:.|-]/g, '')}${extra ? `:${extra}` : ''}"`;
    const headers = { 'Cache-Control': 'private, no-cache', ETag: etag };
    if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
    const out = await build();
    if (out instanceof Response) return out;
    return Response.json(out, { headers });
}
