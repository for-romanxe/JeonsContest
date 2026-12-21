import { ensure, champions } from './tournament.js';

export function validateResultImages(images) {
  ensure(Array.isArray(images) && images.length >= 1 && images.length <= 5, '경기별 스크린샷을 1~5장 선택하세요.');
  ensure(new Set(images).size === images.length, '같은 이미지를 중복으로 올릴 수 없습니다.');
  let total = 0;
  for (const image of images) {
    ensure(typeof image === 'string', '올바른 이미지 파일을 선택하세요.');
    const match = image.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
    ensure(match, 'PNG, JPEG, WebP 이미지만 사용할 수 있습니다.');
    const bytes = Buffer.from(match[2], 'base64');
    total += bytes.length;
    ensure(bytes.length <= 4 * 1024 * 1024 && total <= 10 * 1024 * 1024, '이미지는 장당 4MB, 전체 10MB 이내로 올려주세요.');
    const valid = match[1] === 'png' ? bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
      : match[1] === 'jpeg' ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
      : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
    ensure(valid, '이미지 형식과 파일 내용이 일치하지 않습니다.');
  }
}

export function aggregateResultImages(games, players, imageCount) {
  ensure(Array.isArray(games) && games.length === imageCount, 'AI가 모든 경기 이미지를 읽지 못했습니다. 다시 확인하세요.', 502);
  const warnings = [];
  const fields = ['damage', 'gold', 'kills', 'deaths', 'assists', 'cs'];
  const stats = players.map(player => ({ playerId: player.id, championIds: [], ...Object.fromEntries(fields.map(field => [field, 0])) }));
  let durationSeconds = 0;
  for (const [index, game] of games.entries()) {
    ensure(Array.isArray(game.players), 'AI 분석 결과 형식을 확인하세요.', 502);
    const seen = new Set();
    for (const row of game.players) {
      if (!row.playerId || !players.some(player => player.id === row.playerId)) {
        warnings.push(`${index + 1}번째 이미지에 명단과 연결하지 못한 선수가 있습니다.`);
        continue;
      }
      ensure(!seen.has(row.playerId), 'AI가 같은 선수를 중복 인식했습니다. 다시 분석하세요.', 502);
      seen.add(row.playerId);
    }
    for (const stat of stats) {
      const row = game.players.find(row => row.playerId === stat.playerId);
      ensure(row?.championId == null || champions.some(champion => champion.id === row.championId), 'AI가 잘못된 챔피언을 반환했습니다.', 502);
      if (row?.championId && !stat.championIds.includes(row.championId)) stat.championIds.push(row.championId);
      for (const field of fields) {
        const value = row?.[field];
        ensure(value == null || (Number.isSafeInteger(value) && value >= 0 && value <= 10000000), 'AI가 잘못된 수치를 반환했습니다.', 502);
        stat[field] = stat[field] === null || value == null ? null : stat[field] + value;
      }
    }
    const duration = game.durationSeconds;
    ensure(duration == null || (Number.isSafeInteger(duration) && duration > 0 && duration <= 86400), 'AI 경기 시간을 확인하세요.', 502);
    durationSeconds = durationSeconds === null || duration == null ? null : durationSeconds + duration;
  }
  if (stats.some(row => row.damage === null || row.gold === null)) warnings.push('읽지 못한 딜량·골드는 빈칸으로 남겼습니다. 직접 확인해 입력하세요.');
  if (durationSeconds === null) warnings.push('경기 시간을 읽지 못했습니다. 직접 입력하세요.');
  return { stats, durationSeconds, imageCount, warnings: [...new Set(warnings)] };
}
