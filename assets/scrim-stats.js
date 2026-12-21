const fields = ['kills', 'deaths', 'assists', 'damage', 'gold', 'cs'];
const known = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const total = values => values.reduce((sum, value) => sum + value, 0);
const ratio = (a, b) => b > 0 ? a / b : null;

function metrics(samples) {
  const perGame = field => {
    const valid = samples.filter(row => known(row[field]));
    return ratio(total(valid.map(row => row[field])), total(valid.map(row => row.games)));
  };
  const perMinute = field => {
    const valid = samples.filter(row => known(row[field]) && row.duration > 0);
    return ratio(total(valid.map(row => row[field])), total(valid.map(row => row.duration)) / 60);
  };
  const kda = samples.filter(row => ['kills','deaths','assists'].every(field => known(row[field])));
  const deaths = total(kda.map(row => row.deaths)), involvement = total(kda.map(row => row.kills + row.assists));
  const damageGold = samples.filter(row => known(row.damage) && known(row.gold));
  const kp = samples.filter(row => known(row.kills) && known(row.assists) && known(row.teamKills));
  const share = samples.filter(row => known(row.damage) && known(row.teamDamage));
  return {
    records: samples.length, games: total(samples.map(row => row.games)), wins: total(samples.map(row => row.wins)),
    winRate: ratio(100 * total(samples.map(row => row.wins)), total(samples.map(row => row.games))),
    kda: !kda.length ? null : deaths ? involvement / deaths : involvement ? Infinity : 0,
    avgKills: perGame('kills'), avgDeaths: perGame('deaths'), avgAssists: perGame('assists'),
    avgDamage: perGame('damage'), avgGold: perGame('gold'), avgCs: perGame('cs'),
    gpm: perMinute('gold'), dpm: perMinute('damage'), csm: perMinute('cs'),
    dpg: ratio(total(damageGold.map(row => row.damage)), total(damageGold.map(row => row.gold))),
    kp: kp.length ? ratio(total(kp.map(row => row.kills + row.assists)) * 100, total(kp.map(row => row.teamKills))) : null,
    damageShare: share.length ? ratio(total(share.map(row => row.damage)) * 100, total(share.map(row => row.teamDamage))) : null
  };
}

export function buildScrimStats(state, { from = '', to = '', limit = 0, position = '', teamId = '' } = {}) {
  const events = new Map(state.events.map(event => [event.id, event]));
  const people = new Map(state.players.map(player => [player.id, player]));
  let records = state.results.map(result => ({ result, event: events.get(result.eventId) }))
    .filter(({event}) => event?.kind === '스크림' && (!from || event.start.slice(0,10) >= from) && (!to || event.start.slice(0,10) <= to) && (!teamId || [event.teamA,event.teamB].includes(teamId)))
    .sort((a,b) => Date.parse(b.event.start) - Date.parse(a.event.start));
  if (limit > 0) records = records.slice(0, limit);
  const playerGroups = new Map(), teamGroups = new Map();
  for (const {result, event} of records) {
    for (const id of [event.teamA, event.teamB]) {
      const members = result.stats.filter(row => (row.snapshot || people.get(row.playerId))?.teamId === id);
      if (!members.length || (teamId && teamId !== id)) continue;
      const complete = members.length === 5;
      const sumField = field => complete && members.every(row => known(row[field])) ? total(members.map(row => row[field])) : null;
      const teamName = state.teams.find(team => team.id === id)?.name || '미등록 팀';
      const games = result.scoreA + result.scoreB;
      const wins = id === event.teamA ? result.scoreA : result.scoreB;
      const duration = Number.isFinite(result.durationSeconds) && result.durationSeconds > 0 ? result.durationSeconds : null;
      const teamSample = { games, wins, duration, ...Object.fromEntries(fields.map(field => [field,sumField(field)])) };
      if (!teamGroups.has(id)) teamGroups.set(id, { id, name: teamName, samples: [] });
      teamGroups.get(id).samples.push(teamSample);
      for (const row of members) {
        const person = row.snapshot || people.get(row.playerId);
        const playedPosition = row.position === undefined ? person?.position : row.position;
        if (position && playedPosition !== position) continue;
        if (!playerGroups.has(row.playerId)) playerGroups.set(row.playerId, { id: row.playerId, person, teams: new Set(), positions: new Set(), samples: [] });
        const group = playerGroups.get(row.playerId);
        group.teams.add(teamName);
        if (playedPosition) group.positions.add(playedPosition);
        group.samples.push({ games, wins, duration, teamKills: sumField('kills'), teamDamage: sumField('damage'), ...Object.fromEntries(fields.map(field=>[field,row[field]])) });
      }
    }
  }
  return {
    records: records.length,
    sets: total(records.map(({result}) => result.scoreA + result.scoreB)),
    players: [...playerGroups.values()].map(group => ({ id: group.id, person: group.person, name: [group.person?.name,group.person?.nickname].filter(Boolean).join('/'), team: [...group.teams].join(' / '), position: [...group.positions].join(' / '), ...metrics(group.samples) })),
    teams: [...teamGroups.values()].map(group => ({ id: group.id, name: group.name, ...metrics(group.samples) })),
    from: records.at(-1)?.event.start.slice(0,10) || null, to: records[0]?.event.start.slice(0,10) || null
  };
}

export function sortScrimRows(rows, metric = 'games', direction = 'desc') {
  return [...rows].sort((a,b) => {
    const x=a[metric],y=b[metric];
    if (x == null && y == null) return a.name.localeCompare(b.name,'ko');
    if (x == null && y != null) return 1;
    if (y == null && x != null) return -1;
    const compared=typeof x === 'string' && typeof y === 'string' ? x.localeCompare(y,'ko') : x === y ? 0 : x > y ? 1 : -1;
    return (direction === 'asc' ? compared : -compared) || a.name.localeCompare(b.name,'ko');
  });
}
