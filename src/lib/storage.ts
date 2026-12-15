import { put, del } from '@vercel/blob';

/**
 * Backup copies of uploaded replays, kept in Vercel Blob.
 * Ballchasing holds the canonical copy, so storage is optional: with no
 * BLOB_READ_WRITE_TOKEN configured, uploads skip the backup.
 */

export const isStorageConfigured = (): boolean => !!process.env.BLOB_READ_WRITE_TOKEN;

/** Stores the replay and returns its public URL, or null when storage is not configured. */
export async function uploadReplayToStorage(
    file: Buffer,
    fileName: string,
    ballchasingId: string
): Promise<string | null> {
    if (!isStorageConfigured()) return null;
    const blob = await put(`replays/${ballchasingId}/${fileName}`, file, {
        access: 'public',
        contentType: 'application/octet-stream',
        addRandomSuffix: false,
        allowOverwrite: true
    });
    return blob.url;
}

/** storageFilePath holds the full blob URL. */
export function getStorageFileUrl(filePath: string): string | null {
    return /^https?:\/\//.test(filePath) ? filePath : null;
}

export async function deleteReplayFromStorage(filePath: string): Promise<void> {
    const url = getStorageFileUrl(filePath);
    if (url) await del(url);
}
