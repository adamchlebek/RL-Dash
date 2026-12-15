'use client';

import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import GameOverview from './GameOverview';

export default function GamePage(): React.ReactElement {
    const { id } = useParams<{ id: string }>();

    return (
        <div className="space-y-5">
            <Link
                href="/games"
                className="text-muted hover:text-foreground inline-flex items-center gap-1.5 text-sm font-medium transition-colors"
            >
                <ArrowLeft className="h-4 w-4" />
                All games
            </Link>
            <GameOverview gameId={id} />
        </div>
    );
}
