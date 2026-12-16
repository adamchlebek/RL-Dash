/**
 * Everything the site search can find, built on the server from the DB.
 * Dates are sent as ISO strings; the browser turns them into local date words.
 */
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
    { id: 'page:/stats', kind: 'page', title: 'All stats', href: '/stats', keywords: ['stats', 'statistics', 'numbers'] },
    { id: 'page:/analysis', kind: 'page', title: 'Analysis', href: '/analysis', keywords: ['ai', 'claude', 'chat', 'insights', 'report', 'what wins'] },
    { id: 'page:/upload', kind: 'page', title: 'Upload replays', href: '/upload', keywords: ['upload', 'add games', 'import'] },
    { id: 'page:/settings', kind: 'page', title: 'Settings', href: '/settings', keywords: ['admin', 'reanalyze', 'avatars'] }
];

const SECTIONS: [string, string, string[]][] = [
    ['leaderboard', 'Leaderboard', ['table', 'standings', 'per game']],
    ['ranking', 'Player ranking', ['ratings', 'out of 10', 'who is best', 'power ranking']],
    ['leaders', 'Career leaders', ['leaders', 'top players']],
    ['leaders-overall', 'Overall leaders', ['mvp', 'win rate']],
    ['leaders-scoring', 'Scoring & finishing leaders', ['scoring', 'finishing', 'shooting']],
    ['leaders-clutch', 'Clutch leaders', ['clutch', 'game winners', 'overtime']],
    ['leaders-playmaking', 'Playmaking & duels leaders', ['playmaking', 'duels', 'assists', '5050']],
    ['leaders-defense', 'Defense & blame leaders', ['defense', 'blame', 'last back', 'saves']],
    ['leaders-kickoffs', 'Kickoffs & ball control leaders', ['kickoffs', 'dribbling', 'ball control']],
    ['leaders-boost', 'Boost & movement leaders', ['boost', 'speed', 'movement']],
    ['leaders-mechanics', 'Mechanics leaders', ['mechanics', 'flip resets', 'air dribbles', 'freestyle']],
    ['playstyle', 'Playstyle', ['rotation', 'positioning', 'field thirds', 'air time']],
    ['teams', 'Teams & chemistry', ['teams', 'duos', 'chemistry', 'partners']],
    ['goal-styles', 'Goal styles', ['goal types', 'how they score']],
    ['rivalries', 'Rivalries', ['head to head', 'h2h', 'vs', 'demo rivalries']],
    ['weekdays', 'Days of the week', ['weekday', 'days', 'monday', 'friday']],
    ['series', 'Series', ['series', 'sweeps', 'nights']],
    ['game-records', 'Game records', ['records', 'biggest win', 'comeback']],
    ['single-game-records', 'Single-game records', ['records', 'most in a game', 'personal best']],
    ['goal-records', 'Goal records', ['fastest goal', 'slowest goal', 'records']],
    ['streaks-achievements', 'Streaks', ['win streak', 'loss streak', 'hot', 'cold']],
    ['recent-games', 'Recent games', ['latest', 'last games']]
];

export async function buildSearchIndex(): Promise<SearchDoc[]> {
    const [players, names, games, sessions] = await Promise.all([
        prisma.player.findMany({
            select: { id: true, name: true, imageUrl: true, platform: true, _count: { select: { games: true } } }
        }),
        prisma.gamePlayer.findMany({ distinct: ['playerId', 'name'], select: { playerId: true, name: true } }),
        prisma.game.findMany({
            orderBy: { playedAt: 'desc' },
            take: 1000,
            select: {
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
            }
        }),
        getSessions()
    ]);

    const maxGames = Math.max(1, ...players.map((p) => p._count.games));
    const aliases = new Map<string, string[]>();
    for (const n of names) aliases.set(n.playerId, [...(aliases.get(n.playerId) ?? []), n.name]);

    const docs: SearchDoc[] = [...PAGES];

    for (const [id, title, keywords] of SECTIONS)
        docs.push({ id: `section:${id}`, kind: 'section', title, subtitle: 'Overview section', href: `/#${id}`, keywords });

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
