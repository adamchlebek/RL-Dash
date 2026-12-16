import { redirect } from 'next/navigation';

/** Leaders now live on the overview; keep old links (and their mode) working. */
export default async function LeadersPage({
    searchParams
}: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<never> {
    const raw = (await searchParams).mode;
    const mode = Array.isArray(raw) ? raw[0] : raw;
    redirect(mode === '2' || mode === '3' ? `/?mode=${mode}#leaders` : '/#leaders');
}
