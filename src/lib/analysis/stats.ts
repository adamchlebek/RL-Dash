/**
 * Small, dependency-free statistics helpers for the analysis page.
 * Everything here is pure and works on plain number arrays, so it can be
 * checked by eye (or in a scratch script) without touching the database.
 */

export const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);
export const mean = (xs: number[]): number => (xs.length ? sum(xs) / xs.length : NaN);

/** Sample variance (n − 1). NaN under two values. */
export function variance(xs: number[]): number {
    if (xs.length < 2) return NaN;
    const m = mean(xs);
    return sum(xs.map((x) => (x - m) ** 2)) / (xs.length - 1);
}
export const sd = (xs: number[]): number => Math.sqrt(variance(xs));

export function quantile(xs: number[], q: number): number {
    if (!xs.length) return NaN;
    const s = [...xs].sort((a, b) => a - b);
    const pos = (s.length - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}
export const median = (xs: number[]): number => quantile(xs, 0.5);

export const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));
export const logit = (p: number): number => Math.log(p / (1 - p));
export const expit = (x: number): number => 1 / (1 + Math.exp(-x));

/** Standard normal CDF (Abramowitz–Stegun 7.1.26, |error| < 1.5e-7). */
export function normCdf(z: number): number {
    const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
    const y =
        1 -
        ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
            t *
            Math.exp(-(z * z) / 2);
    return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

/** Two-sided p-value for a z statistic. */
export const pFromZ = (z: number): number => (Number.isFinite(z) ? 2 * (1 - normCdf(Math.abs(z))) : NaN);

/**
 * Two-sided p-value for a t statistic with `df` degrees of freedom. Uses the
 * Hill (1970) normal approximation, good to a few percent from df ≈ 3 up,
 * which is plenty for "is this a real pattern or noise" labels.
 */
export function pFromT(t: number, df: number): number {
    if (!Number.isFinite(t) || df <= 0) return NaN;
    if (df > 200) return pFromZ(t);
    const a = df - 0.5;
    const b = 48 * a * a;
    const w = a * Math.log(1 + (t * t) / df);
    const z = Math.sqrt(w) * (1 + (((((-0.4 * w - 3.3) * w - 24) * w - 85.5) / (0.8 * w * w + 100 + b)) + w + 3) / b);
    return pFromZ(z);
}

/** Inverse standard normal (Acklam), for interval bounds. */
export function normInv(p: number): number {
    const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
    const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
    const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
    const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
    const lo = 0.02425;
    if (p <= 0) return -Infinity;
    if (p >= 1) return Infinity;
    if (p < lo) {
        const q = Math.sqrt(-2 * Math.log(p));
        return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    if (p > 1 - lo) return -normInv(1 - p);
    const q = p - 0.5;
    const r = q * q;
    return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** Wilson score interval for k successes in n trials (95% by default). */
export function wilson(k: number, n: number, z = 1.96): { lo: number; hi: number; p: number } {
    if (n <= 0) return { lo: 0, hi: 1, p: NaN };
    const p = k / n;
    const den = 1 + (z * z) / n;
    const mid = (p + (z * z) / (2 * n)) / den;
    const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / den;
    return { lo: Math.max(0, mid - half), hi: Math.min(1, mid + half), p };
}

/** Pearson correlation (point-biserial when one side is 0/1). NaN when either side is constant. */
export function correlation(xs: number[], ys: number[]): number {
    const n = Math.min(xs.length, ys.length);
    if (n < 3) return NaN;
    const mx = mean(xs.slice(0, n));
    const my = mean(ys.slice(0, n));
    let sxy = 0;
    let sxx = 0;
    let syy = 0;
    for (let i = 0; i < n; i++) {
        const dx = xs[i] - mx;
        const dy = ys[i] - my;
        sxy += dx * dy;
        sxx += dx * dx;
        syy += dy * dy;
    }
    return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : NaN;
}

/** Two-sided p-value for a correlation r over n pairs (t test, df = n − 2). */
export function pForR(r: number, n: number): number {
    if (!Number.isFinite(r) || n < 4) return NaN;
    const rr = Math.min(0.999999, Math.abs(r));
    return pFromT((rr * Math.sqrt(n - 2)) / Math.sqrt(1 - rr * rr), n - 2);
}

/** Welch's t test: difference of means and its two-sided p-value. */
export function welch(a: number[], b: number[]): { diff: number; p: number } {
    const diff = mean(a) - mean(b);
    if (a.length < 2 || b.length < 2) return { diff, p: NaN };
    const va = variance(a) / a.length;
    const vb = variance(b) / b.length;
    const se = Math.sqrt(va + vb);
    if (!(se > 0)) return { diff, p: diff === 0 ? 1 : NaN };
    const df = (va + vb) ** 2 / (va ** 2 / (a.length - 1) + vb ** 2 / (b.length - 1));
    return { diff, p: pFromT(diff / se, df) };
}

/** Two-proportion z test (pooled). */
export function twoProportion(k1: number, n1: number, k2: number, n2: number): number {
    if (n1 === 0 || n2 === 0) return NaN;
    const p = (k1 + k2) / (n1 + n2);
    const se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
    if (!(se > 0)) return 1;
    return pFromZ((k1 / n1 - k2 / n2) / se);
}

/** Approximate chi-square quantile (Wilson–Hilferty). */
export function chi2Inv(p: number, k: number): number {
    const z = normInv(p);
    const a = 2 / (9 * k);
    return k * (1 - a + z * Math.sqrt(a)) ** 3;
}

/** 95% interval for a standard deviation estimated from n values. */
export function sdInterval(s: number, n: number): { lo: number; hi: number } {
    if (n < 2 || !Number.isFinite(s)) return { lo: NaN, hi: NaN };
    const df = n - 1;
    return { lo: s * Math.sqrt(df / chi2Inv(0.975, df)), hi: s * Math.sqrt(df / chi2Inv(0.025, df)) };
}

/** Ordinary least squares slope with its standard error and p-value. */
export function slope(xs: number[], ys: number[]): { slope: number; se: number; p: number } {
    const n = Math.min(xs.length, ys.length);
    if (n < 3) return { slope: NaN, se: NaN, p: NaN };
    const mx = mean(xs);
    const my = mean(ys);
    let sxx = 0;
    let sxy = 0;
    for (let i = 0; i < n; i++) {
        sxx += (xs[i] - mx) ** 2;
        sxy += (xs[i] - mx) * (ys[i] - my);
    }
    if (!(sxx > 0)) return { slope: NaN, se: NaN, p: NaN };
    const b = sxy / sxx;
    let sse = 0;
    for (let i = 0; i < n; i++) sse += (ys[i] - my - b * (xs[i] - mx)) ** 2;
    const se = Math.sqrt(sse / (n - 2) / sxx);
    return { slope: b, se, p: se > 0 ? pFromT(b / se, n - 2) : NaN };
}

/** z-scores of a column; zeros when it doesn't vary. */
export function zscores(xs: number[]): number[] {
    const m = mean(xs);
    const s = sd(xs);
    return xs.map((x) => (s > 0 ? (x - m) / s : 0));
}

// ───────────────────────── evidence labels ─────────────────────────

export type Evidence = 'strong' | 'likely' | 'hint' | 'noise';

/**
 * Turns a p-value (and sample size) into a plain-English evidence level. With
 * very few observations even a big effect stays a "hint".
 */
export function evidence(p: number, n: number): Evidence {
    if (!Number.isFinite(p)) return 'noise';
    if (p < 0.01 && n >= 20) return 'strong';
    if (p < 0.05 && n >= 10) return 'likely';
    if (p < 0.2) return 'hint';
    return 'noise';
}

export const EVIDENCE_LABEL: Record<Evidence, string> = {
    strong: 'Strong',
    likely: 'Likely real',
    hint: 'Tentative',
    noise: 'Could be noise'
};

/** Sample-size label for a count of games. */
export function sampleLabel(n: number): 'solid' | 'decent' | 'thin' | 'too early' {
    if (n >= 60) return 'solid';
    if (n >= 25) return 'decent';
    if (n >= 8) return 'thin';
    return 'too early';
}

// ───────────────────────── clustering ─────────────────────────

/** Deterministic PRNG (mulberry32) so archetypes don't reshuffle on every load. */
export function rng(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const dist2 = (a: number[], b: number[]) => a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0);

export interface KMeansResult {
    k: number;
    centroids: number[][];
    labels: number[];
    inertia: number;
}

/** k-means with k-means++ seeding and a few restarts; deterministic for a given seed. */
export function kmeans(points: number[][], k: number, { restarts = 12, iters = 100, seed = 7 } = {}): KMeansResult {
    const n = points.length;
    const rand = rng(seed);
    let best: KMeansResult | null = null;
    for (let r = 0; r < restarts; r++) {
        // k-means++ seeding
        const cents: number[][] = [points[Math.floor(rand() * n)].slice()];
        while (cents.length < k) {
            const d = points.map((p) => Math.min(...cents.map((c) => dist2(p, c))));
            const total = sum(d);
            let pick = rand() * total;
            let idx = 0;
            for (; idx < n - 1 && pick > d[idx]; idx++) pick -= d[idx];
            cents.push(points[total > 0 ? idx : Math.floor(rand() * n)].slice());
        }
        let labels = new Array<number>(n).fill(0);
        for (let it = 0; it < iters; it++) {
            const next = points.map((p) => {
                let bi = 0;
                let bd = Infinity;
                cents.forEach((c, i) => {
                    const dd = dist2(p, c);
                    if (dd < bd) {
                        bd = dd;
                        bi = i;
                    }
                });
                return bi;
            });
            const changed = next.some((l, i) => l !== labels[i]);
            labels = next;
            for (let c = 0; c < k; c++) {
                const members = points.filter((_, i) => labels[i] === c);
                if (members.length) cents[c] = members[0].map((_, j) => mean(members.map((m) => m[j])));
            }
            if (!changed && it > 0) break;
        }
        const inertia = sum(points.map((p, i) => dist2(p, cents[labels[i]])));
        const used = new Set(labels).size;
        if (used === k && (!best || inertia < best.inertia - 1e-9)) best = { k, centroids: cents.map((c) => c.slice()), labels, inertia };
    }
    return best ?? { k, centroids: [], labels: [], inertia: Infinity };
}

/** Mean silhouette width of a clustering (−1 … 1; higher = cleaner groups). */
export function silhouette(points: number[][], labels: number[]): number {
    const n = points.length;
    const ks = [...new Set(labels)];
    if (ks.length < 2 || ks.length >= n) return NaN;
    const d = (i: number, j: number) => Math.sqrt(dist2(points[i], points[j]));
    const scores = points.map((_, i) => {
        const own = labels[i];
        const mates = points.map((__, j) => j).filter((j) => j !== i && labels[j] === own);
        if (!mates.length) return 0;
        const a = mean(mates.map((j) => d(i, j)));
        const b = Math.min(
            ...ks.filter((k) => k !== own).map((k) => mean(points.map((__, j) => j).filter((j) => labels[j] === k).map((j) => d(i, j))))
        );
        return (b - a) / Math.max(a, b);
    });
    return mean(scores);
}

/**
 * Logistic "team strength" model: P(team A wins) = σ(Σθ_A − Σθ_B), fitted by
 * gradient descent with an L2 (ridge) prior that pulls everyone towards 0
 * (average). Returns θ per player id.
 */
export function fitStrengths(
    games: { a: string[]; b: string[]; aWon: boolean }[],
    { lambda = 1, iters = 500 } = {}
): Map<string, number> {
    const theta = new Map<string, number>();
    const count = new Map<string, number>();
    for (const g of games)
        for (const id of [...g.a, ...g.b]) {
            theta.set(id, 0);
            count.set(id, (count.get(id) ?? 0) + 1);
        }
    // Damped diagonal Newton steps: the curvature of each θ is about n/4 + λ.
    for (let it = 0; it < iters; it++) {
        const grad = new Map<string, number>();
        for (const [id, t] of theta) grad.set(id, lambda * t);
        for (const g of games) {
            const s = sum(g.a.map((id) => theta.get(id)!)) - sum(g.b.map((id) => theta.get(id)!));
            const err = expit(s) - (g.aWon ? 1 : 0);
            for (const id of g.a) grad.set(id, grad.get(id)! + err);
            for (const id of g.b) grad.set(id, grad.get(id)! - err);
        }
        let move = 0;
        for (const [id, gr] of grad) {
            const step = (0.5 * gr) / (count.get(id)! / 4 + lambda);
            theta.set(id, theta.get(id)! - step);
            move = Math.max(move, Math.abs(step));
        }
        if (move < 1e-8) break;
    }
    return theta;
}
