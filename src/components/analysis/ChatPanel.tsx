'use client';

import { useEffect, useRef, useState } from 'react';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, type UIMessage } from 'ai';
import { ArrowUp, Database, MessageCircle, RotateCcw, Sparkles, Square, X } from 'lucide-react';
import { Prose } from './Prose';
import { cn } from '@/lib/utils';

const transport = new DefaultChatTransport({ api: '/api/analysis/chat' });
const MAX_CHARS = 1000;

function errorText(e: Error | undefined): string | null {
    if (!e) return null;
    try {
        const body = JSON.parse(e.message) as { error?: string };
        if (body.error) return body.error;
    } catch {
        // not JSON
    }
    return e.message && e.message.length < 200 && !/^\s*[<{]/.test(e.message) ? e.message : 'Something went wrong. Try again in a bit.';
}

function toolLabel(type: string, input: Record<string, unknown> | undefined): string {
    const name = type.slice(5);
    const i = input ?? {};
    switch (name) {
        case 'listPlayers':
            return 'Player list';
        case 'playerReport':
            return `${i.name ?? 'Player'}'s profile`;
        case 'leaderboard':
            return `Leaderboard · ${i.stat ?? ''}`;
        case 'pair':
            return `${i.a ?? ''} & ${i.b ?? ''}`;
        case 'nights':
            return i.detail ? 'Night breakdown' : 'Recent nights';
        case 'goalProfiles':
            return i.name ? `${i.name}'s goals` : 'Goal profiles';
        case 'records':
            return 'Records';
        case 'analysis':
            return `Analysis · ${i.section ?? ''}`;
        default:
            return name;
    }
}

function Message({ m }: { m: UIMessage }): React.ReactElement {
    if (m.role === 'user') {
        const text = m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
        return (
            <div className="flex justify-end">
                <div className="bg-ink-3 text-fg max-w-[85%] rounded-2xl rounded-br-md px-3.5 py-2 text-[14px] whitespace-pre-wrap">{text}</div>
            </div>
        );
    }
    const tools = m.parts.filter((p) => p.type.startsWith('tool-')) as unknown as { type: string; toolCallId: string; state: string; input?: Record<string, unknown> }[];
    const text = m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
    return (
        <div className="flex flex-col gap-2">
            {tools.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                    {tools.map((t) => (
                        <span key={t.toolCallId} className="border-line text-fg-3 inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px]">
                            <Database className={cn('h-3 w-3', !t.state.startsWith('output') && 'text-signal animate-pulse')} />
                            {toolLabel(t.type, t.input)}
                        </span>
                    ))}
                </div>
            )}
            {text && <Prose text={text} className="text-fg-2 text-[14px] leading-relaxed" />}
        </div>
    );
}

/**
 * "Ask Claude": a docked panel beside the page on wide screens, a bottom sheet
 * behind a floating button on phones and tablets. One chat instance either way.
 */
export function ChatPanel({ enabled, starters }: { enabled: boolean; starters: string[] }): React.ReactElement {
    const [open, setOpen] = useState(false);
    const [input, setInput] = useState('');
    const { messages, sendMessage, status, error, stop, setMessages, clearError } = useChat({ transport });
    const scroller = useRef<HTMLDivElement>(null);
    const box = useRef<HTMLTextAreaElement>(null);
    const busy = status === 'submitted' || status === 'streaming';
    const err = errorText(error);

    useEffect(() => {
        const el = scroller.current;
        if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    }, [messages, status, err]);

    // Lock page scroll behind the sheet on small screens.
    useEffect(() => {
        if (!open || window.matchMedia('(min-width: 1280px)').matches) return;
        const prev = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = prev;
        };
    }, [open]);

    const send = (text: string) => {
        const t = text.trim().slice(0, MAX_CHARS);
        if (!t || busy || !enabled) return;
        if (error) clearError();
        void sendMessage({ text: t });
        setInput('');
    };

    const last = messages.at(-1);
    const thinking = status === 'submitted' || (status === 'streaming' && last?.role === 'assistant' && !last.parts.some((p) => p.type === 'text' && p.text));

    return (
        <>
            <button
                onClick={() => setOpen(true)}
                className={cn(
                    'bg-signal text-ink-0 fixed right-4 bottom-4 z-40 flex h-11 items-center gap-2 rounded-full px-4 text-[14px] font-semibold shadow-[0_10px_40px_rgb(0_0_0/0.5)] transition-[filter] hover:brightness-110 xl:hidden',
                    open && 'hidden'
                )}
                aria-label="Ask Claude about the stats"
            >
                <MessageCircle className="h-4 w-4" />
                Ask Claude
            </button>
            {open && <div className="fixed inset-0 z-40 bg-black/60 backdrop-blur-[2px] xl:hidden" onClick={() => setOpen(false)} aria-hidden />}

            <aside
                aria-label="Ask Claude"
                className={cn(
                    'border-line-2 bg-ink-1 flex-col overflow-hidden',
                    'fixed inset-x-0 bottom-0 z-50 h-[85dvh] rounded-t-2xl border-t shadow-[0_-20px_60px_rgb(0_0_0/0.5)]',
                    open ? 'flex' : 'hidden',
                    'xl:sticky xl:top-[4.5rem] xl:z-auto xl:flex xl:h-[calc(100dvh-6rem)] xl:rounded-2xl xl:border xl:shadow-none'
                )}
            >
                <div className="border-line flex items-center gap-2.5 border-b px-4 py-3">
                    <span className="bg-signal/12 text-signal flex h-8 w-8 items-center justify-center rounded-lg">
                        <Sparkles className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                        <h2 className="text-[14px] leading-tight font-semibold">Ask Claude</h2>
                        <p className="text-fg-4 truncate text-[12px]">Answers come from the stats, nothing else</p>
                    </div>
                    <div className="ml-auto flex items-center gap-1">
                        {messages.length > 0 && (
                            <button
                                onClick={() => {
                                    stop();
                                    setMessages([]);
                                    clearError();
                                }}
                                className="text-fg-3 hover:bg-ink-3 hover:text-fg flex h-8 w-8 items-center justify-center rounded-lg"
                                aria-label="New conversation"
                                title="New conversation"
                            >
                                <RotateCcw className="h-4 w-4" />
                            </button>
                        )}
                        <button onClick={() => setOpen(false)} className="text-fg-3 hover:bg-ink-3 hover:text-fg flex h-8 w-8 items-center justify-center rounded-lg xl:hidden" aria-label="Close">
                            <X className="h-4 w-4" />
                        </button>
                    </div>
                </div>

                <div ref={scroller} className="flex flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-4 py-4">
                    {messages.length === 0 && (
                        <div className="flex flex-col gap-3">
                            <p className="text-fg-3 text-[13px]">
                                {enabled
                                    ? 'Ask about anyone in the group: who carries, who to team with, what your weak spot is. Claude looks up the numbers before it answers.'
                                    : 'Claude isn’t connected on this deployment yet, so the chat is off. Everything else on the page still works.'}
                            </p>
                            {enabled && starters.length > 0 && (
                                <div className="flex flex-col items-start gap-1.5">
                                    {starters.map((s) => (
                                        <button
                                            key={s}
                                            onClick={() => send(s)}
                                            className="border-line text-fg-2 hover:border-line-2 hover:bg-ink-2 hover:text-fg rounded-xl border px-3 py-1.5 text-left text-[13px] transition-colors"
                                        >
                                            {s}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                    {messages.map((m) => (
                        <Message key={m.id} m={m} />
                    ))}
                    {thinking && (
                        <div className="text-fg-4 flex items-center gap-1.5 text-[13px]" aria-live="polite">
                            <span className="bg-signal h-1.5 w-1.5 animate-pulse rounded-full" />
                            Checking the numbers…
                        </div>
                    )}
                    {err && <div className="border-loss/30 bg-loss/10 text-fg-2 rounded-xl border px-3 py-2 text-[13px]">{err}</div>}
                </div>

                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        send(input);
                    }}
                    className="border-line border-t p-3"
                >
                    <div className="border-line-2 bg-ink-2 focus-within:border-fg-4 flex items-end gap-2 rounded-xl border p-1.5 pl-3 transition-colors">
                        <textarea
                            ref={box}
                            value={input}
                            onChange={(e) => setInput(e.target.value.slice(0, MAX_CHARS))}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                                    e.preventDefault();
                                    send(input);
                                }
                            }}
                            rows={1}
                            disabled={!enabled}
                            placeholder={enabled ? 'Ask about the stats…' : 'Chat is off'}
                            aria-label="Your question"
                            className="text-fg placeholder:text-fg-4 max-h-32 min-h-[34px] flex-1 resize-none bg-transparent py-1.5 text-[16px] !outline-none sm:text-[14px]"
                            style={{ fieldSizing: 'content' } as React.CSSProperties}
                        />
                        {busy ? (
                            <button type="button" onClick={() => stop()} className="bg-ink-4 text-fg flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" aria-label="Stop">
                                <Square className="h-3.5 w-3.5 fill-current" />
                            </button>
                        ) : (
                            <button
                                type="submit"
                                disabled={!enabled || !input.trim()}
                                className="bg-signal text-ink-0 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-opacity disabled:opacity-30"
                                aria-label="Send"
                            >
                                <ArrowUp className="h-4 w-4" />
                            </button>
                        )}
                    </div>
                </form>
            </aside>
        </>
    );
}
