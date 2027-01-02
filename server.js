import { createResponseReader } from './lib/form-responses.js';
import { addDemoRecords } from './lib/demo.js';
import { openStore, separateLiveState } from './lib/storage.js';
import { createBackup } from './lib/backups.js';
import { addSeasonSchedule } from './lib/season-schedule.js';
import { validateResultImages, aggregateResultImages } from './lib/result-images.js';
import { createCodexResultReader } from './lib/codex-result-reader.js';
import { createResultWorker } from './lib/result-worker.js';
import http from 'node:http';
import { isIP } from 'node:net';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { createState, applyAction, publicState, tick, ensure } from './lib/tournament.js';

const root = path.resolve(fileURLToPath(new URL('.', import.meta.url)));
const hashPin = pin => {
  const salt = randomBytes(16).toString('hex');
  return { salt, hash: scryptSync(pin, salt, 32).toString('hex') };
};
const validPin = (pin, record) => typeof pin === 'string' && pin.length <= 100 && !!record && timingSafeEqual(scryptSync(pin, record.salt, 32), Buffer.from(record.hash, 'hex'));
export function createApp({ dataDir = path.join(root, '.data'), demo = false, adminPin, initialState, responseReader, resultImageReader, resultWorkerToken, secureCookies = false, trustFlyProxy = false, clock = Date.now } = {}) {
  const resultWorker = resultWorkerToken ? createResultWorker(resultWorkerToken, { clock }) : null;
  resultImageReader ||= resultWorker?.reader;
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const store = openStore(dataDir, demo);
  const saved = store.load('tournament');
  const legacy = saved || initialState || demo ? null : store.legacyJson('tournament');
  let state = saved || initialState || (legacy && separateLiveState(legacy)) || createState({ demo });
  if (addDemoRecords(state)) state.version++;
  addSeasonSchedule(state);
  if (state.auction.status === 'setup' && process.env.AUCTION_PAIR) {
    state.auction.pair = process.env.AUCTION_PAIR.split(',');
    state.auction.preview = process.env.AUCTION_ORDER?.split(',');
  }
  store.save('tournament', state);
  let auth = store.load('auth') || (!demo && store.legacyJson('auth')) || { admin: null, captains: {} };
  auth.captains = Object.fromEntries(Object.entries(auth.captains).filter(([id]) => state.teams.some(team => team.id === id)));
  auth.players = Object.fromEntries(Object.entries(auth.players || {}).filter(([id]) => state.players.some(player => player.id === id)));
  auth.players ??= {};
  if (adminPin) {
    ensure(/^\d{6,12}$/.test(adminPin), '운영자 PIN은 숫자 6~12자리여야 합니다.');
    if (!validPin(adminPin, auth.admin)) {
      auth.admin = hashPin(adminPin);
      store.sessions.clear();
    }
  }
  if (!auth.admin) {
    const generated = String(100000 + Number.parseInt(randomBytes(4).toString('hex'), 16) % 900000);
    auth.admin = hashPin(generated);
    const pinFile = path.join(dataDir, demo ? 'demo-operator-pin.txt' : 'operator-pin.txt');
    writeFileSync(pinFile, generated + '\n', { mode: 0o600 });
    console.log('운영자 PIN 파일이 생성되었습니다: ' + pinFile);
  }
  store.save('auth', auth);
  createBackup(store, dataDir, demo);
  const sessions = store.sessions, attempts = new Map();
  let imageAnalysisBusy = false;
  const save = next => { store.save('tournament', next); state = next; };
  const advanceClock = () => {
    const next = structuredClone(state);
    if (tick(next, clock())) save(next);
  };
  let activeSync;
  function syncResponses() {
    activeSync ??= responseReader().then(records => {
      const seen = new Set((state.applications || []).map(record => record.id));
      const added = records.filter(record => {
        if (seen.has(record.id)) return false;
        seen.add(record.id);
        return true;
      });
      if (added.length) {
        const next = structuredClone(state);
        next.applications = [...(next.applications || []), ...added];
        next.version++;
        save(next);
      }
      return added.length;
    }).finally(() => { activeSync = undefined; });
    return activeSync;
  }
  const session = req => {
    const token = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('jeons_session='))?.slice(14);
    return token ? sessions.get(token, clock()) || { role: 'viewer' } : { role: 'viewer' };
  };
  const json = (res, code, body, headers = {}) => {
    if (!res.headersSent) res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
    res.end(JSON.stringify(body));
  };
  const body = async (req, limit = 65536) => {
    ensure((req.headers['content-type'] || '').startsWith('application/json'), 'JSON 요청만 허용합니다.', 415);
    const chunks = []; let bytes = 0;
    for await (const chunk of req) { bytes += chunk.length; ensure(bytes <= limit, '요청 내용이 너무 큽니다.', 413); chunks.push(chunk); }
    try { return JSON.parse(Buffer.concat(chunks).toString()); } catch { throw Object.assign(new Error('JSON 형식을 확인하세요.'), { status: 400 }); }
  };
  const handler = async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      advanceClock();
      const actor = session(req);
      if (req.method === 'GET' && url.pathname === '/healthz') return json(res, 200, { ok: true });
      if (url.pathname.startsWith('/api/')) {
        if (req.method === 'GET' && url.pathname === '/api/state') {
          const view = publicState(state, actor, clock());
          view.organizer = { instagram: process.env.ORGANIZER_INSTAGRAM || 'https://www.instagram.com/im_jjun_0/', phone: process.env.ORGANIZER_PHONE || '010-2293-7022' };
          if (actor.role === 'viewer') {
            view.auction = { status: view.auction.status, swapDeadline: view.auction.swapDeadline };
            view.teams.forEach(team => { delete team.points; delete team.initialPoints; delete team.reservedPoints; delete team.availablePoints; });
            view.players.forEach(player => { delete player.price; });
          }
          if (actor.role === 'admin') {
            view.formSyncReady = Boolean(responseReader);
            view.resultImageReady = Boolean(resultImageReader) && (resultImageReader.ready?.() ?? true);
            view.resultImageStatus = resultWorker ? (view.resultImageReady ? '맥북 분석기 연결됨' : '맥북 분석기 연결 대기 중') : '';
          }
          return json(res, 200, view);
        }
        ensure(req.method === 'POST', '지원하지 않는 요청입니다.', 405);
        if (req.headers.origin) {
          const origin = new URL(req.headers.origin);
          ensure(origin.host === req.headers.host && ['http:', 'https:'].includes(origin.protocol), '다른 사이트에서 보낸 요청입니다.', 403);
        }
        const imageRequest = url.pathname === '/api/analyze-result-images';
        if (url.pathname.startsWith('/api/result-worker/')) {
          ensure(resultWorker, '이미지 분석 연결이 설정되지 않았습니다.', 503);
          resultWorker.authorize(req.headers.authorization);
          const payload = await body(req, 2 * 1024 * 1024);
          if (url.pathname === '/api/result-worker/claim') return json(res, 200, resultWorker.claim());
          if (url.pathname === '/api/result-worker/complete') {
            resultWorker.complete(payload);
            return json(res, 200, { ok: true });
          }
          return json(res, 404, { error: 'API를 찾을 수 없습니다.' });
        }
        if (imageRequest) {
          ensure(actor.role === 'admin', '운영자만 경기 이미지를 분석할 수 있습니다.', 403);
          ensure(resultImageReader, '맥북의 이미지 분석 기능을 먼저 연결하세요.', 503);
          ensure(!imageAnalysisBusy, '다른 경기 이미지를 분석 중입니다. 완료 후 다시 시도하세요.', 429);
        }
        const p = await body(req, imageRequest ? 14 * 1024 * 1024 : 65536);
        if (imageRequest) {
          const event = state.events.find(event => event.id === p.eventId);
          ensure(event?.teamA && event.teamB && !state.results.some(result => result.eventId === event.id), '결과를 입력할 경기를 선택하세요.', 409);
          validateResultImages(p.images);
          ensure(p.sameGame === undefined || typeof p.sameGame === 'boolean', '이미지 구성을 확인하세요.');
          const gameCount = p.sameGame === true ? 1 : p.images.length;
          ensure(gameCount <= event.bestOf, '시리즈의 최대 세트 수를 초과했습니다.');
          const players = state.players.filter(player => [event.teamA, event.teamB].includes(player.teamId));
          ensure(players.length > 0, '경기 참가자 명단이 없습니다.');
          ensure(!imageAnalysisBusy, '다른 경기 이미지를 분석 중입니다. 완료 후 다시 시도하세요.', 429);
          imageAnalysisBusy = true;
          let keepAlive;
          try {
            const analysis = resultImageReader(p.images, players.map(({id, nickname}) => ({id, nickname})), { sameGame: p.sameGame === true });
            // JSON permits leading whitespace; keep the proxy connection active during analysis.
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
            res.flushHeaders();
            keepAlive = setInterval(() => { if (!res.destroyed) res.write('\n'); }, 10000);
            const games = await analysis;
            return json(res, 200, { eventId: event.id, ...aggregateResultImages(games, players, gameCount), imageCount: p.images.length, gameCount });
          } finally { clearInterval(keepAlive); imageAnalysisBusy = false; }
        }
        if (url.pathname === '/api/login') {
          ensure(['admin', 'captain', 'player'].includes(p.role), '로그인 구분을 선택하세요.');
          const accountId = p.role === 'admin' ? 'admin' : p.role === 'captain' ? p.teamId : p.playerId;
          ensure(typeof accountId === 'string' && accountId.length > 0 && accountId.length <= 128, '로그인할 팀이나 선수를 선택하세요.');
          const forwarded = req.headers['fly-client-ip'];
          // Only the Fly deployment trusts its ingress header; direct/local servers use the socket.
          const address = trustFlyProxy && typeof forwarded === 'string' && isIP(forwarded) ? forwarded : req.socket.remoteAddress;
          const key = JSON.stringify([address, p.role, accountId]), now = clock();
          for (const [id, bucket] of attempts) if (now - bucket.start >= 60000) attempts.delete(id);
          const bucket = attempts.get(key);
          ensure(!bucket || bucket.count < 10, '로그인 실패가 반복되었습니다. 1분 뒤 다시 시도하세요.', 429);
          const records = p.role === 'captain' ? auth.captains : auth.players;
          const record = p.role === 'admin' ? auth.admin : Object.hasOwn(records, accountId) ? records[accountId] : undefined;
          if (!validPin(p.pin, record)) {
            // Bound the short-lived cache without blocking valid logins or evicting active limits.
            ensure(bucket || attempts.size < 5000, '로그인 요청이 많습니다. 잠시 뒤 다시 시도하세요.', 429);
            attempts.set(key, { count: (bucket?.count || 0) + 1, start: bucket?.start ?? now });
            throw Object.assign(new Error('PIN이 올바르지 않거나 PIN이 아직 설정되지 않았습니다.'), { status: 401 });
          }
          attempts.delete(key);
          const viewer = p.role === 'admin' ? { role: 'admin' } : p.role === 'captain'
            ? { role: 'captain', teamId: p.teamId } : { role: 'player', playerId: p.playerId };
          const token = randomBytes(32).toString('hex');
          sessions.set(token, viewer, now + 12 * 60 * 60 * 1000);
          return json(res, 200, { ok: true }, { 'Set-Cookie': 'jeons_session=' + token + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200' + (secureCookies ? '; Secure' : '') });
        }
        if (url.pathname === '/api/logout') {
          const token = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('jeons_session='))?.slice(14);
          if (token) sessions.delete(token);
          return json(res, 200, { ok: true }, { 'Set-Cookie': 'jeons_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
        }
        if (url.pathname === '/api/captain-pin') {
          ensure(actor.role === 'admin', '운영자만 팀장 PIN을 설정할 수 있습니다.', 403);
          ensure(state.teams.some(t => t.id === p.teamId) && typeof p.pin === 'string' && /^\d{6,12}$/.test(p.pin), '팀과 숫자 6~12자리 PIN을 입력하세요.');
          const nextAuth = structuredClone(auth);
          nextAuth.captains[p.teamId] = hashPin(p.pin);
          store.save('auth', nextAuth); auth = nextAuth;
          sessions.revoke('teamId', p.teamId);
          return json(res, 200, { ok: true });
        }
        if (url.pathname === '/api/player-pin') {
          ensure(actor.role === 'admin', '운영자만 선수 PIN을 설정할 수 있습니다.', 403);
          ensure(state.players.some(player => player.id === p.playerId && player.kind === 'player' && player.approved)
            && typeof p.pin === 'string' && /^[0-9]{6,12}$/.test(p.pin), '승인된 선수와 숫자 6~12자리 PIN을 입력하세요.');
          const nextAuth = structuredClone(auth);
          nextAuth.players[p.playerId] = hashPin(p.pin);
          store.save('auth', nextAuth); auth = nextAuth;
          sessions.revoke('playerId', p.playerId);
          return json(res, 200, { ok: true });
        }
        if (url.pathname === '/api/sync-applications') {
          ensure(actor.role === 'admin', '운영자만 신청을 가져올 수 있습니다.', 403);
          ensure(responseReader, '구글폼 응답 시트를 먼저 연결하세요.', 503);
          try { return json(res, 200, { added: await syncResponses() }); }
          catch { return json(res, 502, { error: '응답 시트 연결에 실패했습니다. 서버의 시트 설정과 읽기 권한을 확인하세요.' }); }
        }
        if (url.pathname === '/api/action') {
          ensure(p.type !== 'register', '참가 신청은 구글폼에서 접수합니다.', 403);
          if (p.type === 'redraft') {
            ensure(actor.role === 'admin', '운영자만 리밴픽할 수 있습니다.', 403);
            ensure(validPin(p.payload?.pin, auth.admin), '운영자 PIN을 다시 확인하세요.', 403);
          }
          const next = structuredClone(state);
          applyAction(next, p.type, p.payload, actor, clock());
          store.save('tournament', next); state = next;
          if (p.type === 'promote-captain' || p.type === 'delete-participant') {
            const nextAuth = structuredClone(auth);
            delete nextAuth.players[p.payload.playerId];
            if (p.type === 'delete-participant' && p.payload.teamId) {
              delete nextAuth.captains[p.payload.teamId];
              sessions.revoke('teamId', p.payload.teamId);
            }
            store.save('auth', nextAuth); auth = nextAuth;
            sessions.revoke('playerId', p.payload.playerId);
          }
          return json(res, 200, publicState(state, actor, clock()));
        }
        return json(res, 404, { error: 'API를 찾을 수 없습니다.' });
      }
      ensure(req.method === 'GET' || req.method === 'HEAD', '지원하지 않는 요청입니다.', 405);
      if (url.pathname === '/auction/Auction.html' && actor.role === 'viewer') {
        res.writeHead(302, { Location: '/home/Home.html' });
        return res.end();
      }
      const pathname = url.pathname === '/' ? '/home/Home.html' : decodeURIComponent(url.pathname);
      ensure(!pathname.split('/').some(segment => segment.startsWith('.')), '페이지를 찾을 수 없습니다.', 404);
      const allowed = /^\/(home|participants|auction|draft|teams|schedule|results|scrim|assets|public\/images)\/[a-zA-Z0-9_.\/-]+$/.test(pathname) || pathname === '/docs/SPEC.md';
      ensure(allowed, '페이지를 찾을 수 없습니다.', 404);
      const file = path.resolve(root, '.' + pathname);
      ensure(file.startsWith(root + path.sep) && existsSync(file), '파일을 찾을 수 없습니다.', 404);
      const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.md': 'text/plain; charset=utf-8' };
      ensure(types[path.extname(file)], '지원하지 않는 파일입니다.', 404);
      res.writeHead(200, { 'Content-Type': types[path.extname(file)], 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Cache-Control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : readFileSync(file));
    } catch (error) {
      const status = error.status || 500;
      if (status === 500) console.error(error);
      json(res, status, { error: status === 500 ? '서버 처리에 실패했습니다.' : error.message });
    }
  };
  const timer = setInterval(() => {
    try { advanceClock(); } catch (error) { console.error('경매 상태 저장 실패:', error.message); }
  }, 250);
  timer.unref();
  const server = http.createServer(handler);
  const backupTimer = setInterval(() => {
    try { createBackup(store, dataDir, demo); } catch (error) { console.error('DB 백업 실패:', error.message); }
  }, 6 * 60 * 60 * 1000);
  backupTimer.unref();
  const runSync = () => syncResponses().catch(() => console.warn('구글폼 응답 시트 동기화 실패'));
  const syncTimer = responseReader ? setInterval(runSync, 30000) : undefined;
  if (responseReader) server.once('listening', runSync);
  server.on('close', () => { clearInterval(timer); clearInterval(syncTimer); clearInterval(backupTimer); });
  server.on('close', () => resultWorker?.close());
  server.on('close', () => { Promise.resolve(activeSync).finally(() => store.close()).catch(() => {}); });
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000), host = process.env.HOST || '127.0.0.1';
  ensure(!process.env.DEMO_MODE || ['0', '1'].includes(process.env.DEMO_MODE), 'DEMO_MODE는 0 또는 1이어야 합니다.');
  const demo = process.env.DEMO_MODE === '1';
  const responseReader = demo ? null : createResponseReader({
    sheetId: process.env.FORM_RESPONSE_SHEET_ID,
    range: process.env.FORM_RESPONSE_RANGE,
    credentialsFile: process.env.FORM_GOOGLE_CREDENTIALS_FILE
  });
  const server = createApp({ dataDir: process.env.DATA_DIR || undefined, demo, adminPin: process.env.ADMIN_PIN, responseReader,
    resultImageReader: createCodexResultReader(process.env.RESULT_IMAGE_READER === 'codex'),
    resultWorkerToken: process.env.RESULT_WORKER_TOKEN,
    secureCookies: process.env.COOKIE_SECURE === '1', trustFlyProxy: Boolean(process.env.FLY_APP_NAME) });
  server.listen(port, host, () => console.log('전낳대: http://' + host + ':' + port));
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => server.close(() => process.exit(0)));
}
