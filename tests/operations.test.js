import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { createApp } from '../server.js';
import { DatabaseSync } from 'node:sqlite';

test('재시작 후 세션·명단을 복구하고 백업 복원 시에는 세션을 폐기한다', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'jeons-restart-'));
  let server;
  const start = async () => {
    server = createApp({dataDir:dir,adminPin:'123456',secureCookies:true});
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    return 'http://127.0.0.1:' + server.address().port;
  };
  try {
    let base=await start();
    const login=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({role:'admin',pin:'123456'})});
    const cookie=login.headers.get('set-cookie');
    assert(cookie.includes('; Secure'));
    const session=cookie.split(';')[0];
    await new Promise(resolve=>server.close(resolve));
    base=await start();
    const state=await (await fetch(base+'/api/state',{headers:{cookie:session}})).json();
    assert.equal(state.viewer.role,'admin');
    assert.equal((await fetch(base+'/healthz')).status,200);
    const files=readdirSync(path.join(dir,'backups')).sort();
    const restored=path.join(dir,'recovered','live.sqlite');
    await promisify(execFile)(process.execPath,['scripts/database.js','restore',path.join(dir,'backups',files.at(-1)),restored]);
    const db=new DatabaseSync(restored,{readOnly:true});
    assert.equal(db.prepare('SELECT count(*) AS count FROM sessions').get().count,0);
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
    db.close();
  } finally { if(server?.listening) await new Promise(resolve=>server.close(resolve)); rmSync(dir,{recursive:true}); }
});
