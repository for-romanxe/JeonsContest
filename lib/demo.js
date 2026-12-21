// Example records are added only to the bundled demo tournament.
export function addDemoRecords(state) {
  state.season ??= 1;
  if (!state.demo) return false;
  let changed = false;
  for (const [id, placement] of [['captain-0', 'winner'], ['captain-1', 'runner-up']]) {
    const player = state.players.find(player => player.id === id);
    if (player && !player.honors) {
      player.honors = [{ season: 0, placement }];
      changed = true;
    }
  }
  if (state.results.some(result => result.id === 'demo-season1-final')) return changed;
  const teamA = state.teams[0], teamB = state.teams[1];
  if (!teamA || !teamB) return changed;
  const used = new Set();
  const positions = ['TOP', 'JGL', 'MID', 'ADC', 'SUP'];
  const stats = [teamA, teamB].flatMap((team, side) => positions.map((position, index) => {
    const player = state.players.find(player => player.position === position && player.id === team.captainId)
      || state.players.find(player => player.position === position && player.kind === 'player' && !used.has(player.id));
    used.add(player.id);
    return {
      playerId: player.id, damage: [68420, 42380, 79150, 86600, 21340][index] - side * 2300,
      gold: [45200, 41700, 49300, 52800, 30100][index] - side * 1200,
      snapshot: { nickname: player.nickname, position, teamId: team.id, honors: structuredClone(player.honors || []) }
    };
  }));
  const eventId = 'demo-season1-final';
  state.events.push({ id: eventId, title: '모의 결승전', kind: '대회', start: '2026-12-17T20:00:00+09:00', teamA: teamA.id, teamB: teamB.id, bestOf: 5, demo: true });
  state.results.unshift({ id: eventId, eventId, scoreA: 3, scoreB: 1, stats, at: Date.parse('2026-12-17T23:00:00+09:00'), demo: true });
  return true;
}
