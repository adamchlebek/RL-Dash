import Link from 'next/link';

export default function NotFound(): React.ReactElement {
    return (
        <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
            <p className="text-subtle font-mono text-sm">404</p>
            <h1 className="text-foreground mt-2 text-3xl font-semibold tracking-tight">
                Whiffed it.
            </h1>
            <p className="text-muted mt-2 text-sm">That page doesn&apos;t exist, or it was demoed.</p>
            <Link
                href="/"
                className="bg-foreground text-background mt-6 inline-flex h-9 items-center rounded-lg px-4 text-sm font-medium hover:opacity-90"
            >
                Back to the dashboard
            </Link>
        </div>
    );
}
