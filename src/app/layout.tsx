import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import { Analytics } from '@vercel/analytics/react';
import { NavTracker } from '@/components/ui/BackButton';
import { Toaster } from 'sonner';
import './globals.css';
import { TopBar } from '@/components/shell/TopBar';
import { UploadProvider } from '@/components/upload/UploadProvider';
import { GlobalDropZone } from '@/components/upload/GlobalDropZone';
import { UploadTray } from '@/components/upload/UploadTray';
import { WatchPrefetch } from '@/components/viewer/WatchPrefetch';

const geist = Geist({ variable: '--font-geist', subsets: ['latin'] });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] });

export const metadata: Metadata = {
    title: { default: 'RL Dash', template: '%s · RL Dash' },
    description: 'Every private match we play, taken apart frame by frame.'
};

export default function RootLayout({
    children,
    modal
}: {
    children: React.ReactNode;
    /** @modal slot: the 3D viewer when a watch link is opened from inside the app. */
    modal: React.ReactNode;
}): React.ReactElement {
    return (
        <html lang="en" className={`${geist.variable} ${geistMono.variable}`}>
            <body className="min-h-screen font-sans text-[14px] leading-relaxed">
                <UploadProvider>
                    <div className="backdrop" aria-hidden />
                    <NavTracker />
                    <WatchPrefetch />
                    <TopBar />
                    <main className="mx-auto w-full max-w-[96rem] px-4 pt-6 pb-28 sm:px-6 lg:px-10">{children}</main>
                    {/* Own wrapper: with no siblings, Next's scroll-on-navigate skips the fixed
                        modal and leaves the page underneath where it was. */}
                    <div>{modal}</div>
                    <GlobalDropZone />
                    <UploadTray />
                    <Analytics />
                    <Toaster
                        position="bottom-left"
                        toastOptions={{
                            classNames: {
                                toast: '!bg-ink-2 !border-line-2 !text-fg !rounded-xl !font-sans',
                                description: '!text-fg-2'
                            }
                        }}
                    />
                </UploadProvider>
            </body>
        </html>
    );
}
