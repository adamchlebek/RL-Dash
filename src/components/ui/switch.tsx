'use client';

import * as React from 'react';
import * as SwitchPrimitives from '@radix-ui/react-switch';

export interface SwitchProps extends React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root> {
    disabled?: boolean;
}

export function Switch({ className, disabled, ...props }: SwitchProps) {
    return (
        <SwitchPrimitives.Root
            className={`relative h-[24px] w-[42px] cursor-pointer rounded-full bg-surface-3 border border-border outline-none transition-colors disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-accent data-[state=checked]:border-transparent ${className}`}
            disabled={disabled}
            {...props}
        >
            <SwitchPrimitives.Thumb
                className={`block h-[18px] w-[18px] translate-x-0.5 shadow-sm rounded-full bg-white transition-transform duration-100 will-change-transform data-[state=checked]:translate-x-[19px] ${
                    disabled ? 'animate-pulse' : ''
                }`}
            />
        </SwitchPrimitives.Root>
    );
}
