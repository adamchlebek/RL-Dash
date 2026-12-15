'use client';

import useSWR, { mutate as globalMutate, type SWRConfiguration } from 'swr';

export class ApiError extends Error {
    constructor(
        message: string,
        public status: number
    ) {
        super(message);
    }
}

export async function fetcher<T>(url: string): Promise<T> {
    const res = await fetch(url);
    if (!res.ok) {
        let message = `Request failed (${res.status})`;
        try {
            const body = await res.json();
            message = body.error || body.message || message;
        } catch {
            /* non-JSON error body */
        }
        throw new ApiError(message, res.status);
    }
    return res.json();
}

/**
 * Typed SWR wrapper. Every component asking for the same endpoint shares
 * one request and one cache entry.
 */
export function useApi<T>(url: string | null, config?: SWRConfiguration<T>) {
    return useSWR<T>(url, fetcher, {
        revalidateOnFocus: false,
        keepPreviousData: true,
        ...config
    });
}

/** Revalidate every cached API response (after uploads finish, etc.). */
export function refreshAll(): Promise<unknown> {
    return globalMutate((key) => typeof key === 'string' && key.startsWith('/api/'));
}
