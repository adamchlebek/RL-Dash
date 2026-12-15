/**
 * Seeds realistic-looking dummy games for local development / demos.
 *
 *   DATABASE_URL="...&schema=demo" node scripts/seed-demo.mjs [games=180]
 *
 * Refuses to run against the `public` schema unless SEED_ALLOW_PUBLIC=1,
 * so it can't pollute real data by accident. Wipes the target schema first.
 */
import { PrismaClient } from '@prisma/client';

const url = process.env.DATABASE_URL || '';
const schema = new URL(url.replace(/^postgres(ql)?:/, 'http:')).searchParams.get('schema') || 'public';
if (schema === 'public' && process.env.SEED_ALLOW_PUBLIC !== '1') {
    console.error('Refusing to seed the public schema. Add &schema=demo to DATABASE_URL.');
    process.exit(1);
}

const prisma = new PrismaClient();
const GAMES = Number(process.argv[2] || 180);

// Deterministic RNG so every seed looks the same.
let s = 42;
const rand = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
const between = (a, b) => a + rand() * (b - a);
const int = (a, b) => Math.floor(between(a, b + 1));
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const poisson = (l) => {
    let k = 0,
        p = 1;
    const L = Math.exp(-l);
    do {
        k++;
        p *= rand();
    } while (p > L);
    return k - 1;
};
const shuffle = (arr) => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
};
const normalize = (xs) => {
    const t = xs.reduce((a, b) => a + b, 0);
    return xs.map((x) => (x / t) * 100);
};

// skill: overall strength · off: scoring · def: saving · agg: demos · air: aerial · boost: boost greed
const ROSTER = [
    { name: 'BoostGoblin', skill: 0.62, off: 0.55, def: 0.45, agg: 0.4, air: 0.45, boost: 0.95 },
    { name: 'FlipReset', skill: 0.7, off: 0.75, def: 0.35, agg: 0.25, air: 0.95, boost: 0.6 },
    { name: 'WhiffCity', skill: 0.38, off: 0.45, def: 0.4, agg: 0.55, air: 0.5, boost: 0.5 },
    { name: 'CeilingShot', skill: 0.58, off: 0.65, def: 0.45, agg: 0.3, air: 0.8, boost: 0.55 },
    { name: 'PinchHitter', skill: 0.66, off: 0.9, def: 0.3, agg: 0.35, air: 0.55, boost: 0.65 },
    { name: 'DemoDuck', skill: 0.5, off: 0.45, def: 0.4, agg: 0.98, air: 0.3, boost: 0.7 },
    { name: 'KickoffKing', skill: 0.55, off: 0.5, def: 0.6, agg: 0.4, air: 0.4, boost: 0.45 },
    { name: 'BackpostBrick', skill: 0.6, off: 0.3, def: 0.95, agg: 0.2, air: 0.35, boost: 0.35 }
];
const MAPS = ['DFH Stadium', 'Mannfield', 'Champions Field', 'Urban Central', 'Beckwith Park', 'Utopia Coliseum', 'Neo Tokyo', 'Salty Shores'];

function genPlayer(p, ctx) {
    const { goals, assists, saves, duration, teamSize, conceded } = ctx;
    const shots = goals + poisson(1.5 + p.off * 3);
    const score = goals * 100 + assists * 50 + saves * 50 + shots * 10 + int(40, 160);
    const [ground, lowAir, highAir] = normalize([between(55, 70) - p.air * 8, between(25, 33), between(2, 6) + p.air * 10]);
    const [def, neu, off] = normalize([between(35, 50) + p.def * 12 - p.off * 6, between(28, 36), between(15, 25) + p.off * 12]);
    const [b0, b1, b2, b3] = normalize([between(20, 35) - p.boost * 8, between(20, 30), between(15, 25), between(15, 30) + p.boost * 10]);
    const speed = between(1380, 1520) + p.skill * 180 + p.air * 40;
    const mostBack = Math.min(85, (100 / teamSize) * (0.7 + p.def * 0.8) + between(-4, 4));
    return {
        score,
        goals,
        assists,
        saves,
        shots,
        shotsAgainst: 0,
        goalsAgainst: conceded,
        shootingPercentage: shots ? (goals / shots) * 100 : 0,
        mvp: false,
        boostBPM: between(320, 380) + p.boost * 120,
        boostBCPM: between(330, 390) + p.boost * 120,
        boostAvgAmount: between(38, 48) + p.boost * 10,
        boostAmountCollected: int(2600, 3600) + Math.round(p.boost * 1400),
        boostAmountStolen: int(250, 600) + Math.round(p.boost * 700),
        boostTimeZeroBoost: (duration * b0) / 400,
        boostPercentZeroBoost: b0 / 2.2,
        boostTimeFullBoost: duration * 0.05,
        boostPercentFullBoost: between(3, 10) + p.boost * 5,
        boostPercentBoost0_25: b0,
        boostPercentBoost25_50: b1,
        boostPercentBoost50_75: b2,
        boostPercentBoost75_100: b3,
        movementAvgSpeed: speed,
        movementTotalDistance: Math.round(speed * duration * between(0.95, 1.05)),
        movementPercentSupersonicSpeed: between(7, 13) + p.skill * 10,
        movementPercentBoostSpeed: between(40, 48),
        movementPercentSlowSpeed: between(38, 48) - p.skill * 8,
        movementPercentGround: ground,
        movementPercentLowAir: lowAir,
        movementPercentHighAir: highAir,
        movementTimeGround: (duration * ground) / 100,
        movementTimeLowAir: (duration * lowAir) / 100,
        movementTimeHighAir: (duration * highAir) / 100,
        movementTimeSupersonicSpeed: duration * 0.12,
        movementCountPowerslide: int(25, 55),
        movementAvgPowerslideDuration: between(0.12, 0.22),
        positioningPercentDefensiveThird: def,
        positioningPercentNeutralThird: neu,
        positioningPercentOffensiveThird: off,
        positioningPercentDefensiveHalf: def + neu / 2,
        positioningPercentOffensiveHalf: off + neu / 2,
        positioningPercentBehindBall: between(62, 72) + p.def * 8 - p.off * 4,
        positioningPercentInfrontBall: 0,
        positioningPercentMostBack: mostBack,
        positioningPercentMostForward: Math.max(5, (100 / teamSize) * (0.6 + p.off * 0.8) + between(-4, 4)),
        positioningPercentClosestToBall: (100 / teamSize) * (0.7 + p.off * 0.5) + between(-3, 3),
        positioningPercentFarthestFromBall: (100 / teamSize) * (0.7 + p.def * 0.5),
        positioningAvgDistanceToBall: between(2300, 2900) - p.off * 300,
        positioningAvgDistanceToMates: between(3000, 3800),
        demoInflicted: poisson(0.25 + p.agg * 2.2),
        demoTaken: poisson(0.7),
        goalsAgainstWhileLastDefender: 0
    };
}

/** Splits n events across players, weighted. */
function distribute(n, weights) {
    const out = weights.map(() => 0);
    const total = weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < n; i++) {
        let r = rand() * total;
        for (let j = 0; j < weights.length; j++) {
            r -= weights[j];
            if (r <= 0) {
                out[j]++;
                break;
            }
        }
    }
    return out;
}

function teamTotals(players) {
    const sum = (k) => players.reduce((a, p) => a + (p[k] || 0), 0);
    const avg = (k) => sum(k) / players.length;
    return {
        score: sum('score'),
        goals: sum('goals'),
        assists: sum('assists'),
        saves: sum('saves'),
        shots: sum('shots'),
        shootingPercentage: sum('shots') ? (sum('goals') / sum('shots')) * 100 : 0,
        boostBPM: avg('boostBPM'),
        boostAmountCollected: sum('boostAmountCollected'),
        boostAmountStolen: sum('boostAmountStolen'),
        boostTimeZeroBoost: sum('boostTimeZeroBoost'),
        boostTimeFullBoost: sum('boostTimeFullBoost'),
        movementTotalDistance: sum('movementTotalDistance'),
        movementTimeSupersonicSpeed: sum('movementTimeSupersonicSpeed'),
        movementTimeGround: sum('movementTimeGround'),
        movementTimeLowAir: sum('movementTimeLowAir'),
        movementTimeHighAir: sum('movementTimeHighAir'),
        positioningAvgDistanceToBall: avg('positioningAvgDistanceToBall'),
        demoInflicted: sum('demoInflicted'),
        demoTaken: sum('demoTaken')
    };
}

async function main() {
    console.log(`Seeding ${GAMES} games into schema "${schema}"…`);
    await prisma.player.deleteMany();
    await prisma.replay.deleteMany();
    await prisma.team.deleteMany();
    await prisma.globalPlayer.deleteMany();
    await prisma.edgeConfig.deleteMany();

    const gps = [];
    for (const [i, r] of ROSTER.entries()) {
        gps.push(
            await prisma.globalPlayer.create({
                data: { platform: 'steam', platformId: `demo-${i}`, name: r.name, forfeitCount: int(0, 4) }
            })
        );
    }
    // Background polling would call Ballchasing for nothing in a demo.
    await prisma.edgeConfig.create({ data: { key: 'polling_enabled', value: { value: false } } });

    const now = Date.now();
    const span = 180 * 24 * 3600 * 1000;
    const tasks = [];

    for (let g = 0; g < GAMES; g++) {
        // Sessions: games cluster on evenings.
        const t = new Date(now - span + (span * g) / GAMES + int(0, 3) * 3600 * 1000);
        t.setHours(19 + int(0, 4), int(0, 59));
        const teamSize = rand() < 0.6 ? 3 : 2;
        const lineup = shuffle(ROSTER.map((r, i) => ({ ...r, gp: gps[i] }))).slice(0, teamSize * 2);
        const blue = lineup.slice(0, teamSize);
        const orange = lineup.slice(teamSize);
        const str = (team) => team.reduce((a, p) => a + p.skill, 0) / team.length + between(-0.12, 0.12);
        const [sb, so] = [str(blue), str(orange)];
        let gb = poisson(Math.max(0.4, 2.6 + (sb - so) * 6));
        let go = poisson(Math.max(0.4, 2.6 + (so - sb) * 6));
        let overtime = false;
        let otSeconds = 0;
        if (gb === go) {
            overtime = true;
            otSeconds = int(10, 240);
            if (rand() < sb / (sb + so)) gb++;
            else go++;
        }
        const duration = 300 + otSeconds;

        const build = (team, goals, conceded, otherGoals) => {
            const g = distribute(goals, team.map((p) => 0.3 + p.off * 1.5));
            const a = distribute(Math.round(goals * between(0.4, 0.8)), team.map((p) => 0.6 + p.skill));
            const sv = distribute(poisson(1.5 + otherGoals * 0.6), team.map((p) => 0.3 + p.def * 1.4));
            const lastMan = distribute(Math.round(conceded * 0.55), team.map((p) => 0.3 + p.def));
            return team.map((p, i) => ({
                p,
                stats: {
                    ...genPlayer(p, { goals: g[i], assists: a[i], saves: sv[i], duration, teamSize, conceded }),
                    goalsAgainstWhileLastDefender: lastMan[i]
                }
            }));
        };
        const bp = build(blue, gb, go, go);
        const op = build(orange, go, gb, gb);
        const winners = gb > go ? bp : op;
        winners.reduce((best, x) => (x.stats.score > best.stats.score ? x : best)).stats.mvp = true;

        const mkTeam = (color, ps, goalsAgainst) => ({
            create: {
                color,
                ...teamTotals(ps.map((x) => x.stats)),
                goalsAgainst,
                possessionTime: between(120, 180),
                players: {
                    create: ps.map(({ p, stats }) => ({
                        name: p.name,
                        carName: pick(['Octane', 'Fennec', 'Dominus', 'Breakout']),
                        ...stats,
                        globalPlayer: {
                            connect: { platform_platformId: { platform: 'steam', platformId: p.gp.platformId } }
                        }
                    }))
                }
            }
        });

        tasks.push(() =>
            prisma.replay.create({
                data: {
                    ballchasingId: `demo-${g.toString().padStart(4, '0')}`,
                    fileName: `demo-${g}.replay`,
                    status: 'completed',
                    uploadedAt: t,
                    processedAt: t,
                    date: t,
                    mapName: pick(MAPS),
                    matchType: 'Private',
                    teamSize,
                    duration,
                    overtime,
                    overtimeSeconds: otSeconds,
                    blueTeam: mkTeam('blue', bp, go),
                    orangeTeam: mkTeam('orange', op, gb)
                }
            })
        );
    }

    for (let i = 0; i < tasks.length; i += 12) {
        await Promise.all(tasks.slice(i, i + 12).map((f) => f()));
        process.stdout.write(`\r  ${Math.min(i + 12, tasks.length)}/${tasks.length}`);
    }
    console.log('\nDone.');
}

main()
    .catch((e) => {
        console.error(e);
        process.exit(1);
    })
    .finally(() => prisma.$disconnect());
