import * as React from 'react';
import { cn } from '@/lib/utils';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg' | 'icon';

const variants: Record<Variant, string> = {
    primary:
        'bg-foreground text-background hover:opacity-90 shadow-sm disabled:hover:opacity-100',
    secondary:
        'border border-border bg-surface text-foreground hover:bg-surface-2 hover:border-border-strong',
    ghost: 'text-muted hover:text-foreground hover:bg-surface-2',
    danger: 'bg-loss text-white hover:opacity-90'
};

const sizes: Record<Size, string> = {
    sm: 'h-8 px-3 text-xs gap-1.5 rounded-lg [&>svg]:h-3.5 [&>svg]:w-3.5',
    md: 'h-9 px-4 text-sm gap-2 rounded-lg [&>svg]:h-4 [&>svg]:w-4',
    lg: 'h-11 px-5 text-sm gap-2 rounded-xl [&>svg]:h-4 [&>svg]:w-4',
    icon: 'h-9 w-9 rounded-lg [&>svg]:h-4 [&>svg]:w-4'
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: Variant;
    size?: Size;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
    ({ className, variant = 'secondary', size = 'md', type = 'button', ...props }, ref) => (
        <button
            ref={ref}
            type={type}
            className={cn(
                'focus-visible:ring-accent/60 inline-flex shrink-0 cursor-pointer items-center justify-center font-medium whitespace-nowrap transition-all select-none focus-visible:ring-2 focus-visible:outline-none active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50',
                variants[variant],
                sizes[size],
                className
            )}
            {...props}
        />
    )
);
Button.displayName = 'Button';
