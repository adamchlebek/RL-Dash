/**
 * Everything the site search can find, built on the server from the DB.
 * Dates are sent as ISO strings; the browser turns them into local date words.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { STATS } from '../statCatalog';
import { GOAL_STYLES, STYLE_ALIASES, type GoalStyle } from '../goalStyle';
import { getSessions } from '../insights';
import type { SearchDoc } from './fuzzy';

export const PAGES: SearchDoc[] = [
    { id: 'page:/', kind: 'page', title: 'Overview', href: '/', keywords: ['home', 'dashboard', 'main'] },
    { id: 'page:/games', kind: 'page', title: 'Games', href: '/games', keywords: ['matches', 'replays', 'history'] },
    { id: 'page:/sessions', kind: 'page', title: 'Sessions', href: '/sessions', keywords: ['nights', 'series', 'recaps'] },
    { id: 'page:/players', kind: 'page', title: 'Players', href: '/players', keywords: ['people', 'profiles', 'friends'] },
    { id: 'page:/teams', kind: 'page', title: 'Teams', href: '/teams', keywords: ['chemistry', 'duos', 'trios', 'lineups', 'partners', 'teamwork', 'pinches', 'passing chains'] },
    { id: 'page:/stats', kind: 'page', title: 'All stats', href: '/stats', keywords: ['stats', 'statistics', 'numbers'] },
    { id: 'page:/analysis', kind: 'page', title: 'Analysis', href: '/analysis', keywords: ['ai', 'claude', 'chat', 'insights', 'report', 'what wins'] },
    { id: 'page:/upload', kind: 'page', title: 'Upload replays', href: '/upload', keywords: ['upload', 'add games', 'import'] },
    { id: 'page:/settings', kind: 'page', title: 'Settings', href: '/settings', keywords: ['admin', 'reanalyze', 'avatars'] }
];

const SECTIONS: [string, string, string[]][] = [
    ['leaderboard', 'Leaderboard', ['table', 'standings', 'per game', 'nukes', 'nuke', '1000 points', '1k games', 'mvp', 'win rate', 'goals', 'assists', 'saves', 'shots', 'shooting %', 'demos', 'passes', 'touches', '5050', 'score']],
    ['ranking', 'Player ranking', ['ratings', 'out of 10', 'who is best', 'power ranking', 'power', 'overall', 'ovr', 'best player', '1-99', 'plus minus']],
    ['leaders', 'Career leaders', ['leaders', 'top players']],
    ['leaders-overall', 'Overall leaders', ['best game', 'worst game']],
    ['leaders-scoring', 'Scoring & finishing leaders', ['scoring', 'finishing', 'xg']],
    ['leaders-clutch', 'Clutch leaders', ['clutch', 'game winners', 'overtime']],
    ['leaders-playmaking', 'Playmaking & duels leaders', ['playmaking', 'duels', 'centers', 'possession']],
    ['leaders-defense', 'Defense & blame leaders', ['defense', 'blame', 'last back', 'whiffs']],
    ['leaders-kickoffs', 'Kickoffs & ball control leaders', ['kickoffs', 'dribbling', 'ball control']],
    ['leaders-boost', 'Boost & movement leaders', ['boost', 'speed', 'movement']],
    ['leaders-mechanics', 'Mechanics leaders', ['mechanics', 'flip resets', 'air dribbles', 'freestyle']],
    ['playstyle', 'Playstyle', ['rotation', 'positioning', 'field thirds', 'air time']],
    ['teams', 'Best and worst duo', ['teams', 'chemistry', 'best duo', 'worst duo']],
    ['goal-styles', 'Goal styles', ['goal types', 'how they score']],
    ['rivalries', 'Rivalries', ['head to head', 'h2h', 'vs', 'demo rivalries']],
    ['weekdays', 'Days of the week', ['weekday', 'days', 'monday', 'friday']],
    ['game-records', 'Game records', ['records', 'biggest win', 'comeback']],
    ['single-game-records', 'Single-game records', ['records', 'most in a game', 'personal best']],
    ['goal-records', 'Goal records', ['fastest goal', 'slowest goal', 'records']],
    ['streaks-achievements', 'Streaks', ['win streak', 'loss streak', 'hot', 'cold']],
    ['recent-games', 'Recent games', ['latest', 'last games']]
];

/** Sections of the Teams page. */
const TEAM_SECTIONS: [string, string, string[]][] = [
    ['lineups', 'Best and worst lineups', ['best team', 'worst team', 'lineups', '2s team', '3s team']],
    ['duos', 'Duo chemistry', ['duos', 'chemistry', 'partners', 'same ball', 'double commit', 'spacing', 'passing chains', 'pinch']],
    ['trios', 'Trio chemistry', ['trios', '3v3', 'third man', 'lineups']],
    ['analysis', 'Team analysis', ['teamwork', 'write-up', 'strengths', 'frictions']]
];

/** Individual record cards, so "highest rating" or "biggest win" lands on the right card. */
const RECORDS: [string, string, string, string[]][] = [
    ['leaders-overall', 'Best game rating (each player)', 'Everyone\'s highest single-game rating', ['best game', 'highest rating', 'best rating', 'career high', 'peak rating', 'top rating']],
    ['leaders-overall', 'Worst game rating (each player)', 'Everyone\'s lowest single-game rating', ['worst game', 'lowest rating', 'worst rating', 'career low', 'low rating']],
    ['single-game-records', 'Highest rating in a game', 'The best single-game rating anyone has had', ['highest rating', 'best rating', 'best game', 'top rating', 'record rating', 'rating record']],
    ['single-game-records', 'Lowest rating in a game', 'The roughest single-game rating anyone has had', ['lowest rating', 'worst rating', 'worst game', 'low rating', 'rating record']],
    ['game-records', 'Highest-rated game', 'Highest average rating of everyone in a game', ['best played game', 'highest rated game', 'best game', 'highest rating']],
    ['game-records', 'Lowest-rated game', 'Lowest average rating of everyone in a game', ['worst played game', 'lowest rated game', 'worst game', 'lowest rating']],
    ['game-records', 'Biggest win', 'Largest goal difference in a game', ['blowout', 'biggest margin', 'record win']],
    ['game-records', 'Biggest comeback', 'Largest deficit a team came back from', ['comeback', 'came back']],
    ['game-records', 'Most back-and-forth game', 'Most equalizers in one game', ['equalizers', 'back and forth', 'tied up']],
    ['game-records', 'Longest game', 'The longest match, overtime included', ['longest', 'long game', 'overtime']],
    ['game-records', 'Highest-scoring game', 'Most goals in one game', ['most goals', 'highest scoring', 'shootout']],
    ['single-game-records', 'Most points in a game', 'Highest in-game score', ['highest score', 'most points', 'top score']],
    ['single-game-records', 'Fewest points in a game', 'Lowest in-game score', ['lowest score', 'fewest points']],
    ['single-game-records', 'Most goals in a game', 'Most goals by one player in a match', ['hat trick', 'most goals']],
    ['single-game-records', 'Most saves in a game', 'Most saves by one player in a match', ['most saves']],
    ['single-game-records', 'Hardest hit', 'Fastest the ball has been hit', ['hardest shot', 'hardest hit', 'fastest hit']],
    ['goal-records', 'Fastest goal', 'Hardest-hit goal by ball speed', ['fastest goal', 'hardest goal']],
    ['goal-records', 'Quickest goal off a kickoff', 'Shortest time from kickoff to goal', ['quickest goal', 'kickoff goal']]
];

const GAME_SELECT = {
    id: true,
    playedAt: true,
    teamSize: true,
    mapName: true,
    blueScore: true,
    orangeScore: true,
    overtime: true,
    comeback: true,
    maxDeficit: true,
    players: { select: { name: true, team: true, mvp: true }, orderBy: [{ team: 'asc' }, { score: 'desc' }] }
} satisfies Prisma.GameSelect;

/** Every game, newest first, fetched in pages so a big history doesn't become one huge query. */
async function allGames() {
    const PAGE = 500;
    const out: Prisma.GameGetPayload<{ select: typeof GAME_SELECT }>[] = [];
    for (let cursor: string | undefined; ; ) {
        const page = await prisma.game.findMany({
            orderBy: [{ playedAt: 'desc' }, { id: 'desc' }],
            take: PAGE,
            ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
            select: GAME_SELECT
        });
        out.push(...page);
        if (page.length < PAGE) return out;
        cursor = page.at(-1)!.id;
    }
}

export async function buildSearchIndex(): Promise<SearchDoc[]> {
    const [players, names, games, sessions] = await Promise.all([
        prisma.player.findMany({
            select: { id: true, name: true, imageUrl: true, platform: true, _count: { select: { games: true } } }
        }),
        prisma.gamePlayer.findMany({ distinct: ['playerId', 'name'], select: { playerId: true, name: true } }),
        allGames(),
        getSessions()
    ]);

    const maxGames = Math.max(1, ...players.map((p) => p._count.games));
    const aliases = new Map<string, string[]>();
    for (const n of names) aliases.set(n.playerId, [...(aliases.get(n.playerId) ?? []), n.name]);

    const docs: SearchDoc[] = [...PAGES];

    for (const [id, title, keywords] of TEAM_SECTIONS)
        docs.push({ id: `teams:${id}`, kind: 'section', title, subtitle: 'Teams', href: `/teams#${id}`, keywords });
    for (const [id, title, keywords] of SECTIONS)
        docs.push({ id: `section:${id}`, kind: 'section', title, subtitle: 'Overview section', href: `/#${id}`, keywords });

    docs.push({
        id: 'section:power',
        kind: 'section',
        title: 'Power (1–99 overall)',
        subtitle: 'Who’s the best player in the group right now · Player ranking',
        href: '/#ranking',
        keywords: ['power', 'overall', 'ovr', 'best player', 'fifa', 'rank', 'adjusted plus minus', 'apm', 'plus minus']
    });
    for (const [id, title, subtitle, keywords] of RECORDS)
        docs.push({ id: `record:${title}`, kind: 'section', title, subtitle, href: `/#${id}`, keywords: [...keywords, 'record'] });

    for (const p of players)
        docs.push({
            id: `player:${p.id}`,
            kind: 'player',
            ref: p.id,
            title: p.name,
            subtitle: `${p._count.games} game${p._count.games === 1 ? '' : 's'}`,
            keywords: [...(aliases.get(p.id) ?? []).filter((n) => n !== p.name), p.platform],
            href: `/players/${p.id}`,
            img: p.imageUrl,
            boost: p._count.games / maxGames
        });

    for (const s of STATS)
        docs.push({ id: `stat:${s.slug}`, kind: 'stat', ref: s.slug, title: s.label, subtitle: s.info, keywords: s.keywords, href: `/stats/${s.slug}` });

    for (const [key, s] of Object.entries(GOAL_STYLES))
        docs.push({
            id: `style:${key}`,
            kind: 'style',
            title: `${s.label} goals`,
            subtitle: s.info,
            keywords: [s.label, key.replace(/_/g, ' '), 'goal type', ...(STYLE_ALIASES[key as GoalStyle] ?? [])],
            href: '/#goal-styles'
        });

    for (const g of games) {
        const blue = g.players.filter((p) => p.team === 0).map((p) => p.name);
        const orange = g.players.filter((p) => p.team === 1).map((p) => p.name);
        const mvp = g.players.find((p) => p.mvp)?.name;
        docs.push({
            id: `game:${g.id}`,
            kind: 'game',
            title: `${blue.join(' & ')} ${g.blueScore}–${g.orangeScore} ${orange.join(' & ')}`,
            subtitle: [`${g.teamSize}v${g.teamSize}`, g.mapName, g.overtime ? 'Overtime' : null, g.comeback ? `Comeback from ${g.maxDeficit} down` : null, mvp ? `MVP ${mvp}` : null]
                .filter(Boolean)
                .join(' · '),
            keywords: [
                `${g.blueScore}-${g.orangeScore}`,
                `${g.orangeScore}-${g.blueScore}`,
                `${g.teamSize}v${g.teamSize}`,
                ...(g.overtime ? ['overtime', 'ot'] : []),
                ...(g.comeback ? ['comeback'] : []),
                ...(g.mapName ? [g.mapName] : []),
                'game',
                'match'
            ],
            href: `/games/${g.id}`,
            at: g.playedAt.toISOString()
        });
    }

    for (const s of sessions) {
        const who = s.players.map((p) => p.name);
        docs.push({
            id: `night:${s.id}`,
            kind: 'night',
            title: 'Night',
            subtitle: `${s.games.length} games · ${s.series.length} series · ${who.join(', ')}`,
            keywords: [...who, 'session', 'night', 'recap', 'series'],
            href: `/sessions/${s.id}`,
            at: s.start.toISOString()
        });
    }

    return docs;
}
