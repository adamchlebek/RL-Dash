import * as React from 'react';
import { cn } from '@/lib/utils';

export function Card({
    className,
    interactive,
    ...props
}: React.HTMLAttributes<HTMLDivElement> & { interactive?: boolean }): React.ReactElement {
    return (
        <div
            className={cn(
                'border-border bg-surface shadow-card relative rounded-2xl border',
                interactive &&
                    'hover:border-border-strong cursor-pointer transition-[border-color,transform,background-color] duration-200 hover:-translate-y-0.5',
                className
            )}
            {...props}
        />
    );
}

export function CardHeader({
    title,
    description,
    icon,
    action,
    className
}: {
    title: React.ReactNode;
    description?: React.ReactNode;
    icon?: React.ReactNode;
    action?: React.ReactNode;
    className?: string;
}): React.ReactElement {
    return (
        <div className={cn('flex items-start justify-between gap-4 px-5 pt-5', className)}>
            <div className="flex min-w-0 items-start gap-3">
                {icon && (
                    <div className="bg-surface-2 text-muted flex h-8 w-8 shrink-0 items-center justify-center rounded-lg [&>svg]:h-4 [&>svg]:w-4">
                        {icon}
                    </div>
                )}
                <div className="min-w-0">
                    <h3 className="text-foreground text-sm font-semibold tracking-tight">{title}</h3>
                    {description && <p className="text-muted mt-0.5 text-xs">{description}</p>}
                </div>
            </div>
            {action}
        </div>
    );
}

export function CardBody({
    className,
    ...props
}: React.HTMLAttributes<HTMLDivElement>): React.ReactElement {
    return <div className={cn('p-5', className)} {...props} />;
}
