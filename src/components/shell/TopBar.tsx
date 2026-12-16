'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import { Menu, Search, Settings, Upload, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { CommandPalette } from './CommandPalette';

const NAV = [
    { href: '/', label: 'Overview' },
    { href: '/games', label: 'Games' },
    { href: '/sessions', label: 'Sessions' },
    { href: '/players', label: 'Players' }
];

function Logo(): React.ReactElement {
    return (
        <Link href="/" className="flex shrink-0 items-center gap-2" aria-label="RL Dash home">
            <span className="relative flex h-7 w-7 items-center justify-center overflow-hidden rounded-lg bg-ink-3 ring-1 ring-line-2">
                <span className="absolute inset-y-0 left-0 w-1/2 bg-blue/80" />
                <span className="absolute inset-y-0 right-0 w-1/2 bg-orange/80" />
                <span className="relative h-2.5 w-2.5 rounded-full bg-fg shadow-[0_0_0_2px_var(--ink-3)]" />
            </span>
            <span className="text-[15px] font-semibold tracking-tight">RL Dash</span>
        </Link>
    );
}

export function TopBar(): React.ReactElement {
    const path = usePathname();
    const [paletteOpen, setPaletteOpen] = useState(false);
    const [menuOpen, setMenuOpen] = useState(false);
    const active = (href: string) => (href === '/' ? path === '/' : path.startsWith(href));

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                setPaletteOpen((o) => !o);
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    useEffect(() => setMenuOpen(false), [path]);

    return (
        <header className="sticky top-0 z-40 border-b border-line bg-ink-0/80 backdrop-blur-xl">
            <div className="mx-auto flex h-14 max-w-[96rem] items-center gap-3 px-4 sm:px-6 lg:gap-6 lg:px-10">
                <Logo />

                <nav className="hidden items-center gap-1 md:flex">
                    {NAV.map((item) => (
                        <Link
                            key={item.href}
                            href={item.href}
                            className={cn(
                                'relative rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors',
                                active(item.href) ? 'text-fg' : 'text-fg-3 hover:text-fg-2'
                            )}
                        >
                            {active(item.href) && (
                                <motion.span
                                    layoutId="nav-pill"
                                    className="absolute inset-0 rounded-lg bg-ink-3"
                                    transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                                />
                            )}
                            <span className="relative">{item.label}</span>
                        </Link>
                    ))}
                </nav>

                <div className="ml-auto flex items-center gap-2">
                    <button
                        onClick={() => setPaletteOpen(true)}
                        className="flex h-8 items-center gap-2 rounded-lg border border-line bg-ink-1 px-2.5 text-[13px] text-fg-3 transition-colors hover:border-line-2 hover:text-fg-2 sm:w-56"
                        aria-label="Search players and games"
                    >
                        <Search className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Search</span>
                        <kbd className="ml-auto hidden rounded-md border border-line-2 px-1.5 text-[11px] text-fg-4 sm:inline">⌘K</kbd>
                    </button>
                    <Link
                        href="/settings"
                        aria-label="Settings"
                        className={cn(
                            'hidden h-8 w-8 items-center justify-center rounded-lg transition-colors md:flex',
                            active('/settings') ? 'bg-ink-3 text-fg' : 'text-fg-3 hover:bg-ink-2 hover:text-fg-2'
                        )}
                    >
                        <Settings className="h-4 w-4" />
                    </Link>
                    <Link
                        href="/upload"
                        className="flex h-8 items-center gap-1.5 rounded-lg bg-signal px-3 text-[13px] font-semibold text-ink-0 transition-[filter] hover:brightness-110"
                    >
                        <Upload className="h-3.5 w-3.5" />
                        Upload
                    </Link>
                    <button
                        onClick={() => setMenuOpen((o) => !o)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-fg-2 hover:bg-ink-2 md:hidden"
                        aria-label={menuOpen ? 'Close menu' : 'Open menu'}
                        aria-expanded={menuOpen}
                    >
                        {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
                    </button>
                </div>
            </div>

            <AnimatePresence>
                {menuOpen && (
                    <motion.nav
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.18 }}
                        className="overflow-hidden border-t border-line md:hidden"
                    >
                        <div className="flex flex-col gap-0.5 px-3 py-2">
                            {[...NAV, { href: '/settings', label: 'Settings' }].map((item) => (
                                <Link
                                    key={item.href}
                                    href={item.href}
                                    className={cn(
                                        'rounded-lg px-3 py-2.5 text-[14px] font-medium',
                                        active(item.href) ? 'bg-ink-3 text-fg' : 'text-fg-2 hover:bg-ink-2'
                                    )}
                                >
                                    {item.label}
                                </Link>
                            ))}
                        </div>
                    </motion.nav>
                )}
            </AnimatePresence>

            <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
        </header>
    );
}
