# 공개 서버 실행

## Fly.io 배포

앱 이름은 `jeonscontest`이며 공개 주소는 `https://jeonscontest.fly.dev`를 사용한다. `fly.toml`은 도쿄 지역의 공유 CPU 1개, 메모리 512MB, 서버 1대 상시 실행을 설정한다. `jeonscontest_data` 볼륨 1GB를 `/data`에 연결해 DB와 백업을 보존한다. 요금은 지역·실행 시간·트래픽에 따라 달라진다.

2026-12-19 첫 배포를 완료했다. 기존 운영자 PIN 로그인, HTTPS 보안 쿠키, Google 응답 시트 가져오기를 공개 서버에서 확인했다. 이전한 실제 명단은 선수 0명·팀 0개이며 대회 일정 23개를 보존했다. 앞으로 실제 대회 운영은 이 공개 주소에서 진행한다. 로컬 DB는 별도 사본이므로 로컬 변경이 공개 서버에 자동 반영되지 않는다.

`Dockerfile`은 실행에 필요한 파일만 복사한다. `.env`, 로컬 DB와 Google 계정 키는 이미지와 Git에 포함하지 않는다. 운영자 PIN, Google 응답 시트 설정, base64로 인코딩한 서비스 계정 키는 Fly의 비밀 설정으로 전달한다. `GOOGLE_CREDENTIALS_BASE64`는 `/run/google-credentials.json` 파일로 제공된다.

Fly에서는 런타임의 `FLY_APP_NAME` 설정이 있을 때만 Fly Proxy가 전달하는 유효한 `Fly-Client-IP`를 사용한다. 직접 실행하는 로컬 서버는 해당 헤더를 신뢰하지 않고 소켓 주소를 사용한다. 로그인 실패 횟수는 IP·역할·계정별로 집계하며, 정상 로그인은 집계하지 않는다. 1분 내 10회 실패하면 같은 조합을 제한하고 성공·기간 만료 시 초기화한다.

첫 이전 시 SQLite 백업을 만든 다음 배포한다.

```sh
node scripts/database.js backup .data/live.sqlite .data/fly-transfer.sqlite
fly deploy --remote-only --ha=false --file-local /run/live-transfer.sqlite=.data/fly-transfer.sqlite
```

시작 스크립트는 대상 DB가 없을 때에만 이전 파일을 복사한다. 이후 배포는 `fly deploy --remote-only --ha=false`로 실행한다. 기존 DB를 덮어쓰지 않으며 서버를 2대로 늘리지 않는다.

운영 종료 시 DB와 Google 설정을 별도 보관한 후 앱 및 볼륨을 삭제한다. 서버 정지만으로는 저장 공간 요금이 없어지지 않는다. 삭제는 복구가 어려우므로 백업을 먼저 확인한다.

## 맥북 이미지 분석 작업자

맥북의 `scripts/result-worker.js`가 5초마다 Fly의 분석 요청을 가져간다. 작업자는 로그인된 공식 Codex CLI로 이미지를 읽고 결과를 반환한다. 맥북에 외부 포트나 터널을 열지 않으며, ChatGPT 로그인 파일을 Fly에 전송하지 않는다.

- Fly 비밀 설정 `RESULT_WORKER_TOKEN`과 로컬 `.data/result-worker.json`의 `token`을 동일하게 설정한다. 로컬 파일에는 `url`도 `https://jeonscontest.fly.dev`로 설정한다. 파일 권한은 `600`으로 유지하며 Git에 올리지 않는다.
- macOS 로그인 시 LaunchAgent `kr.jeonscontest.result-worker`가 자동으로 시작한다. 실행 파일과 로그는 `~/.local/share/jeonscontest-result-worker/`에 둔다. 로그는 `worker.log`, `worker-error.log`에서 확인한다. 로컬 `.data/result-worker.json`은 설치 시 해당 실행 폴더에도 비공개로 복사한다. 작업자 코드나 인증키를 변경하면 실행 폴더의 사본도 갱신한 뒤 LaunchAgent를 재시작한다. 맥북 로그인과 인터넷 연결이 필요하며, 잠자기·종료 중에는 이미지 분석을 사용할 수 없다.
- 서버는 20초 동안 작업자 접속이 없으면 연결 대기로 표시한다. 연결이 끊긴 분석 요청은 최대 210초 후 종료된다. 분석 결과는 자동 저장하지 않으므로 실패·재배포 후 다시 요청할 수 있다.
- 이미지는 분석 요청 동안 서버 메모리와 맥북 임시 폴더에만 보관한다. 맥북 임시 파일은 처리가 끝나면 제거한다. Codex를 통해 계정의 이미지 분석 모델로 전송된다.

직접 실행하거나 상태를 확인할 때:

```sh
node scripts/result-worker.js
launchctl print gui/$(id -u)/kr.jeonscontest.result-worker
```

작업자를 중지하려면:

```sh
launchctl bootout gui/$(id -u)/kr.jeonscontest.result-worker
```

로컬 웹 서버에서 직접 분석하려면 기존 `RESULT_IMAGE_READER=codex` 설정도 사용할 수 있다.

## 맥북에서 실행

현재 맥북에는 `cloudflared`가 설치되어 있다. 별도 호스팅 서버 없이 터널을 통해 로컬 웹사이트를 외부 HTTPS 주소로 연결할 수 있다. 맥북의 전원과 인터넷 연결을 유지한다.

터미널 하나에서 서버를 실행한다.

```sh
PORT=3100 COOKIE_SECURE=1 caffeinate -i npm start
```

같은 포트의 서버가 이미 실행 중이라면 종료한 후 위 명령으로 다시 실행한다. 다른 터미널에서 터널을 실행한다.

```sh
cloudflared tunnel --url http://127.0.0.1:3100
```

출력되는 HTTPS `trycloudflare.com` 주소로 접속한다. HTTPS 주소에서 운영자 로그인을 확인하고 참가자에게 공유한다. 서버와 터널 중 하나가 종료되면 외부 접속도 종료된다. `caffeinate -i`는 유휴 잠자기를 막으며 덮개를 닫거나 맥북을 종료하는 경우에는 접속이 끊길 수 있다. DB와 백업은 맥북의 `.data` 폴더에 보관한다.

Quick Tunnel은 테스트용 임시 주소이며 재실행할 때 주소가 바뀐다. 고정 주소로 운영하려면 Cloudflare 계정과 관리 가능한 도메인을 사용하는 고정 Tunnel을 설정한다. [Cloudflare 안내](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)

## Render 가입과 배포

추후 상시 호스팅이 필요하면 Render에서 GitHub 계정으로 가입하고 New → Web Service에서 JeonsContest 저장소와 `codex/tournament-rules-and-features` 브랜치를 선택한다. Build Command는 `npm test`, Start Command는 `npm start`로 설정한다. 서버 1대와 `/var/data`에 연결되는 영구 디스크 1GB를 사용한다. 유료 리소스이므로 Render에 표시되는 요금을 확인한 뒤 생성한다.

- 서버는 Node.js 22.16.0, 시작 명령은 `npm start`, 상태 확인 경로는 `/healthz`이다.
- 생성할 때 `ADMIN_PIN`에 숫자 6~12자리 PIN을 설정한다.
- `HOST=0.0.0.0`, `DATA_DIR=/var/data`, `COOKIE_SECURE=1`, `DEMO_MODE=0`이 설정된다.
- 배포 완료 후 Render의 HTTPS 주소로 접속한다. 운영자 로그인, 참가자 명단, 경매 시작 전 상태를 확인한다.
- 서버는 한 대로 실행한다. 디스크를 사용하는 서버는 재배포 중 잠깐 연결이 끊길 수 있다.

참고 자료는 [Render Node 배포 안내](https://render.com/docs/deploy-node-express-app), [영구 디스크](https://render.com/docs/disks), [요금표](https://render.com/pricing)다.

## 실제 데이터 이전

로컬 데이터는 Git에 포함되지 않는다. 첫 공개 실행 전에 로컬 DB를 백업한 뒤 Render의 비공개 SSH/SCP 경로를 사용해 `/var/data/live.sqlite`로 전송한다. 서버가 종료된 상태에서 빈 대상 경로로 전송한다. 기존 대상 DB가 있다면 먼저 서버를 정지하고 그 DB도 백업한다. 덮어쓸 대상을 확인한다.

```sh
node scripts/database.js backup .data/live.sqlite .data/live-transfer.sqlite
```

세션과 인증 정보도 백업에 포함된다. Render에서 설정한 `ADMIN_PIN`은 가져온 DB의 운영자 PIN을 갱신할 수 있다. SQLite WAL 파일을 직접 복사하지 말고 백업 명령으로 생성한 단일 파일을 전송한다. 전송 후 참가자·신청·경매 상태를 운영자 화면에서 확인한다.

## 구글폼 설정

Render 서비스의 Secret Files에 Google 서비스 계정 JSON을 `google-credentials.json` 이름으로 등록한다. 환경변수를 설정한다.

```text
FORM_RESPONSE_SHEET_ID=응답_시트_ID
FORM_RESPONSE_RANGE='설문지 응답 시트1'!A:Z
FORM_GOOGLE_CREDENTIALS_FILE=/etc/secrets/google-credentials.json
```

Google 서비스 계정은 해당 시트의 뷰어여야 한다. 로컬 계정 키는 비공개 환경 설정으로 전달한다.

운영진이 직접 전적을 검색해 확인하고 참가자 행의 **수정**에서 티어·승패를 입력한다. 경매 기준 티어를 수정하려면 명단 준비 단계에서 운영자가 **수정 → 경매 기준 티어**를 변경한다.

## 백업과 복구

서버 시작 시와 이후 6시간마다 `DATA_DIR/backups`에 일관된 SQLite 백업을 만든다. 모드별 최신 28개를 보관한다. 같은 디스크의 백업이므로 디스크 손실에 대비하려면 주기적으로 별도 저장소에 내려받는다.

```sh
node scripts/database.js backup .data/live.sqlite .data/manual-backup.sqlite
node scripts/database.js restore .data/manual-backup.sqlite .data/recovered/live.sqlite
```

대상 파일은 새 경로여야 한다. 복구 명령은 DB 무결성을 검사하고 로그인 세션을 비운다. 서버를 종료한 다음 `DATA_DIR=.data/recovered npm start`로 복구된 DB를 실행한다. Google 환경 설정과 서비스 계정 키는 DB 백업에 포함되지 않으므로 별도로 보관한다.
