const tiers = { IRON: '아이언', BRONZE: '브론즈', SILVER: '실버', GOLD: '골드', PLATINUM: '플래티넘', EMERALD: '에메랄드', DIAMOND: '다이아몬드', MASTER: '마스터', GRANDMASTER: '그랜드마스터', CHALLENGER: '챌린저' };

export function createRankedReader(apiKey, fetcher = fetch) {
  if (!apiKey) return null;
  let blockedUntil = 0;
  const cache = new Map();
  const get = async url => {
    if (Date.now() < blockedUntil) throw Object.assign(new Error('Riot 조회 제한 중입니다. 잠시 뒤 다시 시도하세요.'), { status: 429 });
    const response = await fetcher(url, { headers: { 'X-Riot-Token': apiKey }, signal: AbortSignal.timeout(10000) });
    if (response.status === 429) {
      blockedUntil = Date.now() + Math.max(1, Number(response.headers.get('retry-after')) || 60) * 1000;
      throw Object.assign(new Error('Riot 조회 제한 중입니다. 잠시 뒤 다시 시도하세요.'), { status: 429 });
    }
    if (!response.ok) {
      const message = response.status === 404 ? 'Riot ID와 태그를 확인하세요.' : [401, 403].includes(response.status) ? 'Riot API 키를 확인하거나 갱신하세요.' : 'Riot 전적을 가져오지 못했습니다.';
      throw Object.assign(new Error(message), { status: 502 });
    }
    return response.json();
  };
  return async nickname => {
    const parts = nickname.trim().split('#');
    if (parts.length !== 2 || parts.some(part => !part.trim())) throw Object.assign(new Error('닉네임#태그를 확인하세요.'), { status: 400 });
    const key = nickname.trim().toLowerCase();
    if (cache.get(key)?.expires > Date.now()) return cache.get(key).value;
    const account = await get('https://asia.api.riotgames.com/riot/account/v1/accounts/by-riot-id/' + parts.map(encodeURIComponent).join('/'));
    if (typeof account.puuid !== 'string') throw new Error('Riot 계정 응답을 확인하세요.');
    const entries = await get('https://kr.api.riotgames.com/lol/league/v4/entries/by-puuid/' + encodeURIComponent(account.puuid));
    if (!Array.isArray(entries)) throw new Error('Riot 랭크 응답을 확인하세요.');
    const entry = entries.find(item => item.queueType === 'RANKED_SOLO_5x5');
    if (!entry) throw Object.assign(new Error('이번 시즌 솔로 랭크 전적이 없습니다.'), { status: 409 });
    if (!tiers[entry.tier] || ![entry.wins, entry.losses].every(value => Number.isInteger(value) && value >= 0 && value <= 9999)) throw new Error('Riot 전적 응답을 확인하세요.');
    const division = ['MASTER', 'GRANDMASTER', 'CHALLENGER'].includes(entry.tier) ? '' : ' ' + entry.rank;
    const value = { tier: tiers[entry.tier] + division, wins: entry.wins, losses: entry.losses, updatedAt: new Date().toISOString() };
    cache.set(key, { value, expires: Date.now() + 5 * 60000 });
    return value;
  };
}
