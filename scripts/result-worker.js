import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createCodexResultReader } from '../lib/codex-result-reader.js';
import { validateResultImages, aggregateResultImages } from '../lib/result-images.js';

export async function runWorkerJob(base, token, reader, fetcher = fetch) {
  const post = async (route, payload) => {
    const response = await fetcher(base + '/api/result-worker/' + route, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error('분석 서버 응답: ' + response.status);
    return response.json();
  };
  const { job } = await post('claim', {});
  if (!job) return false;
  let games, failed = false;
  const heartbeat = setInterval(() => post('claim', {}).catch(() => {}), 5000);
  try {
    validateResultImages(job.images);
    if (!Array.isArray(job.players) || !job.players.length || job.players.length > 10 ||
      job.players.some(p => typeof p.id !== 'string' || typeof p.nickname !== 'string' || p.nickname.length > 100)) throw new Error('선수 명단 형식 오류');
    games = await reader(job.images, job.players, { sameGame: job.sameGame === true });
    aggregateResultImages(games, job.players, job.sameGame === true ? 1 : job.images.length);
  } catch { failed = true; }
  finally { clearInterval(heartbeat); }
  await post('complete', { id: job.id, ...(failed ? { error: true } : { games }) });
  console.log(new Date().toISOString() + (failed ? ' 이미지 분석 실패' : ' 이미지 분석 완료'));
  return true;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const config = JSON.parse(readFileSync(process.env.RESULT_WORKER_CONFIG || new URL('../.data/result-worker.json', import.meta.url), 'utf8'));
  const base = new URL(config.url);
  if (base.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(base.hostname)) throw new Error('HTTPS 서버 주소를 사용하세요.');
  const reader = createCodexResultReader(true);
  console.log('전낳대 이미지 분석 연결 시작: ' + base.origin);
  let stopping = false;
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => { stopping = true; });
  while (!stopping) {
    try { await runWorkerJob(base.origin, config.token, reader); }
    catch (error) { console.warn(new Date().toISOString() + ' ' + error.message); }
    if (!stopping) await new Promise(resolve => setTimeout(resolve, 5000));
  }
}
