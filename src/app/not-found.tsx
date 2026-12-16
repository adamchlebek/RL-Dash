import Link from 'next/link';
import { ArrowLeft, Search } from 'lucide-react';

export default function NotFound(): React.ReactElement {
    return (
        <div className="flex min-h-[60vh] items-center justify-center">
            <div className="panel w-full max-w-md p-8 text-center">
                <div className="num text-[56px] leading-none font-semibold tracking-tight">
                    <span className="text-blue">4</span>
                    <span className="text-fg-4">–</span>
                    <span className="text-orange">04</span>
                </div>
                <h1 className="mt-5 text-[20px] font-semibold tracking-tight">Whiffed it</h1>
                <p className="mt-1.5 text-[14px] text-fg-3">
                    That page doesn&apos;t exist. The game may have been deleted, or the link is off by a character.
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                    <Link
                        href="/"
                        className="inline-flex h-9 items-center gap-2 rounded-lg bg-ink-3 px-3.5 text-[13px] font-medium text-fg hover:bg-ink-4"
                    >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        Back to overview
                    </Link>
                    <Link
                        href="/games"
                        className="inline-flex h-9 items-center gap-2 rounded-lg border border-line px-3.5 text-[13px] font-medium text-fg-2 hover:border-line-2 hover:text-fg"
                    >
                        <Search className="h-3.5 w-3.5" />
                        Browse games
                    </Link>
                </div>
                <p className="mt-5 text-[12px] text-fg-4">Or press ⌘K to jump anywhere.</p>
            </div>
        </div>
    );
}
