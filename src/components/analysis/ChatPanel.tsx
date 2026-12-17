'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, isToolUIPart } from 'ai';
import { ArrowDown, ArrowUp, Clock, CircleAlert, RotateCcw, Square, X } from 'lucide-react';
import type { ChatStarters } from '@/lib/analysis/ai/starters';
import { viewerTimeZone } from '@/lib/format';
import { cn } from '@/lib/utils';
import { EmptyState } from './chat/EmptyState';
import { RichText } from './chat/RichText';
import { ToolView } from './chat/ToolView';
import type { ChatMessage, ChatToolPart } from './chat/types';

// The viewer's time zone, so "Fridays" and "last night" mean their evening, not UTC's.
const transport = new DefaultChatTransport<ChatMessage>({ api: '/api/analysis/chat', body: () => ({ tz: viewerTimeZone() }) });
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

/** Three bars in the site's blue → violet → orange: the panel's mark, not a sparkle. */
function Mark({ live }: { live?: boolean }): React.ReactElement {
    return (
        <span className="border-line-2 bg-ink-2 flex h-7 w-7 shrink-0 items-end justify-center gap-[3px] rounded-lg border pb-[7px]" aria-hidden>
            {[
                ['bg-blue', 'h-[7px]'],
                ['bg-[#a99dff]', 'h-[12px]'],
                ['bg-orange', 'h-[9px]']
            ].map(([c, h], i) => (
                <span key={i} className={cn('w-[3px] rounded-full', c, h, live && 'animate-pulse')} style={live ? { animationDelay: `${i * 150}ms` } : undefined} />
            ))}
        </span>
    );
}

function Thinking(): React.ReactElement {
    return (
        <div className="text-fg-3 flex items-center gap-2 text-[12.5px]" aria-live="polite">
            <span className="flex items-end gap-[3px]" aria-hidden>
                {[0, 1, 2].map((i) => (
                    <span key={i} className="bg-fg-4 h-2.5 w-[3px] animate-pulse rounded-full" style={{ animationDelay: `${i * 160}ms` }} />
                ))}
            </span>
            Reading the stats…
        </div>
    );
}

/** Answers are capped at three sentences (four for a compilation), whatever the model writes. */
const MAX_SENTENCES = 4;

/** First `n` sentences of `text` (paragraph breaks collapse into one paragraph). */
function firstSentences(text: string, n: number): string {
    const flat = text.replace(/\s*\n+\s*/g, ' ').trim();
    // A sentence ends at . ! or ? followed by a space and a capital, digit, quote or bracket.
    // Skip common abbreviations and decimals so "vs. Ross" or "2.5 per game" don't split.
    const parts = flat.split(/(?<!\b(?:vs|e\.g|i\.e|etc|approx|avg|no)\.)(?<=[.!?])\s+(?=[A-Z0-9"“(\[*])/);
    return parts.slice(0, n).join(' ');
}

function Answer({ m, roster, live }: { m: ChatMessage; roster: ChatStarters['roster']; live: boolean }): React.ReactElement {
    const text = firstSentences(
        m.parts
            .map((p) => (p.type === 'text' ? p.text : ''))
            .filter(Boolean)
            .join('\n\n'),
        MAX_SENTENCES
    );
    // Same tool + same input twice (the model re-checking) shows once.
    const seen = new Set<string>();
    const tools = (m.parts.filter((p) => isToolUIPart(p)) as ChatToolPart[]).filter((p) => {
        const k = `${p.type}:${JSON.stringify(p.input ?? null)}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
    });
    const empty = !text && tools.every((t) => t.type === 'tool-listPlayers');
    return (
        <div className="flex flex-col gap-3">
            {text && <RichText text={text} roster={roster} lead className="text-fg-3 text-[14px] leading-[1.6]" />}
            {tools.map((p) => (
                <ToolView key={p.toolCallId} part={p} live={live} />
            ))}
            {empty && (live ? <Thinking /> : <p className="text-fg-4 text-[13px]">No answer came back. Try asking another way.</p>)}
        </div>
    );
}

/**
 * "Ask Claude": a docked panel beside the page on wide screens, a bottom sheet
 * behind a floating button on phones and tablets. One chat instance either way.
 * Answers are a short verdict plus cards rendered from the tools' results.
 */
export function ChatPanel({ enabled, starters }: { enabled: boolean; starters: ChatStarters }): React.ReactElement {
    const [open, setOpen] = useState(false);
    const [input, setInput] = useState('');
    const [away, setAway] = useState(false);
    const { messages, sendMessage, status, error, stop, setMessages, clearError, regenerate } = useChat<ChatMessage>({ transport });
    const scroller = useRef<HTMLDivElement>(null);
    const content = useRef<HTMLDivElement>(null);
    const box = useRef<HTMLTextAreaElement>(null);
    const stick = useRef(true);
    const busy = status === 'submitted' || status === 'streaming';
    const err = errorText(error);
    const limited = err ? /limit|too many|try again in about/i.test(err) : false;

    /**
     * Follow the newest answer, but never past its question: once an answer is
     * taller than the panel, the question stays at the top and you read down.
     */
    const toBottom = useCallback((smooth = false) => {
        const el = scroller.current;
        if (!el) return;
        const qs = content.current?.querySelectorAll<HTMLElement>('[data-q]');
        const q = qs?.[qs.length - 1];
        const bottom = el.scrollHeight - el.clientHeight;
        const top = q ? Math.min(bottom, q.offsetTop - 12) : bottom;
        if (Math.abs(el.scrollTop - top) > 1) el.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
    }, []);

    // Follow the answer as it grows, unless the reader scrolled up to look at something.
    useLayoutEffect(() => {
        const el = content.current;
        if (!el) return;
        const ro = new ResizeObserver(() => {
            if (stick.current) toBottom();
            const sc = scroller.current;
            if (sc) setAway(sc.scrollHeight - sc.scrollTop - sc.clientHeight >= 72);
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, [toBottom, open]);

    const onScroll = () => {
        const el = scroller.current;
        if (!el) return;
        const qs = content.current?.querySelectorAll<HTMLElement>('[data-q]');
        const q = qs?.[qs.length - 1];
        const target = Math.min(el.scrollHeight - el.clientHeight, q ? q.offsetTop - 12 : Infinity);
        const near = Math.abs(el.scrollTop - target) < 72 || el.scrollHeight - el.scrollTop - el.clientHeight < 72;
        stick.current = near;
        setAway(el.scrollHeight - el.scrollTop - el.clientHeight >= 72);
    };

    // Lock page scroll behind the sheet on small screens; Escape closes it.
    useEffect(() => {
        if (!open || window.matchMedia('(min-width: 1280px)').matches) return;
        const prev = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
        window.addEventListener('keydown', key);
        return () => {
            document.body.style.overflow = prev;
            window.removeEventListener('keydown', key);
        };
    }, [open]);

    const send = (text: string) => {
        const t = text.trim().slice(0, MAX_CHARS);
        if (!t || busy || !enabled) return;
        if (error) clearError();
        stick.current = true;
        setAway(false);
        void sendMessage({ text: t });
        setInput('');
        requestAnimationFrame(() => toBottom(true));
    };

    const reset = () => {
        stop();
        setMessages([]);
        clearError();
        setInput('');
        stick.current = true;
        setAway(false);
        box.current?.focus();
    };

    // /analysis?ask=1 opens the panel and focuses the box; ?ask=<question> also asks it.
    const asked = useRef(false);
    useEffect(() => {
        if (asked.current) return;
        asked.current = true;
        const url = new URL(window.location.href);
        const q = url.searchParams.get('ask');
        if (q == null) return;
        url.searchParams.delete('ask');
        window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
        setOpen(true);
        const text = q.trim();
        if (text && text !== '1' && enabled) send(text);
        else requestAnimationFrame(() => box.current?.focus());
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const last = messages.at(-1);
    const waiting = status === 'submitted' && last?.role === 'user';

    return (
        <>
            <button
                onClick={() => setOpen(true)}
                className={cn(
                    'border-line-2 bg-ink-2/95 text-fg fixed right-4 bottom-4 z-40 flex h-11 items-center gap-2.5 rounded-full border pr-4 pl-2 text-[14px] font-medium shadow-[0_12px_40px_rgb(0_0_0/0.55)] backdrop-blur transition-colors hover:bg-ink-3 xl:hidden',
                    open && 'hidden'
                )}
                aria-label="Ask Claude about the stats"
            >
                <Mark />
                Ask Claude
            </button>
            {open && <div className="fixed inset-0 z-40 bg-black/60 backdrop-blur-[2px] xl:hidden" onClick={() => setOpen(false)} aria-hidden />}

            <aside
                aria-label="Ask Claude"
                className={cn(
                    'border-line-2 bg-ink-1 flex-col overflow-hidden',
                    'fixed inset-x-0 bottom-0 z-50 h-[88dvh] rounded-t-2xl border-t shadow-[0_-20px_60px_rgb(0_0_0/0.5)]',
                    open ? 'flex' : 'hidden',
                    'xl:sticky xl:top-[4.5rem] xl:z-auto xl:flex xl:h-[calc(100dvh-6rem)] xl:rounded-2xl xl:border xl:shadow-none'
                )}
            >
                <div className="bg-line-2 mx-auto mt-2 h-1 w-9 shrink-0 rounded-full xl:hidden" aria-hidden />
                <div className="border-line flex items-center gap-2.5 border-b px-3.5 py-2.5">
                    <Mark live={busy} />
                    <div className="min-w-0 flex-1">
                        <h2 className="text-[13.5px] leading-tight font-semibold tracking-tight">Ask Claude</h2>
                        <p className="text-fg-4 truncate text-[11.5px] leading-tight">
                            {busy ? 'Reading the stats…' : `${starters.games} games · answers only from the stats`}
                        </p>
                    </div>
                    {messages.length > 0 && (
                        <button
                            onClick={reset}
                            className="text-fg-3 hover:bg-ink-3 hover:text-fg flex h-7 items-center gap-1.5 rounded-lg px-2 text-[12px] transition-colors"
                            title="Start a new conversation"
                        >
                            <RotateCcw className="h-3.5 w-3.5" />
                            New
                        </button>
                    )}
                    <button onClick={() => setOpen(false)} className="text-fg-3 hover:bg-ink-3 hover:text-fg flex h-8 w-8 items-center justify-center rounded-lg xl:hidden" aria-label="Close">
                        <X className="h-4 w-4" />
                    </button>
                </div>

                <div className="relative min-h-0 flex-1">
                    <div ref={scroller} onScroll={onScroll} className="relative h-full overflow-y-auto overscroll-contain">
                        <div ref={content} className="flex flex-col gap-6 px-3.5 pt-4 pb-6">
                            {messages.length === 0 && <EmptyState starters={starters} enabled={enabled} onPick={send} />}
                            {messages.map((m, i) =>
                                m.role === 'user' ? (
                                    <div key={m.id} data-q className={cn('flex justify-end', i > 0 && 'border-line border-t pt-5')}>
                                        <p className="text-fg border-signal/60 max-w-[88%] border-r-2 pr-2.5 text-right text-[14px] leading-snug font-medium whitespace-pre-wrap">
                                            {m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')}
                                        </p>
                                    </div>
                                ) : (
                                    <Answer key={m.id} m={m} roster={starters.roster} live={busy && m === last} />
                                )
                            )}
                            {waiting && <Thinking />}
                            {err && (
                                <div className={cn('flex items-start gap-2.5 rounded-xl border px-3 py-2.5', limited ? 'border-gold/25 bg-gold/[0.06]' : 'border-loss/25 bg-loss/[0.07]')} role="alert">
                                    {limited ? <Clock className="text-gold mt-0.5 h-4 w-4 shrink-0" /> : <CircleAlert className="text-loss mt-0.5 h-4 w-4 shrink-0" />}
                                    <div className="min-w-0 flex-1">
                                        <p className="text-fg text-[13px] font-medium">{limited ? 'Taking a breather' : 'That didn’t work'}</p>
                                        <p className="text-fg-3 text-[12.5px] leading-snug">{err}</p>
                                    </div>
                                    {!limited && last?.role === 'user' && (
                                        <button
                                            onClick={() => {
                                                clearError();
                                                void regenerate();
                                            }}
                                            className="border-line-2 text-fg-2 hover:bg-ink-3 hover:text-fg shrink-0 rounded-lg border px-2 py-1 text-[12px] transition-colors"
                                        >
                                            Retry
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                    {away && messages.length > 0 && (
                        <button
                            onClick={() => {
                                const el = scroller.current;
                                el?.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
                            }}
                            className="border-line-2 bg-ink-2 text-fg-2 hover:text-fg absolute bottom-3 left-1/2 flex h-7 -translate-x-1/2 items-center gap-1 rounded-full border px-2.5 text-[11.5px] shadow-[0_6px_20px_rgb(0_0_0/0.5)]"
                        >
                            <ArrowDown className="h-3 w-3" />
                            Latest
                        </button>
                    )}
                </div>

                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        send(input);
                    }}
                    className="border-line border-t p-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]"
                >
                    <div className="border-line-2 bg-ink-2 focus-within:border-fg-4 flex flex-col rounded-xl border transition-colors">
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
                            placeholder={enabled ? (messages.length ? 'Ask a follow-up…' : 'Who carries? Who’s on tilt?') : 'Chat is off'}
                            aria-label="Your question"
                            className="text-fg placeholder:text-fg-4 max-h-36 min-h-[40px] resize-none bg-transparent px-3 pt-2.5 pb-1 text-[16px] !outline-none sm:text-[14px]"
                            style={{ fieldSizing: 'content' } as React.CSSProperties}
                        />
                        <div className="flex items-center gap-2 px-2 pb-2">
                            <span className="text-fg-4 hidden pl-1 text-[11px] sm:inline">
                                <kbd className="font-sans">Enter</kbd> to send · <kbd className="font-sans">Shift+Enter</kbd> new line
                            </span>
                            {input.length > MAX_CHARS * 0.8 && <span className="text-fg-4 num ml-auto text-[11px]">{MAX_CHARS - input.length}</span>}
                            {busy ? (
                                <button
                                    type="button"
                                    onClick={() => stop()}
                                    className="border-line-2 bg-ink-3 text-fg hover:bg-ink-4 ml-auto flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] transition-colors"
                                    aria-label="Stop"
                                >
                                    <Square className="h-2.5 w-2.5 fill-current" />
                                    Stop
                                </button>
                            ) : (
                                <button
                                    type="submit"
                                    disabled={!enabled || !input.trim()}
                                    className={cn(
                                        'bg-fg text-ink-0 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-opacity disabled:opacity-25',
                                        !(input.length > MAX_CHARS * 0.8) && 'ml-auto'
                                    )}
                                    aria-label="Send"
                                >
                                    <ArrowUp className="h-4 w-4" />
                                </button>
                            )}
                        </div>
                    </div>
                </form>
            </aside>
        </>
    );
}
