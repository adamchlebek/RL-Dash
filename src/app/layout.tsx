import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';
import { BackgroundPolling } from '@/components/BackgroundPolling';
import { Navigation } from '@/components/Navigation';
import { Analytics } from '@vercel/analytics/react';
import { Toaster } from 'sonner';
import { ThemeProvider, themeInitScript } from '@/providers/ThemeProvider';
import { UploadProvider } from '@/components/upload/UploadProvider';
import { GlobalDropZone } from '@/components/upload/GlobalDropZone';
import { UploadTray } from '@/components/upload/UploadTray';
import { RealtimeSync } from '@/components/RealtimeSync';
import { metadata } from './metadata';

export { metadata };

const geistSans = Geist({
    variable: '--font-geist-sans',
    subsets: ['latin']
});

const geistMono = Geist_Mono({
    variable: '--font-geist-mono',
    subsets: ['latin']
});

export default function RootLayout({
    children
}: {
    children: React.ReactNode;
}): React.ReactElement {
    return (
        <html lang="en" className="dark" suppressHydrationWarning>
            <head>
                <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
            </head>
            <body className={`${geistSans.variable} ${geistMono.variable} min-h-screen font-sans`}>
                <ThemeProvider>
                    <UploadProvider>
                        <div className="app-backdrop" />
                        <Navigation />
                        <main className="mx-auto w-full max-w-[90rem] px-4 pt-8 pb-24 sm:px-6 lg:px-8">
                            {children}
                        </main>
                        <GlobalDropZone />
                        <UploadTray />
                        <RealtimeSync />
                        <BackgroundPolling />
                        <Analytics />
                        <Toaster
                            position="bottom-left"
                            toastOptions={{
                                classNames: {
                                    toast: '!bg-surface !border-border !text-foreground !rounded-xl !shadow-2xl',
                                    description: '!text-muted'
                                }
                            }}
                        />
                    </UploadProvider>
                </ThemeProvider>
            </body>
        </html>
    );
}
