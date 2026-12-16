'use client';

import { useEffect, useRef, useState } from 'react';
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
        <div className="pointer-events-none fixed inset-0 z-[100] bg-ink-0/80 backdrop-blur-sm">
            <div className="absolute inset-4 rounded-3xl border-2 border-dashed border-signal/60" />
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center">
                <p className="text-[clamp(32px,5vw,56px)] font-semibold tracking-tight">Drop replays to analyze</p>
                <p className="max-w-md text-fg-2">
                    Files or whole folders. Only private matches are kept; everything else is skipped on your machine.
                </p>
            </div>
        </div>
    );
}
