import { timingSafeEqual } from 'node:crypto';

/** Shared upload/admin password from UPLOAD_PASSWORD, sent as the x-upload-key header. */
export function checkUploadKey(req: Request): boolean {
    const expected = process.env.UPLOAD_PASSWORD;
    if (!expected) return false;
    const given = req.headers.get('x-upload-key') ?? '';
    const a = Buffer.from(given);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
}
