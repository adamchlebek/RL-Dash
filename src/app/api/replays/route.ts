import { NextRequest, NextResponse } from 'next/server';
import axios from 'axios';
import { uploadReplay } from '@/lib/ballchasing';
import { prisma, checkDatabaseConnection } from '@/lib/prisma';
import { uploadReplayToStorage, getStorageFileUrl } from '@/lib/storage';
import { parseReplayHeader, notPrivateReason } from '@/lib/replayHeader';

export const maxDuration = 60;

const MAX_BYTES = 50 * 1024 * 1024;

async function shouldCheckPrivateMatches(): Promise<boolean> {
    try {
        const row = await prisma.edgeConfig.findUnique({ where: { key: 'check_private_matches' } });
        const v = (row?.value as { value?: unknown } | null)?.value;
        return typeof v === 'boolean' ? v : true;
    } catch {
        return true;
    }
}

function fail(error: string, status: number, code?: string): NextResponse {
    return NextResponse.json({ error, code }, { status });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
    let file: File | null = null;
    try {
        const formData = await request.formData();
        file = formData.get('file') as File | null;
    } catch {
        return fail('Could not read upload', 400, 'bad_request');
    }

    if (!file) return fail('No file provided', 400, 'bad_request');
    if (!file.name.toLowerCase().endsWith('.replay')) {
        return fail('Only .replay files are supported', 415, 'bad_type');
    }
    if (file.size === 0) return fail('File is empty', 400, 'empty');
    if (file.size > MAX_BYTES) return fail('File is larger than 50 MB', 413, 'too_large');

    const buffer = Buffer.from(await file.arrayBuffer());

    // Private-match check runs here so the client only sends each file once.
    const skipCheck = request.nextUrl.searchParams.get('skipPrivateCheck') === '1';
    if (!skipCheck && (await shouldCheckPrivateMatches())) {
        // Fails closed: an unreadable header ("Unknown") is refused too.
        const header = parseReplayHeader(buffer);
        if (header.match_type !== 'Private') {
            return fail(
                notPrivateReason(header.match_type),
                422,
                'not_private'
            );
        }
    }

    let ballchasing;
    try {
        ballchasing = await uploadReplay(buffer, file.name);
    } catch (error) {
        console.error('Ballchasing upload failed:', error);
        if (axios.isAxiosError(error)) {
            const status = error.response?.status;
            if (status === 429) {
                const retryAfter = Number(error.response?.headers?.['retry-after']) || 10;
                const res = fail('Ballchasing is rate limiting uploads', 429, 'rate_limited');
                res.headers.set('Retry-After', String(Math.min(120, Math.max(2, retryAfter))));
                return res;
            }
            if (status === 408 || error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
                return fail('Ballchasing took too long to respond', 504, 'timeout');
            }
            if (status === 401 || status === 403) return fail('Ballchasing API key rejected', 502, 'auth');
            if (status === 400) {
                const msg = (error.response?.data as { error?: string })?.error;
                return fail(msg ? `Ballchasing: ${msg}` : 'Ballchasing rejected this replay', 400, 'rejected');
            }
        }
        return fail('Upload to Ballchasing failed', 502, 'upstream');
    }

    let storageFilePath: string | null = null;
    try {
        storageFilePath = await uploadReplayToStorage(buffer, file.name, ballchasing.id);
    } catch (storageError) {
        // Storage is a backup copy; never fail the upload because of it.
        console.error('Failed to upload to storage:', storageError);
    }

    try {
        const isDbConnected = await checkDatabaseConnection();
        let record: {
            id: string;
            ballchasingId: string;
            fileName: string | null;
            status: string;
            uploadedAt: Date;
            storageFilePath: string | null;
        };

        if (isDbConnected) {
            const existing = await prisma.replay.findUnique({
                where: { ballchasingId: ballchasing.id }
            });
            if (existing) {
                record =
                    !existing.storageFilePath && storageFilePath
                        ? await prisma.replay.update({
                              where: { id: existing.id },
                              data: { storageFilePath }
                          })
                        : existing;
            } else {
                record = await prisma.replay.create({
                    data: {
                        ballchasingId: ballchasing.id,
                        fileName: file.name,
                        status: 'processing',
                        storageFilePath
                    }
                });
            }
        } else {
            console.warn('Database connection failed, using in-memory record');
            record = {
                id: crypto.randomUUID(),
                ballchasingId: ballchasing.id,
                fileName: file.name,
                status: 'processing',
                uploadedAt: new Date(),
                storageFilePath
            };
        }

        return NextResponse.json({
            id: record.id,
            ballchasingId: record.ballchasingId,
            fileName: record.fileName,
            status: record.status,
            uploadedAt: record.uploadedAt,
            storageFilePath: record.storageFilePath,
            storageUrl: record.storageFilePath ? getStorageFileUrl(record.storageFilePath) : null,
            isDuplicate: ballchasing.isDuplicate || false
        });
    } catch (error) {
        console.error('Error saving replay:', error);
        return fail('Uploaded, but saving to the database failed', 500, 'db');
    }
}
