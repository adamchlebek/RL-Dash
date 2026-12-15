'use client';

import { useEffect, useRef, useState } from 'react';
import { UploadCloud } from 'lucide-react';
import { useUploads } from './UploadProvider';

/** Recursively collect files from a drop, including dropped folders. */
async function filesFromDataTransfer(dt: DataTransfer): Promise<File[]> {
    const entries = Array.from(dt.items ?? [])
        .map((item) => (item.kind === 'file' ? item.webkitGetAsEntry?.() : null))
        .filter((e): e is FileSystemEntry => !!e);

    if (entries.length === 0) return Array.from(dt.files ?? []);

    const out: File[] = [];
    const walk = async (entry: FileSystemEntry): Promise<void> => {
        if (entry.isFile) {
            const file = await new Promise<File>((res, rej) =>
                (entry as FileSystemFileEntry).file(res, rej)
            );
            out.push(file);
        } else if (entry.isDirectory) {
            const reader = (entry as FileSystemDirectoryEntry).createReader();
            // readEntries returns results in chunks; keep reading until empty.
            for (;;) {
                const batch = await new Promise<FileSystemEntry[]>((res, rej) =>
                    reader.readEntries(res, rej)
                );
                if (batch.length === 0) break;
                await Promise.all(batch.map(walk));
            }
        }
    };
    await Promise.all(entries.map(walk));
    return out;
}

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');

export function GlobalDropZone(): React.ReactElement | null {
    const { addFiles } = useUploads();
    const [active, setActive] = useState(false);
    const depth = useRef(0);

    useEffect(() => {
        const onEnter = (e: DragEvent) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            depth.current++;
            setActive(true);
        };
        const onOver = (e: DragEvent) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        };
        const onLeave = (e: DragEvent) => {
            if (!hasFiles(e)) return;
            depth.current = Math.max(0, depth.current - 1);
            if (depth.current === 0) setActive(false);
        };
        const onDrop = async (e: DragEvent) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            depth.current = 0;
            setActive(false);
            if (!e.dataTransfer) return;
            const files = await filesFromDataTransfer(e.dataTransfer);
            if (files.length) addFiles(files);
        };
        window.addEventListener('dragenter', onEnter);
        window.addEventListener('dragover', onOver);
        window.addEventListener('dragleave', onLeave);
        window.addEventListener('drop', onDrop);
        return () => {
            window.removeEventListener('dragenter', onEnter);
            window.removeEventListener('dragover', onOver);
            window.removeEventListener('dragleave', onLeave);
            window.removeEventListener('drop', onDrop);
        };
    }, [addFiles]);

    if (!active) return null;

    return (
        <div className="animate-fade-in pointer-events-none fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-6 backdrop-blur-md">
            <div className="border-accent/70 bg-surface/90 shadow-card relative flex w-full max-w-xl flex-col items-center rounded-3xl border-2 border-dashed px-10 py-16 text-center">
                <div className="bg-accent-soft text-accent mb-5 flex h-16 w-16 items-center justify-center rounded-2xl">
                    <UploadCloud className="h-8 w-8 animate-bounce" />
                </div>
                <p className="text-foreground text-xl font-semibold tracking-tight">
                    Drop replays to upload
                </p>
                <p className="text-muted mt-2 text-sm">
                    .replay files or whole folders. Everything else gets ignored.
                </p>
            </div>
        </div>
    );
}
