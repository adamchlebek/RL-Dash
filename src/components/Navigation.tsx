'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
    LayoutDashboard,
    Loader2,
    Moon,
    Settings,
    Sun,
    Swords,
    Trophy,
    UploadCloud,
    Users,
    Files
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useTheme } from '@/providers/ThemeProvider';
import { useUploads } from './upload/UploadProvider';
import { useApi } from '@/lib/api';

const links = [
    { href: '/', label: 'Dashboard', icon: LayoutDashboard },
    { href: '/games', label: 'Games', icon: Trophy },
    { href: '/players', label: 'Players', icon: Users },
    { href: '/teams', label: 'Matchups', icon: Swords },
    { href: '/replays', label: 'Replays', icon: Files }
];

function Logo(): React.ReactElement {
    return (
        <Link href="/" className="group flex items-center gap-2.5">
            <span className="relative flex h-8 w-8 items-center justify-center overflow-hidden rounded-xl">
                <span className="absolute inset-0 bg-[linear-gradient(135deg,var(--blue)_0%,var(--blue)_50%,var(--orange)_50%,var(--orange)_100%)]" />
                <span className="relative h-3.5 w-3.5 rounded-full bg-white shadow-[0_0_12px_rgba(255,255,255,0.8)] transition-transform duration-300 group-hover:scale-110" />
            </span>
            <span className="text-foreground text-[15px] font-semibold tracking-tight">
                RL Dash
            </span>
        </Link>
    );
}

function ProcessingPill(): React.ReactElement | null {
    const { data } = useApi<{ processingCount: number }>('/api/replays/poll', {
        refreshInterval: 15000
    });
    const n = data?.processingCount ?? 0;
    if (n === 0) return null;
    return (
        <Link
            href="/replays?status=processing"
            className="bg-gold-soft text-gold hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium md:inline-flex"
        >
            <Loader2 className="h-3 w-3 animate-spin" />
            {n} processing
        </Link>
    );
}

export function Navigation(): React.ReactElement {
    const pathname = usePathname();
    const { theme, toggleTheme } = useTheme();
    const { openPicker, isBusy, counts } = useUploads();

    const isActive = (href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href));

    return (
        <header className="border-border bg-background/75 sticky top-0 z-40 border-b backdrop-blur-xl">
            <div className="mx-auto flex h-14 max-w-[90rem] items-center gap-6 px-4 sm:px-6 lg:px-8">
                <Logo />
                <nav className="hidden items-center gap-1 md:flex">
                    {links.map(({ href, label, icon: Icon }) => (
                        <Link
                            key={href}
                            href={href}
                            className={cn(
                                'relative flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors',
                                isActive(href)
                                    ? 'text-foreground bg-surface-2'
                                    : 'text-muted hover:text-foreground'
                            )}
                        >
                            <Icon className="h-4 w-4" />
                            {label}
                        </Link>
                    ))}
                </nav>

                <div className="ml-auto flex items-center gap-1.5">
                    <ProcessingPill />
                    <button
                        onClick={openPicker}
                        className="bg-foreground text-background flex h-9 cursor-pointer items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-opacity hover:opacity-90"
                    >
                        {isBusy ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                            <UploadCloud className="h-4 w-4" />
                        )}
                        <span className="hidden sm:inline">
                            {isBusy ? `Uploading ${counts.active}` : 'Upload'}
                        </span>
                    </button>
                    <Link
                        href="/settings"
                        className={cn(
                            'flex h-9 w-9 items-center justify-center rounded-lg transition-colors',
                            isActive('/settings')
                                ? 'bg-surface-2 text-foreground'
                                : 'text-muted hover:text-foreground hover:bg-surface-2'
                        )}
                        aria-label="Settings"
                    >
                        <Settings className="h-4 w-4" />
                    </Link>
                    <button
                        onClick={toggleTheme}
                        className="text-muted hover:text-foreground hover:bg-surface-2 flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg transition-colors"
                        aria-label="Toggle theme"
                    >
                        {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                    </button>
                </div>
            </div>

            {/* Mobile nav */}
            <nav className="scrollbar-thin flex gap-1 overflow-x-auto px-4 pb-2 md:hidden">
                {links.map(({ href, label, icon: Icon }) => (
                    <Link
                        key={href}
                        href={href}
                        className={cn(
                            'flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-medium',
                            isActive(href) ? 'bg-surface-2 text-foreground' : 'text-muted'
                        )}
                    >
                        <Icon className="h-3.5 w-3.5" />
                        {label}
                    </Link>
                ))}
            </nav>
        </header>
    );
}
