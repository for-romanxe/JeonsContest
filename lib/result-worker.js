import { randomUUID, timingSafeEqual } from 'node:crypto';
import { ensure } from './tournament.js';

// Images stay in memory only until the single active request finishes or expires.
export function createResultWorker(token, { clock = Date.now, timeout = 210000 } = {}) {
  let lastSeen = null, pending = null;
  const online = () => lastSeen !== null && clock() - lastSeen < 20000;
  const authorize = header => {
    const supplied = Buffer.from(header || ''), expected = Buffer.from('Bearer ' + token);
    ensure(token && supplied.length === expected.length && timingSafeEqual(supplied, expected), '분석 연결 인증이 필요합니다.', 403);
  };
  const reader = (images, players, { sameGame = false } = {}) => {
    ensure(online(), '맥북의 이미지 분석기가 오프라인입니다. 맥북 전원과 인터넷 연결을 확인하세요.', 503);
    ensure(!pending, '다른 경기 이미지를 분석 중입니다.', 429);
    return new Promise((resolve, reject) => {
      const finish = (error, games) => {
        clearTimeout(pending.timer);
        pending = null;
        if (error) reject(Object.assign(new Error(error), { status: 502 }));
        else resolve(games);
      };
      pending = { id: randomUUID(), images, players, sameGame, claimed: false, finish };
      pending.timer = setTimeout(() => finish('분석 시간이 초과되었습니다. 맥북의 연결 상태를 확인하고 다시 시도하세요.'), timeout);
    });
  };
  reader.ready = online;
  return {
    reader, authorize,
    claim() {
      lastSeen = clock();
      if (!pending || pending.claimed) return { job: null };
      pending.claimed = true;
      return { job: { id: pending.id, images: pending.images, players: pending.players, sameGame: pending.sameGame } };
    },
    complete({ id, games, error }) {
      ensure(pending?.id === id && pending.claimed, '만료되었거나 처리 중이 아닌 분석 요청입니다.', 409);
      lastSeen = clock();
      pending.finish(error ? '이미지 분석에 실패했습니다. 맥북의 Codex 로그인·사용 한도와 이미지를 확인하세요.' : null, games);
    },
    close() { pending?.finish('서버가 재시작되었습니다. 이미지 분석을 다시 요청하세요.'); }
  };
}
