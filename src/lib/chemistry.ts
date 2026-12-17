/**
 * Team chemistry v2, per duo and per trio: two scores out of 100 (50 = an
 * ordinary pairing in this group, per mode):
 *
 *  - Team play: how well the pair plays together, full stop (the raw level of
 *    seven pillars of team play, compared with every pairing's games).
 *  - Chemistry: the part of that which is about *this* pairing: for every
 *    component an additive model value = μ + player A + player B + opponents
 *    (ridge, ridge.ts) is fitted over all duo-games, and a pair's chemistry is
 *    what's left over (its residual) when it plays together. Two strong
 *    players score high on Team play; they only score high on Chemistry if
 *    they're better together than they each are with others.
 *
 * Seven pillars (2v2 weight / 3v3 weight), each built from components
 * measured per team per game at ingest (rating/pillars.ts) as rates per
 * opportunity:
 *   A Structure 22/24        last-man security, last-man dives, open-net time, support in time,
 *                            one touch beating both, shape for the phase
 *   B Rotation & order 20/20 right man going, same-ball clashes, hesitations, ball-side exits,
 *                            back-post arrivals, handover gap, stale first man
 *   C Defending together 15/13  stagger, stalling when outnumbered, cover after a lost challenge,
 *                            both in net, danger growth after their entries
 *   D Link-up & pressure 15/17  value added per 5 min by passes (+ chains of 3+), passes into space,
 *                            centres converted, backboard follow-ups, clears to a teammate, pass
 *                            balance, pinches & pre-jumps, pressure spells, second balls, turn-taking
 *   E Transitions 10/10      rest-defence depth and recovery when you lose it, danger in the next
 *                            5 s, counters: time to their third and numbers when you win it
 *   F Resources & set plays 6/6  both low on boost, low-boost cover, pad theft, last-man boost
 *                            detours, starving them, kickoff go-er sorted, kickoff value, team bumps
 *   G Results vs expected 12/10  goal and xG difference vs the players' individual levels (ridge)
 *
 * Frame-based shares are standardised against what every team does in the
 * same context bin (phase × ball third × score state). Every component is
 * z-scored over the mode's duo-games, then shrunk per pair with an
 * empirical-Bayes factor n / (n + k), k = within-pair variance / between-pair
 * variance of that component (so noisy components need more games). ± bands
 * are bootstrap SDs over the pair's games. Shown from 5 games, "early" under
 * 10. Resilience (dives, clashes and open-net time in the minute after
 * conceding vs the rest) adds at most ±3 to Chemistry and shows as a chip.
 * Trios: their own team-level pillars and two trio-only checks, plus at most
 * 40% their three pairs' chemistry.
 *
 * Pure functions; chemistryQueries.ts loads the data.
 */
import type { PairStats, TeamClip } from './rating/teamplay';
import { BINNED, COMPONENT_KEYS, N_BINS, PILLAR_KEYS, type ComponentKey, type PillarKey, type TeamPillars } from './rating/pillars';
import { ridge } from './ridge';

export type ChemKey = PillarKey;
export type ChemCompKey = ComponentKey | 'results';

export interface ChemPillarDef {
    key: PillarKey;
    label: string;
    /** Weight in 2v2 / 3v3. */
    w2: number;
    w3: number;
    good: string;
    bad: string;
    /** Short plain-language explanation (the tooltip). */
    info: string;
    /** The full detail, behind "More" in the tooltip. */
    more?: string;
}

export const CHEM_PILLARS: ChemPillarDef[] = [
    {
        key: 'structure',
        label: 'Structure',
        w2: 0.22,
        w3: 0.24,
        good: 'always keep a solid shape',
        bad: 'leave themselves exposed',
        info: 'Keeping a safe shape: the last man goal-side, nobody leaving the net open, support close enough for the next ball, and spacing that suits the moment.',
        more: 'Whether there’s always a sound shape: the last man goal-side and able to get back before the ball, not diving in when the other can’t cover, nobody leaving the net open, support close enough in time to the next ball, one touch not beating both of you, and spacing that suits the moment (spread with the ball, compact without it).'
    },
    {
        key: 'rotation',
        label: 'Rotation & challenge order',
        w2: 0.2,
        w3: 0.2,
        good: 'take turns cleanly',
        bad: 'get the challenge order wrong',
        info: 'Who goes when: the quickest player goes, never both for the same ball, nobody hesitating, and rotating out the back post instead of across your teammate.',
        more: 'Who goes when: the player quickest to the ball going (not the last man), no two going for the same ball, nobody hesitating when both could go, rotating out the back post rather than across the teammate’s path, a short gap between one challenge and the next, and not the same player challenging again when the other was free.'
    },
    {
        key: 'defending',
        label: 'Defending together',
        w2: 0.15,
        w3: 0.13,
        good: 'defend as a unit',
        bad: 'defend as two individuals',
        info: 'Defending as a pair: one pressing while the other sits back far post, buying time when outnumbered, covering a lost challenge, and not both sitting in net.',
        more: 'Defending as two: one pressing while the other sits back on the far post (a stagger), buying time when outnumbered, the second defender covering a lost challenge, not both sitting in net, and how much the danger grows once the opponents are in your third compared with what that situation usually gives up.'
    },
    {
        key: 'linkup',
        label: 'Link-up & pressure',
        w2: 0.15,
        w3: 0.17,
        good: 'link up and keep them pinned',
        bad: 'rarely link up',
        info: 'Playing through each other: passes that raise your chances, passing both ways, centres and backboards followed up, pinches that worked, and keeping them pinned in their half.',
        more: 'Playing through each other: how much passes add to your scoring chances (with a bonus for chains of 3+), passes into space, centres and backboard plays a teammate follows up, clears to each other, passing both ways, pinches and pre-jumps that worked, spells of pressure in their half, winning second balls after your shots, and taking turns on the ball.'
    },
    {
        key: 'transitions',
        label: 'Transitions',
        w2: 0.1,
        w3: 0.1,
        good: 'switch between attack and defence fast',
        bad: 'get caught in transition',
        info: 'The moments the ball changes hands: how safe you are when you lose it, and how fast and in what numbers you attack when you win it.',
        more: 'The moments possession changes. When you lose it: how deep your rest defence was, how quickly someone got goal-side, and how dangerous the next 5 seconds were. When you win it in your half: how quickly you got into their third and whether you had the numbers when you did.'
    },
    {
        key: 'resources',
        label: 'Resources & set plays',
        w2: 0.06,
        w3: 0.06,
        good: 'share boost and sort kickoffs',
        bad: 'fight over boost and kickoffs',
        info: 'Boost and kickoffs as a team: not both low at once, not taking a pad your teammate needed, starving theirs, and exactly one of you going on kickoffs.',
        more: 'Boost and kickoffs as a team: not both low at once, the one with boost covering for the one without, not taking the big pad a low teammate needed, the last man not detouring for boost as they attack, starving them of their big pads, exactly one of you going on kickoffs and where kickoffs leave you, and not bumping each other.'
    },
    {
        key: 'results',
        label: 'Results vs expected',
        w2: 0.12,
        w3: 0.1,
        good: 'win by more than their levels say',
        bad: 'do worse together than their levels say',
        info: 'Whether the pair wins by more (or less) than each player’s own level predicts against the opponents they faced, by goal and xG difference.',
        more: 'Goal difference and xG difference together, compared with what each player’s individual strength predicts against the opponents they actually faced (ridge team models over every game, so a strong player carrying a weak one isn’t chemistry). Half goal difference, a quarter xG for, a quarter xG against.'
    }
];
export const CHEM_PILLAR = new Map(CHEM_PILLARS.map((p) => [p.key, p]));

export interface ChemComponentDef {
    key: ChemCompKey;
    pillar: PillarKey;
    label: string;
    lowerBetter: boolean;
    /** Plain value for tables and text, e.g. "1.8 per 5 min". */
    fmt: (v: number) => string;
    /** Phrase for chips and text: what this pairing does, with its value against the group's. */
    say: (v: string, g: string) => string;
    info: string;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const p5 = (v: number) => `${v.toFixed(1)} per 5 min`;
const sec = (v: number) => `${v.toFixed(1)}s`;

export const CHEM_COMPONENTS: ChemComponentDef[] = [
    // A
    { key: 'lastMan', pillar: 'structure', label: 'Last man secure', lowerBetter: false, fmt: pct, say: (v, g) => `the last man is set (1,500+ uu goal-side and quicker home than the ball) ${v} of the time without the ball; group ${g}`, info: 'Share of the time without the ball that your deepest player is well goal-side (1,500+ uu, 2,000 in 3v3) and could beat the ball back to goal.' },
    { key: 'dives', pillar: 'structure', label: 'Last-man dives', lowerBetter: true, fmt: p5, say: (v, g) => `the last man dived ${v}; group ${g}`, info: 'The deepest player jumping or flipping into a challenge outside your third while the teammate was over half a second further from goal than the ball.' },
    { key: 'openNet', pillar: 'structure', label: 'Open net', lowerBetter: true, fmt: pct, say: (v, g) => `both are upfield of the ball ${v} of their possession; group ${g}`, info: 'Share of the opponents’ possession with every one of you upfield of the ball (nobody between it and your goal).' },
    { key: 'support', pillar: 'structure', label: 'Support in time', lowerBetter: false, fmt: pct, say: (v, g) => `the support is 0.8–2 s from the next ball and off to the side at ${v} of challenges; group ${g}`, info: 'At each challenge, the teammate 0.8–2.0 s from where the ball is going and off to the side: close enough to follow up, not so close one touch beats both.' },
    { key: 'beatBoth', pillar: 'structure', label: 'One touch beats both', lowerBetter: true, fmt: pct, say: (v, g) => `one touch beat both after ${v} of lost challenges; group ${g}`, info: 'After a lost challenge, the opponents’ touch left all of you upfield of the ball.' },
    { key: 'shape', pillar: 'structure', label: 'Shape for the phase', lowerBetter: false, fmt: pct, say: (v, g) => `the spacing suits the moment ${v} of the time; group ${g}`, info: 'Spacing that suits the phase, not “more spread is better”: 1,500–4,500 uu apart with the ball, 800–3,500 and the last man goal-side without it, 1,000–4,000 when it’s loose.' },
    // B
    { key: 'rightMan', pillar: 'rotation', label: 'Right man goes', lowerBetter: false, fmt: pct, say: (v, g) => `the quicker player goes ${v} of the time; group ${g}`, info: 'Challenges made by the player quickest to the ball (by time to ball), or by the non-last man when about as quick.' },
    { key: 'clashes', pillar: 'rotation', label: 'Same ball', lowerBetter: true, fmt: p5, say: (v, g) => `both went for the same ball ${v}; group ${g}`, info: 'Both going for the same ball at once (not a pinch or a pass).' },
    { key: 'hesitate', pillar: 'rotation', label: 'Hesitations', lowerBetter: true, fmt: p5, say: (v, g) => `both hung back from a ball they could reach ${v}; group ${g}`, info: 'A loose ball both of you could reach within 1.2 s, neither went, and the opponents got there first.' },
    { key: 'ballSide', pillar: 'rotation', label: 'Ball-side exits', lowerBetter: true, fmt: pct, say: (v, g) => `${v} of rotations cut across the teammate’s path; group ${g}`, info: 'After a challenge, rotating back through the corridor between the ball and your teammate instead of around them.' },
    { key: 'backPost', pillar: 'rotation', label: 'Back-post returns', lowerBetter: false, fmt: pct, say: (v, g) => `${v} of returns come in at the back post; group ${g}`, info: 'Rotating back into your third on the far side of the ball (or the middle of the goal).' },
    { key: 'handover', pillar: 'rotation', label: 'Handover gap', lowerBetter: true, fmt: sec, say: (v, g) => `the next challenge comes ${v} after the first; group ${g}`, info: 'Your challenge, they touch it, then your teammate’s challenge: the time between the two.' },
    { key: 'stale', pillar: 'rotation', label: 'Stale first man', lowerBetter: true, fmt: p5, say: (v, g) => `the same player challenged twice running with the other free ${v}; group ${g}`, info: 'Challenging again within 3 s of your own challenge while your teammate was quicker to the ball.' },
    // C
    { key: 'stagger', pillar: 'defending', label: 'Stagger', lowerBetter: false, fmt: pct, say: (v, g) => `one presses while the other sits far post ${v} of the time; group ${g}`, info: 'With their ball in your half: one of you within a second of it and the other goal-side, 1,500+ uu away on the far side.' },
    { key: 'stall', pillar: 'defending', label: 'Stalls when outnumbered', lowerBetter: false, fmt: pct, say: (v, g) => `outnumbered, they hold out 3 s without a shot ${v} of the time; group ${g}`, info: 'Two of them in your half with only one of you goal-side: no shot in the next 3 seconds.' },
    { key: 'cover', pillar: 'defending', label: 'Cover after a lost challenge', lowerBetter: false, fmt: pct, say: (v, g) => `the second defender covers ${v} of lost challenges; group ${g}`, info: 'A lost challenge in your half, then your teammate on the ball within 2 seconds.' },
    { key: 'bothNet', pillar: 'defending', label: 'Both in net', lowerBetter: true, fmt: pct, say: (v, g) => `both sit in net ${v} of their possession; group ${g}`, info: 'Both of you inside the goal area at once while they have it: nobody challenging.' },
    { key: 'entryXg', pillar: 'defending', label: 'Danger after entries', lowerBetter: true, fmt: (v) => `+${Math.round(v * 100)}%`, say: (v, g) => `their chances grow ${v} once in your third; group ${g}`, info: 'When they get into your third: how much their chance of scoring grows over the next 6 seconds.' },
    // D
    { key: 'passValue', pillar: 'linkup', label: 'Pass value', lowerBetter: false, fmt: (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(0)}% per 5 min`, say: (v, g) => `passes add ${v} to their chances; group ${g}`, info: 'How much your passes raise your team’s chance of scoring (minus theirs), per 5 minutes, with a bonus for chains of 3+.' },
    { key: 'passSpace', pillar: 'linkup', label: 'Passes into space', lowerBetter: false, fmt: p5, say: (v, g) => `passes into space: ${v}; group ${g}`, info: 'Passes the receiver ran onto at speed (1,400+ uu/s), reaching it before any opponent could.' },
    { key: 'centres', pillar: 'linkup', label: 'Centres converted', lowerBetter: false, fmt: pct, say: (v, g) => `${v} of centres are met by the teammate; group ${g}`, info: 'The game’s own centres, followed by a teammate’s touch within 2 seconds.' },
    { key: 'backboard', pillar: 'linkup', label: 'Backboard follow-ups', lowerBetter: false, fmt: p5, say: (v, g) => `backboard plays followed up: ${v}; group ${g}`, info: 'A touch off their back wall above the goal, then a teammate’s touch within 3 seconds.' },
    { key: 'clearMate', pillar: 'linkup', label: 'Clears to a teammate', lowerBetter: false, fmt: pct, say: (v, g) => `${v} of clears find the teammate; group ${g}`, info: 'Hard hits out of your third whose next touch is your teammate’s.' },
    { key: 'balance', pillar: 'linkup', label: 'Pass balance', lowerBetter: false, fmt: pct, say: (v, g) => `passing goes both ways (${v}); group ${g}`, info: 'The less frequent direction of passing over the more frequent one: 100% is perfectly two-way.' },
    { key: 'pinch', pillar: 'linkup', label: 'Pinches & pre-jumps', lowerBetter: false, fmt: p5, say: (v, g) => `pinches or pre-jumps that worked: ${v}; group ${g}`, info: 'Pinches that worked, and half for a pre-jump onto a teammate’s pass.' },
    { key: 'pressure', pillar: 'linkup', label: 'Pressure spells', lowerBetter: false, fmt: (v) => `${Math.round(v)}s per 5 min`, say: (v, g) => `pinned them in their half ${v}; group ${g}`, info: 'Seconds of spells of 3+ s with the ball in their half and yours.' },
    { key: 'secondBall', pillar: 'linkup', label: 'Second balls', lowerBetter: false, fmt: pct, say: (v, g) => `they win ${v} of second balls after a shot; group ${g}`, info: 'After your shot and their save or block, your team on the ball within 3 s of the shot.' },
    { key: 'turnTaking', pillar: 'linkup', label: 'Turn-taking', lowerBetter: false, fmt: pct, say: (v, g) => `${v} of their back-to-back touches switch player; group ${g}`, info: 'Consecutive touches of yours (nobody of theirs between) that switch player rather than one player dribbling on.' },
    // E
    { key: 'restDepth', pillar: 'transitions', label: 'Rest-defence depth', lowerBetter: false, fmt: (v) => `${Math.round(v).toLocaleString('en')} uu`, say: (v, g) => `the last man is ${v} goal-side when they lose it; group ${g}`, info: 'When the ball turns over to them, how far goal-side of it your deepest player was.' },
    { key: 'recover', pillar: 'transitions', label: 'Recovery when it turns over', lowerBetter: true, fmt: sec, say: (v, g) => `someone is goal-side ${v} after losing it; group ${g}`, info: 'Seconds from losing the ball until one of you is 500+ uu goal-side of it (0 if already).' },
    { key: 'dangerAfter', pillar: 'transitions', label: 'Danger after losing it', lowerBetter: true, fmt: pct, say: (v, g) => `their chance peaks at ${v} in the 5 s after a turnover; group ${g}`, info: 'The highest the opponents’ chance of scoring gets in the 5 seconds after they win it.' },
    { key: 'counterTime', pillar: 'transitions', label: 'Counter speed', lowerBetter: true, fmt: sec, say: (v, g) => `${v} from winning it in your half to their third; group ${g}`, info: 'From winning the ball in your half to the ball in their third (8 s if it never got there).' },
    { key: 'counterNum', pillar: 'transitions', label: 'Numbers on the counter', lowerBetter: false, fmt: pct, say: (v, g) => `${v} of counters arrive with the numbers; group ${g}`, info: 'When a counter reaches their third: at least as many of you near the ball as them goal-side of it.' },
    // F
    { key: 'bothLow', pillar: 'resources', label: 'Both low on boost', lowerBetter: true, fmt: pct, say: (v, g) => `both are under 25 boost ${v} of their possession; group ${g}`, info: 'Their possession with every one of you under 25 boost.' },
    { key: 'lowCover', pillar: 'resources', label: 'Low-boost cover', lowerBetter: false, fmt: pct, say: (v, g) => `when one is near empty the other covers ${v} of the time; group ${g}`, info: 'With one of you under 20 boost: another with 40+ and goal-side of the ball.' },
    { key: 'padTheft', pillar: 'resources', label: 'Pad theft', lowerBetter: true, fmt: p5, say: (v, g) => `took a big pad a low teammate needed ${v}; group ${g}`, info: 'Taking a big pad with 60+ boost while a teammate under 30 was within 1,500 uu of it.' },
    { key: 'detour', pillar: 'resources', label: 'Last-man boost detours', lowerBetter: true, fmt: pct, say: (v, g) => `the last man goes for boost as ${v} of attacks arrive; group ${g}`, info: 'Their ball into your half, and your deepest player taking a big pad in the next 3 seconds.' },
    { key: 'starve', pillar: 'resources', label: 'Starving them', lowerBetter: false, fmt: p5, say: (v, g) => `took their big pads ${v}; group ${g}`, info: 'Big pads taken in their half.' },
    { key: 'kickoffGo', pillar: 'resources', label: 'One goes on kickoffs', lowerBetter: false, fmt: pct, say: (v, g) => `exactly one goes on ${v} of kickoffs; group ${g}`, info: 'Kickoffs with exactly one of you going for the ball (not both, not nobody).' },
    { key: 'kickoffValue', pillar: 'resources', label: 'Kickoff value', lowerBetter: false, fmt: (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(0)}%`, say: (v, g) => `kickoffs leave them ${v} in scoring chance; group ${g}`, info: 'Where kickoffs leave you 2–3 s after the first touch: your chance of scoring minus theirs.' },
    { key: 'teamBumps', pillar: 'resources', label: 'Bumping each other', lowerBetter: true, fmt: p5, say: (v, g) => `they bump each other ${v}; group ${g}`, info: 'Car contact between teammates, from the game’s own feed.' },
    // G
    { key: 'results', pillar: 'results', label: 'Results vs expected', lowerBetter: false, fmt: (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)} goals a game`, say: (v, g) => `${v} vs what their levels predict; group ${g}`, info: CHEM_PILLARS[6].info }
];
export const CHEM_COMPONENT = new Map<string, ChemComponentDef>(CHEM_COMPONENTS.map((c) => [c.key, c]));

/** Games before a score is shown, before it loses the "early" tag, and for trios. */
export const CHEM_MIN_GAMES = 5;
export const CHEM_SOLID_GAMES = 10;
export const CHEM_TRIO_MIN_GAMES = 8;
/** Points per unit of the (renormalised) weighted composite. */
export const CHEM_SCALE = 15;
/** Most games' worth of doubt any component gets (also used when there's no between-pair variance to see yet). */
export const CHEM_MAX_SHRINK = 20;
/** Most the after-conceding check can move Chemistry. */
export const CHEM_RESILIENCE_MAX = 3;

/** The short explainer (tooltips); CHEMISTRY_MORE is the full version behind "More". */
export const CHEMISTRY_INFO = 'Two scores out of 100, where 50 is an ordinary pairing here. Team play: how well they play together. Chemistry: how much better they are together than apart.';

export const CHEMISTRY_MORE = `Two numbers out of 100, 50 being an ordinary pairing in this group. Team play is how well they play together: seven pillars (${CHEM_PILLARS.map((p) => `${p.label.toLowerCase()} ${Math.round(p.w2 * 100)}%`).join(', ')}; 3v3 weights a little different) measured from every replay and compared with every other pairing’s games in the same situations. Chemistry is the part that’s about the two of them: for each measure, what each player does with anyone else and who they faced is taken out, and what’s left when they play together is their chemistry, so two strong players don’t score high just for being strong. Both are pulled toward 50 by how noisy each measure is (up to ${CHEM_MAX_SHRINK} games’ worth of doubt) until they’ve played plenty together, carry a ± from resampling their games, show from ${CHEM_MIN_GAMES} games together and are tagged early under ${CHEM_SOLID_GAMES}. Up to ±${CHEM_RESILIENCE_MAX} for how they hold up in the minute after conceding.`;

// ───────────────────────── inputs ─────────────────────────

export interface ChemWho {
    playerId: string;
    name: string;
    img: string | null;
}

/** One team in one game. */
export interface ChemTeamGame {
    gameId: string;
    playedAt: number;
    mode: number;
    team: 0 | 1;
    won: boolean;
    /** Player ids on this team and the other. */
    us: string[];
    them: string[];
    gf: number;
    ga: number;
    xgf: number | null;
    xga: number | null;
    /** Seconds of play the minutes-based rates use (0 without team-play data). */
    seconds: number;
    /** Per-pair counts with player ids; null for games without team-play data (older parses). */
    pairs: (PairStats & { a: string; b: string })[] | null;
    trio: { frames: number; lastMan: number } | null;
    clips: (TeamClip & { keys: string[] })[];
    /** v2 pillar counts (player ids), null before parser v5. */
    pillars: TeamPillars | null;
}

// ───────────────────────── outputs ─────────────────────────

export interface ChemComponentOut {
    key: ChemCompKey;
    label: string;
    /** Plain value for this pairing and the mode's average pairing (formatted with CHEM_COMPONENT.fmt). */
    value: number | null;
    group: number | null;
    /** Team-play z (shrunk, + = better) and the chemistry residual (shrunk). */
    z: number;
    chem: number;
    n: number;
}

export interface ChemPillarOut {
    key: PillarKey;
    label: string;
    weight: number;
    /** Team play: shrunk mean z of the components (0 = the group's average pairing). */
    z: number;
    /** Chemistry: shrunk mean residual of the components. */
    chem: number;
    /** All components, most telling (largest |z|) first. */
    components: ChemComponentOut[];
}

export interface ChemClip {
    gameId: string;
    t: number;
    pillar: PillarKey;
    good: boolean;
    label: string;
}

export interface ChemRole {
    playerId: string;
    name: string;
    /** Share of play as the team's quickest to the ball / deepest player. */
    first: number;
    last: number;
    /** Kickoffs: went, cheated up, went for boost, stayed back. */
    ko: { go: number; cheat: number; boost: number; back: number };
}

export interface Lineup {
    mode: number;
    players: ChemWho[];
    games: number;
    wins: number;
    gf: number;
    ga: number;
    /** Games with v2 team-play data (the pillar components). */
    tracked: number;
    /** Chemistry 0–100 (interaction), null under the minimum games. */
    score: number | null;
    /** ± (bootstrap SD over their games), in points. */
    scorePm: number | null;
    /** Team play 0–100 (raw level), null under the minimum games. */
    teamPlay: number | null;
    teamPlayPm: number | null;
    early: boolean;
    /** Results vs expected: goals per game above (+) or below what their levels predict. */
    vsExpected: number | null;
    pillars: ChemPillarOut[];
    /** Strongest / weakest interaction component, in plain words with numbers. */
    strength: { key: ChemCompKey; text: string } | null;
    friction: { key: ChemCompKey; text: string } | null;
    roles: ChemRole[];
    /** Best and worst example per pillar. */
    clips: ChemClip[];
    /** Chemistry after each game together (oldest first), from 1 game. */
    trend: number[];
    /** The minute after conceding vs the rest of the game. */
    resilience: { modifier: number; text: string; after: number; base: number; secs: number } | null;
    /** Deterministic plain-English write-up. */
    summary: string;
    /** Totals over their games: pinches that worked, passing chains (2+ passes), same-ball clashes. */
    counts: { pinches: number; chains: number; clashes: number };
    /** Trios only: share of frames with the last man 2,000+ uu goal-side. */
    thirdMan?: number | null;
}

export interface ChemistryResult {
    modes: number[];
    duos: Lineup[];
    trios: Lineup[];
    /** Per mode, the average plain value of each component over all duo-games. */
    group: Record<string, Partial<Record<ChemCompKey, number>>>;
}

// ───────────────────────── maths ─────────────────────────

const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const variance = (a: number[]) => {
    if (a.length < 2) return 0;
    const m = mean(a);
    return a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1);
};
const sd = (a: number[]) => Math.sqrt(variance(a));
const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** Deterministic PRNG for the bootstrap (same input, same ±). */
function rng(seed: number) {
    let s = seed >>> 0 || 1;
    return () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 4294967296;
    };
}

/**
 * Per team-game: actual minus predicted, from player strengths fitted on every
 * game of the mode. Goal difference: gd = Σθ_us − Σθ_them. xG: xgf = μ +
 * Σatt_us − Σdef_them. Residual = ½ goal-diff residual + ¼ xG-for residual +
 * ¼ (predicted − actual) xG against.
 */
function resultResiduals(games: ChemTeamGame[]): Map<ChemTeamGame, number> {
    const ids = [...new Set(games.flatMap((g) => [...g.us, ...g.them]))];
    const ix = new Map(ids.map((id, i) => [id, i]));
    const P = ids.length;
    const seen = new Set<string>();
    const gdRows: { x: Map<number, number>; y: number }[] = [];
    const xgRows: { x: Map<number, number>; y: number }[] = [];
    for (const g of games) {
        if (!seen.has(g.gameId)) {
            seen.add(g.gameId);
            const x = new Map<number, number>();
            for (const id of g.us) x.set(ix.get(id)!, (x.get(ix.get(id)!) ?? 0) + 1);
            for (const id of g.them) x.set(ix.get(id)!, (x.get(ix.get(id)!) ?? 0) - 1);
            gdRows.push({ x, y: g.gf - g.ga });
        }
        if (g.xgf != null) {
            const x = new Map<number, number>();
            for (const id of g.us) x.set(ix.get(id)!, 1);
            for (const id of g.them) x.set(P + ix.get(id)!, -1);
            xgRows.push({ x, y: g.xgf });
        }
    }
    const gd = ridge(gdRows, P, 3, false).beta;
    const xg = xgRows.length >= 4 ? ridge(xgRows, 2 * P, 3, true) : null;
    const sum = (list: string[], f: (i: number) => number) => list.reduce((s, id) => s + f(ix.get(id)!), 0);
    const out = new Map<ChemTeamGame, number>();
    for (const g of games) {
        const rGd = g.gf - g.ga - (sum(g.us, (i) => gd[i]) - sum(g.them, (i) => gd[i]));
        if (xg && g.xgf != null && g.xga != null) {
            const pf = xg.c + sum(g.us, (i) => xg.beta[i]) - sum(g.them, (i) => xg.beta[P + i]);
            const pa = xg.c + sum(g.them, (i) => xg.beta[i]) - sum(g.us, (i) => xg.beta[P + i]);
            out.set(g, 0.5 * rGd + 0.25 * (g.xgf - pf) + 0.25 * (pa - g.xga));
        } else out.set(g, rGd);
    }
    return out;
}

/** Minimum denominator before a component's rate counts for a game (per-5 rates: a minute of play). */
const MIN_DEN: Partial<Record<ComponentKey, number>> = { balance: 2, handover: 2, backPost: 2, centres: 2, secondBall: 2, counterNum: 2, cover: 2 };
const PER5 = new Set<ComponentKey>(['dives', 'clashes', 'hesitate', 'stale', 'passValue', 'passSpace', 'backboard', 'pinch', 'pressure', 'padTheft', 'starve', 'teamBumps']);

/** Context-adjusted rates of the binned components: pooled rate + (observed − expected for its context mix). */
function binnedValues(games: ChemTeamGame[]): Map<ChemTeamGame, Partial<Record<ComponentKey, number>>> {
    const out = new Map<ChemTeamGame, Partial<Record<ComponentKey, number>>>();
    for (const k of BINNED) {
        const num = new Array<number>(N_BINS).fill(0);
        const den = new Array<number>(N_BINS).fill(0);
        for (const g of games) {
            const b = g.pillars?.bins[k];
            if (!b) continue;
            for (let i = 0; i < N_BINS; i++) {
                num[i] += b[2 * i];
                den[i] += b[2 * i + 1];
            }
        }
        const totalDen = den.reduce((s, v) => s + v, 0);
        if (!totalDen) continue;
        const pooled = num.reduce((s, v) => s + v, 0) / totalDen;
        const exp = num.map((n, i) => (den[i] ? n / den[i] : pooled));
        for (const g of games) {
            const b = g.pillars?.bins[k];
            if (!b) continue;
            let obs = 0;
            let ex = 0;
            let d = 0;
            for (let i = 0; i < N_BINS; i++) {
                obs += b[2 * i];
                ex += b[2 * i + 1] * exp[i];
                d += b[2 * i + 1];
            }
            if (d < 30) continue;
            const v = out.get(g) ?? {};
            v[k] = pooled + (obs - ex) / d;
            out.set(g, v);
        }
    }
    return out;
}

/** Plain value of every component for one team-game (null = not enough of it). */
function teamValues(g: ChemTeamGame, binned: Partial<Record<ComponentKey, number>> | undefined): Partial<Record<ComponentKey, number>> {
    const out: Partial<Record<ComponentKey, number>> = { ...binned };
    const c = g.pillars?.c;
    if (!c) return out;
    for (const k of COMPONENT_KEYS) {
        if (BINNED.includes(k)) continue;
        const v = c[k];
        if (!v) continue;
        const min = PER5.has(k) ? 0.2 : (MIN_DEN[k] ?? 3);
        if (v[1] >= min) out[k] = v[0] / v[1];
    }
    return out;
}

interface DuoGame {
    g: ChemTeamGame;
    a: string;
    b: string;
    values: Partial<Record<ChemCompKey, number>>;
    /** z (+ good) and chemistry residual per component. */
    z: Partial<Record<ChemCompKey, number>>;
    res: Partial<Record<ChemCompKey, number>>;
}

const ALL_KEYS: ChemCompKey[] = [...COMPONENT_KEYS, 'results'];
const weightOf = (p: PillarKey, mode: number) => (mode >= 3 ? CHEM_PILLAR.get(p)!.w3 : CHEM_PILLAR.get(p)!.w2);

/**
 * Empirical-Bayes shrinkage per component: k = within-pair variance / between-pair variance
 * (method of moments over pairs with 2+ games), clamped to 1–CHEM_MAX_SHRINK; a pair's mean × n / (n + k).
 * With few pairs the between-pair variance often can't be told from zero (on the 16 demo games:
 * almost every chemistry residual), and k sits at the cap.
 */
function shrinkK(groups: number[][]): number {
    const g = groups.filter((x) => x.length >= 2);
    if (g.length < 2) return CHEM_MAX_SHRINK;
    const within = mean(g.map(variance));
    const means = g.map(mean);
    const avgInv = mean(g.map((x) => 1 / x.length));
    const between = variance(means) - within * avgInv;
    if (!(between > 1e-9)) return CHEM_MAX_SHRINK;
    return clamp(within / between, 1, CHEM_MAX_SHRINK);
}

/** Additive model per component over duo-games: z ≈ μ + p_A + p_B + Σ opponents; returns each duo-game's residual. */
function interactionResiduals(dgs: DuoGame[], key: ChemCompKey): Map<DuoGame, number> {
    const rows = dgs.filter((d) => d.z[key] != null);
    const ids = [...new Set(rows.flatMap((d) => [d.a, d.b, ...d.g.them]))];
    const ix = new Map(ids.map((id, i) => [id, i]));
    const P = ids.length;
    const data = rows.map((d) => {
        const x = new Map<number, number>();
        x.set(ix.get(d.a)!, 1);
        x.set(ix.get(d.b)!, 1);
        for (const o of d.g.them) x.set(P + ix.get(o)!, (x.get(P + ix.get(o)!) ?? 0) + 1 / Math.max(1, d.g.them.length));
        return { x, y: d.z[key]! };
    });
    const out = new Map<DuoGame, number>();
    if (data.length < 4) return out;
    const fit = ridge(data, 2 * P, 2, true);
    rows.forEach((d, i) => {
        let pred = fit.c;
        for (const [j, v] of data[i].x) pred += fit.beta[j] * v;
        out.set(d, d.z[key]! - pred);
    });
    return out;
}

const CLIP_LABEL: Partial<Record<ChemCompKey, [string, string]>> = {
    dives: ['', 'Last man dived in'],
    openNet: ['', 'Left the net open'],
    beatBoth: ['', 'One touch beat both'],
    rightMan: ['', 'Wrong player went'],
    stale: ['', 'Same player went again'],
    clashes: ['', 'Same ball'],
    hesitate: ['', 'Both hesitated'],
    ballSide: ['', 'Rotated across the teammate'],
    backPost: ['Back-post rotation', ''],
    stagger: ['Stagger held', ''],
    stall: ['Held out outnumbered', ''],
    cover: ['Covered a lost challenge', ''],
    bothNet: ['', 'Both sat in net'],
    passValue: ['Passing move', ''],
    passSpace: ['Pass into space', ''],
    centres: ['Centre met', ''],
    backboard: ['Backboard follow-up', ''],
    pinch: ['Pinch that worked', ''],
    pressure: ['Pressure spell', ''],
    recover: ['', 'Slow to get goal-side'],
    counterTime: ['Quick counter', ''],
    padTheft: ['', 'Took a low teammate’s pad'],
    detour: ['', 'Last man went for boost'],
    kickoffGo: ['', 'Kickoff mix-up'],
    kickoffValue: ['Kickoff won', 'Kickoff lost'],
    teamBumps: ['', 'Bumped each other']
};

export function computeChemistry(teamGames: ChemTeamGame[], who: Map<string, ChemWho>): ChemistryResult {
    const modes = [...new Set(teamGames.filter((g) => g.us.length >= 2).map((g) => g.mode))].sort();
    const duos: Lineup[] = [];
    const trios: Lineup[] = [];
    const group: ChemistryResult['group'] = {};
    for (const mode of modes) {
        const games = teamGames.filter((g) => g.mode === mode);
        const resid = resultResiduals(games);
        const binned = binnedValues(games);
        const dgs: DuoGame[] = [];
        for (const g of games) {
            const tv = teamValues(g, binned.get(g));
            for (let i = 0; i < g.us.length; i++)
                for (let j = i + 1; j < g.us.length; j++) {
                    const [a, b] = g.us[i] < g.us[j] ? [g.us[i], g.us[j]] : [g.us[j], g.us[i]];
                    dgs.push({ g, a, b, values: { ...tv, results: resid.get(g) ?? undefined }, z: {}, res: {} });
                }
        }
        // z over the mode's duo-games, signed so + is good.
        const grp: Partial<Record<ChemCompKey, number>> = {};
        for (const key of ALL_KEYS) {
            const vals = dgs.map((d) => d.values[key]).filter((v): v is number => v != null && Number.isFinite(v));
            if (vals.length < 3) continue;
            const m = mean(vals);
            const s = sd(vals) || 1;
            grp[key] = m;
            const flip = CHEM_COMPONENT.get(key)!.lowerBetter ? -1 : 1;
            for (const d of dgs) {
                const v = d.values[key];
                if (v != null && Number.isFinite(v)) d.z[key] = ((v - m) / s) * flip;
            }
        }
        group[String(mode)] = grp;
        for (const key of ALL_KEYS) for (const [d, r] of interactionResiduals(dgs, key)) d.res[key] = r;

        const byPair = new Map<string, DuoGame[]>();
        for (const d of dgs) {
            const k = pairKey(d.a, d.b);
            (byPair.get(k) ?? byPair.set(k, []).get(k)!).push(d);
        }
        // Shrinkage per component, for the raw level and the residual.
        const kZ = new Map<ChemCompKey, number>();
        const kR = new Map<ChemCompKey, number>();
        for (const key of ALL_KEYS) {
            kZ.set(key, shrinkK([...byPair.values()].map((l) => l.map((d) => d.z[key]).filter((v): v is number => v != null))));
            kR.set(key, shrinkK([...byPair.values()].map((l) => l.map((d) => d.res[key]).filter((v): v is number => v != null))));
        }
        // Composite gains: renormalise the weighted composites to unit spread over duo-games.
        const comp = (list: DuoGame[], f: (d: DuoGame) => Partial<Record<ChemCompKey, number>>, k: Map<ChemCompKey, number> | null) => composite(mode, list, f, k);
        const tpSpread = sd(dgs.map((d) => comp([d], (x) => x.z, null).total));
        const chSpread = sd(dgs.map((d) => comp([d], (x) => x.res, null).total));
        const gainT = tpSpread > 1e-6 ? 1 / tpSpread : 2;
        const gainC = chSpread > 1e-6 ? 1 / chSpread : 2;
        const ctx: ModeCtx = { mode, grp, kZ, kR, gainT, gainC };

        for (const list of byPair.values()) {
            const [a, b] = [list[0].a, list[0].b];
            if (!who.has(a) || !who.has(b)) continue;
            duos.push(buildLineup(ctx, [a, b], list, who, CHEM_MIN_GAMES));
        }

        // Trios: their own team-level pillars (every pair of the trio carries the same team-level
        // measures, so one pair's duo-games stand for the trio), the two trio-only checks, and 40%
        // the three pairs' chemistry.
        if (mode >= 3) {
            const byTeam = new Map<string, DuoGame[]>();
            for (const d of dgs) {
                if (d.g.us.length !== 3) continue;
                const k = [...d.g.us].sort().join('|');
                const first = [...d.g.us].sort();
                if (d.a !== first[0] || d.b !== first[1]) continue;
                (byTeam.get(k) ?? byTeam.set(k, []).get(k)!).push(d);
            }
            for (const [k, list] of byTeam) {
                const ids = k.split('|');
                if (!ids.every((id) => who.has(id))) continue;
                const lu = buildLineup(ctx, ids, list, who, CHEM_TRIO_MIN_GAMES);
                const third = list.map((d) => d.g.trio).filter((t): t is { frames: number; lastMan: number } => !!t && t.frames >= 150);
                lu.thirdMan = third.length ? mean(third.map((t) => t.lastMan / t.frames)) : null;
                const pairScores = duos.filter((dl) => dl.mode === mode && dl.players.every((p) => ids.includes(p.playerId)) && dl.score != null).map((dl) => dl.score!);
                if (lu.score != null && pairScores.length) lu.score = Math.round(0.6 * lu.score + 0.4 * mean(pairScores));
                trios.push(lu);
            }
        }
    }
    const order = (x: Lineup, y: Lineup) => (y.score ?? -1) - (x.score ?? -1) || y.games - x.games;
    return { modes, duos: duos.sort(order), trios: trios.sort(order), group };
}

interface ModeCtx {
    mode: number;
    grp: Partial<Record<ChemCompKey, number>>;
    kZ: Map<ChemCompKey, number>;
    kR: Map<ChemCompKey, number>;
    gainT: number;
    gainC: number;
}

/**
 * Weighted composite over pillars for a set of duo-games: per component the
 * mean (× n / (n + k) when k is given), per pillar the mean of its components,
 * then Σ weight × pillar over the pillars with data, renormalised.
 */
function composite(mode: number, list: DuoGame[], f: (d: DuoGame) => Partial<Record<ChemCompKey, number>>, k: Map<ChemCompKey, number> | null) {
    const comps = new Map<ChemCompKey, { v: number; n: number }>();
    for (const key of ALL_KEYS) {
        const vs = list.map((d) => f(d)[key]).filter((v): v is number => v != null && Number.isFinite(v));
        if (!vs.length) continue;
        const n = vs.length;
        comps.set(key, { v: mean(vs) * (k ? n / (n + (k.get(key) ?? 8)) : 1), n });
    }
    const pillars = new Map<PillarKey, number>();
    for (const p of PILLAR_KEYS) {
        const vs = CHEM_COMPONENTS.filter((c) => c.pillar === p && comps.has(c.key)).map((c) => comps.get(c.key)!.v);
        if (vs.length) pillars.set(p, mean(vs));
    }
    let tot = 0;
    let w = 0;
    for (const [p, v] of pillars) {
        tot += weightOf(p, mode) * v;
        w += weightOf(p, mode);
    }
    return { total: w ? tot / w : 0, pillars, comps };
}

function buildLineup(ctx: ModeCtx, ids: string[], list: DuoGame[], who: Map<string, ChemWho>, minGames: number): Lineup {
    const { mode, grp, kZ, kR, gainT, gainC } = ctx;
    const sorted = [...list].sort((x, y) => x.g.playedAt - y.g.playedAt);
    const uniq = [...new Map(sorted.map((d) => [d.g.gameId + d.g.team, d.g])).values()];
    const n = uniq.length;
    const tp = composite(mode, list, (d) => d.z, kZ);
    const ch = composite(mode, list, (d) => d.res, kR);
    const to100 = (v: number, gain: number) => Math.round(clamp(50 + CHEM_SCALE * gain * v, 0, 100));
    // ± : bootstrap over their games of the unshrunk composite (how far their raw average could
    // plausibly be from where it is), in score points. The score itself is the shrunk one.
    const rand = rng(ids.join('').split('').reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7));
    const bT: number[] = [];
    const bC: number[] = [];
    if (list.length >= 2)
        for (let it = 0; it < 200; it++) {
            const sample = list.map(() => list[Math.floor(rand() * list.length)]);
            bT.push(CHEM_SCALE * gainT * composite(mode, sample, (d) => d.z, null).total);
            bC.push(CHEM_SCALE * gainC * composite(mode, sample, (d) => d.res, null).total);
        }
    const rated = n >= minGames;

    // Resilience: the minute after conceding vs the rest, (dives + clashes + open-net seconds) per 5 min.
    let resilience: Lineup['resilience'] = null;
    {
        const after = { secs: 0, n: 0 };
        const base = { secs: 0, n: 0 };
        for (const g of uniq) {
            const pl = g.pillars;
            if (!pl) continue;
            after.secs += pl.after.secs;
            after.n += pl.after.dives + pl.after.clashes + pl.after.open / 15;
            base.secs += pl.base.secs;
            base.n += pl.base.dives + pl.base.clashes + pl.base.open / 15;
        }
        if (after.secs >= 120 && base.secs >= 300) {
            const a = (after.n * 300) / after.secs;
            const b = (base.n * 300) / base.secs;
            const change = a - b;
            const modifier = Math.round(clamp(-change / 3, -CHEM_RESILIENCE_MAX, CHEM_RESILIENCE_MAX));
            const text =
                Math.abs(change) < 1.5
                    ? 'hold their shape after conceding'
                    : change > 0
                      ? `get ragged after conceding (+${change.toFixed(1)} dives, clashes or open-net seconds per 5 min)`
                      : `tighten up after conceding (${change.toFixed(1)} per 5 min)`;
            resilience = { modifier, text, after: a, base: b, secs: Math.round(after.secs) };
        }
    }
    const chemScore = rated ? clamp(to100(ch.total, gainC) + (resilience?.modifier ?? 0), 0, 100) : null;

    // Pillars and components.
    const pillars: ChemPillarOut[] = CHEM_PILLARS.map((p) => {
        const components: ChemComponentOut[] = CHEM_COMPONENTS.filter((c) => c.pillar === p.key)
            .map((c) => {
                const vs = list.map((d) => d.values[c.key]).filter((v): v is number => v != null && Number.isFinite(v));
                return {
                    key: c.key,
                    label: c.label,
                    value: vs.length ? mean(vs) : null,
                    group: grp[c.key] ?? null,
                    z: tp.comps.get(c.key)?.v ?? 0,
                    chem: ch.comps.get(c.key)?.v ?? 0,
                    n: vs.length
                };
            })
            .sort((x, y) => Math.abs(y.z) - Math.abs(x.z));
        return { key: p.key, label: p.label, weight: weightOf(p.key, mode), z: tp.pillars.get(p.key) ?? 0, chem: ch.pillars.get(p.key) ?? 0, components };
    });

    // Strength / friction from the interaction residuals, with plain numbers.
    const allComps = pillars.flatMap((p) => p.components).filter((c) => c.n >= 2 && c.value != null && c.group != null);
    const chipOf = (c: ChemComponentOut | undefined) => {
        if (!c) return null;
        const def = CHEM_COMPONENT.get(c.key)!;
        return { key: c.key, text: def.say(def.fmt(c.value!), def.fmt(c.group!)) };
    };
    const byChem = [...allComps].sort((x, y) => y.chem - x.chem);
    // Only where the pairing also stands out from the group in plain numbers (not just against its players' usual).
    const strength = rated ? chipOf(byChem.find((c) => c.chem > 0.05 && c.z >= 0.1)) : null;
    const friction = rated ? chipOf([...byChem].reverse().find((c) => c.chem < -0.05 && c.z <= -0.1)) : null;

    // Roles.
    const roles: ChemRole[] = ids.map((id) => {
        let frames = 0;
        let first = 0;
        let last = 0;
        const ko = { go: 0, cheat: 0, boost: 0, back: 0 };
        for (const g of uniq) {
            const r = g.pillars?.roles[id];
            if (!r) continue;
            frames += r.frames;
            first += r.first;
            last += r.last;
            ko.go += r.ko.go;
            ko.cheat += r.ko.cheat;
            ko.boost += r.ko.boost;
            ko.back += r.ko.back;
        }
        return { playerId: id, name: who.get(id)?.name ?? '?', first: frames ? first / frames : 0, last: frames ? last / frames : 0, ko };
    });

    // Best and worst example per pillar.
    const clips: ChemClip[] = [];
    for (const p of PILLAR_KEYS) {
        for (const good of [true, false]) {
            let best: { g: ChemTeamGame; c: TeamPillars['clips'][number] } | null = null;
            for (const g of uniq)
                for (const c of g.pillars?.clips ?? []) {
                    if (c.pillar !== p || c.good !== good || !c.keys.every((k) => ids.includes(k))) continue;
                    if (!best || c.s > best.c.s) best = { g, c };
                }
            if (best) clips.push({ gameId: best.g.gameId, t: best.c.t, pillar: p, good, label: CLIP_LABEL[best.c.comp]?.[good ? 0 : 1] || CHEM_COMPONENT.get(best.c.comp)?.label || best.c.comp });
        }
    }

    // Chemistry vs games together.
    const trend: number[] = [];
    for (let k = 1; k <= sorted.length; k++) trend.push(to100(composite(mode, sorted.slice(0, k), (d) => d.res, kR).total, gainC));

    const players = ids.map((id) => who.get(id)!);
    const vs = list.map((d) => d.values.results).filter((v): v is number => v != null);
    const lu: Lineup = {
        mode,
        players,
        games: n,
        wins: uniq.filter((g) => g.won).length,
        gf: uniq.reduce((s, g) => s + g.gf, 0),
        ga: uniq.reduce((s, g) => s + g.ga, 0),
        tracked: uniq.filter((g) => g.pillars).length,
        score: chemScore,
        scorePm: rated && bC.length ? Math.round(sd(bC)) : null,
        teamPlay: rated ? to100(tp.total, gainT) : null,
        teamPlayPm: rated && bT.length ? Math.round(sd(bT)) : null,
        early: rated && n < CHEM_SOLID_GAMES,
        vsExpected: vs.length ? mean(vs) : null,
        pillars,
        strength,
        friction,
        roles,
        clips,
        trend,
        resilience,
        summary: '',
        counts: countsOf(uniq, ids)
    };
    lu.summary = summaryOf(lu);
    return lu;
}

function countsOf(games: ChemTeamGame[], ids: string[]): Lineup['counts'] {
    const mine = games.flatMap((g) => g.clips.filter((c) => c.keys.every((k) => ids.includes(k))));
    return {
        pinches: mine.filter((c) => c.kind === 'pinch' && c.good).length,
        chains: mine.filter((c) => c.kind === 'chain').length,
        clashes: mine.filter((c) => c.kind === 'clash').length
    };
}

const names = (ps: ChemWho[]) => (ps.length === 2 ? `${ps[0].name} and ${ps[1].name}` : `${ps.slice(0, -1).map((p) => p.name).join(', ')} and ${ps.at(-1)!.name}`);

/** Deterministic plain-English write-up. */
function summaryOf(lu: Lineup): string {
    const who = names(lu.players);
    const rec = `${lu.wins}–${lu.games - lu.wins}`;
    if (lu.score == null) return `${who} have played ${lu.games} game${lu.games === 1 ? '' : 's'} together (${rec}): not enough to judge their chemistry yet.`;
    const out: string[] = [];
    const ve = lu.vsExpected;
    out.push(
        `${who} are ${rec} together${ve != null && Math.abs(ve) >= 0.15 ? `, ${Math.abs(ve).toFixed(1)} goals a game ${ve > 0 ? 'better' : 'worse'} than their individual levels predict` : ', about what their individual levels predict'}.`
    );
    out.push(`Team play ${lu.teamPlay}, chemistry ${lu.score}${lu.teamPlay != null && lu.teamPlay - lu.score >= 8 ? ': good players, but not more than the sum of their parts' : lu.teamPlay != null && lu.score - lu.teamPlay >= 8 ? ': better together than apart' : ''}.`);
    const proc = lu.pillars.filter((p) => p.key !== 'results');
    const best = [...proc].sort((a, b) => b.z - a.z)[0];
    const worst = [...proc].sort((a, b) => a.z - b.z)[0];
    if (best && best.z > 0.1) out.push(`Best at ${best.label.toLowerCase()}: they ${CHEM_PILLAR.get(best.key)!.good}.`);
    if (worst && worst.z < -0.1) out.push(`Weak spot: ${worst.label.toLowerCase()} (they ${CHEM_PILLAR.get(worst.key)!.bad}).`);
    if (lu.players.length === 2 && lu.roles.length === 2) {
        const [a, b] = lu.roles;
        const striker = a.first >= b.first ? a : b;
        if (striker.first >= 0.55) out.push(`${striker.name} is the first man ${Math.round(striker.first * 100)}% of the time.`);
    }
    if (lu.thirdMan != null) out.push(`Their last man is 2,000+ uu back ${Math.round(lu.thirdMan * 100)}% of the time.`);
    if (lu.early) out.push(`Early days: only ${lu.games} games.`);
    return out.join(' ');
}
