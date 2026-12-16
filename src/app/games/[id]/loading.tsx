function Block({ className }: { className: string }): React.ReactElement {
    return <div className={`shimmer rounded-[14px] ${className}`} />;
}

function Title(): React.ReactElement {
    return (
        <div className="mb-4 flex items-center gap-3">
            <div className="shimmer h-8 w-8 rounded-lg" />
            <div className="shimmer h-5 w-40 rounded-md" />
        </div>
    );
}

export default function Loading(): React.ReactElement {
    return (
        <div className="flex flex-col gap-12 pt-2" aria-busy="true" aria-label="Loading game">
            <div className="flex flex-col gap-4">
                <div className="shimmer h-4 w-24 rounded-md" />
                <Block className="h-[230px]" />
            </div>
            <section>
                <Title />
                <Block className="h-[300px]" />
            </section>
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[2fr_3fr]">
                <section>
                    <Title />
                    <Block className="h-[420px]" />
                </section>
                <section>
                    <Title />
                    <Block className="h-[420px]" />
                </section>
            </div>
        </div>
    );
}
