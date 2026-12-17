import fs from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { AwsClient } from 'aws4fetch';

/**
 * Object storage for original replays and full analysis JSON.
 * Cloudflare R2 (S3 API) when R2_* env vars are set; otherwise a local
 * `.storage/` folder so development works offline.
 */

const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET } = process.env;
const r2 =
    R2_ACCOUNT_ID && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY && R2_BUCKET
        ? {
              client: new AwsClient({
                  accessKeyId: R2_ACCESS_KEY_ID,
                  secretAccessKey: R2_SECRET_ACCESS_KEY,
                  service: 's3',
                  region: 'auto'
              }),
              base: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${R2_BUCKET}`
          }
        : null;

const LOCAL_ROOT = path.join(process.cwd(), '.storage');

export const storageBackend = r2 ? 'r2' : 'local';

if (!r2 && process.env.VERCEL) {
    console.error('R2 is not configured: replays will not be stored.');
}

function objectUrl(key: string): string {
    return `${r2!.base}/${key.split('/').map(encodeURIComponent).join('/')}`;
}

export async function putObject(key: string, body: Uint8Array, contentType: string): Promise<void> {
    if (r2) {
        const res = await r2.client.fetch(objectUrl(key), {
            method: 'PUT',
            body,
            headers: { 'content-type': contentType, 'content-length': String(body.byteLength) }
        });
        if (!res.ok) throw new Error(`R2 PUT ${key} failed: ${res.status} ${await res.text()}`);
        return;
    }
    if (process.env.VERCEL) return;
    const file = path.join(LOCAL_ROOT, key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, body);
}

export async function getObject(key: string): Promise<Uint8Array | null> {
    if (r2) {
        const res = await r2.client.fetch(objectUrl(key));
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`R2 GET ${key} failed: ${res.status}`);
        return new Uint8Array(await res.arrayBuffer());
    }
    try {
        return new Uint8Array(await fs.readFile(path.join(LOCAL_ROOT, key)));
    } catch {
        return null;
    }
}

/** Whether an object exists (HEAD, no download). */
export async function hasObject(key: string): Promise<boolean> {
    if (r2) {
        const res = await r2.client.fetch(objectUrl(key), { method: 'HEAD' });
        if (res.status === 404) return false;
        if (!res.ok) throw new Error(`R2 HEAD ${key} failed: ${res.status}`);
        return true;
    }
    try {
        await fs.access(path.join(LOCAL_ROOT, key));
        return true;
    } catch {
        return false;
    }
}

export async function deleteObject(key: string): Promise<void> {
    if (r2) {
        const res = await r2.client.fetch(objectUrl(key), { method: 'DELETE' });
        if (!res.ok && res.status !== 404) throw new Error(`R2 DELETE ${key} failed: ${res.status}`);
        return;
    }
    await fs.rm(path.join(LOCAL_ROOT, key), { force: true });
}

/**
 * Keys are namespaced per database so a dev/demo database can never touch
 * production's objects (keys are derived from the replay id, which is shared).
 */
function keyPrefix(): string {
    if (process.env.STORAGE_PREFIX != null) return process.env.STORAGE_PREFIX;
    try {
        const schema = new URL(process.env.DATABASE_URL ?? '').searchParams.get('schema');
        return schema && schema !== 'public' ? `${schema}/` : '';
    } catch {
        return '';
    }
}

export const rawKeyFor = (guid: string) => `${keyPrefix()}replays/${guid}.replay`;
/** Precomputed 3D viewer frame data (src/lib/viewerData.ts); `version` is the codec version. */
export const viewerKeyFor = (guid: string, version: number) => `${keyPrefix()}viewer/v${version}/${guid}.bin.gz`;
export const analysisKeyFor = (guid: string, version: number) => `${keyPrefix()}analysis/v${version}/${guid}.json.gz`;

export async function putJsonGz(key: string, json: Uint8Array): Promise<void> {
    await putObject(key, gzipSync(json), 'application/gzip');
}

export async function getJsonGz<T>(key: string): Promise<T | null> {
    const bytes = await getObject(key);
    return bytes ? (JSON.parse(gunzipSync(bytes).toString('utf8')) as T) : null;
}
