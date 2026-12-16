# VideosConf · API 및 실시간 통신 서버

[서비스 열기](https://videosconf-client.vercel.app) · [웹 클라이언트](https://github.com/seoksanghwan/videosConf-client/tree/restore/videosconf-2026) · [로컬 통화 테스트](https://github.com/seoksanghwan/videosConf-client/blob/restore/videosconf-2026/LOCAL.md)

2018년 화상 통화 포트폴리오를 2026년에 복구한 Node.js 서버입니다. Express 5와 Socket.IO 4로 로그인, 채널 관리, WebRTC 시그널링을 처리합니다. 채널은 Mongoose를 통해 MongoDB에 저장합니다.

## 요청 흐름

| 경로 또는 이벤트 | 역할 |
| --- | --- |
| `POST /api/auth/login` | Firebase ID 토큰의 서명, 프로젝트와 Google 로그인 정보를 검증하고 1시간 유효한 세션 발급 |
| `initialList`, `addItem`, `removeItem` | 인증된 사용자에게 채널 목록 전달, 새 채널 생성, 소유자 삭제 처리 |
| `POST /passcheck` | 비밀번호 검증 후 사용자와 채널에 연결된 입장권 및 ICE 서버 정보 반환 |
| `joinCall`, `signal` | 입장권 확인 후 같은 채널 참여자 간 WebRTC 연결 정보 전달 |
| `GET /healthz` | MongoDB 응답과 채널 컬렉션 읽기 권한 확인 |

새 채널 비밀번호는 개별 salt와 scrypt로 해시합니다. 기존 PBKDF2 채널도 검증할 수 있습니다.

## 로컬 실행

Node.js 24, npm과 로컬 MongoDB가 필요합니다. MongoDB가 없다면 Docker로 실행합니다.

```bash
docker run -d --name videos-mongo -p 127.0.0.1:27017:27017 mongo:7.0
npm ci
npm test
LOCAL_GUEST=true npm start
```

테스트는 임시 로컬 DB를 만들어 사용한 후 삭제합니다. 게스트 모드는 개발 환경에서만 허용하며 서버는 루프백 주소에 바인딩됩니다. 기본 포트는 3100입니다. 로컬 TURN까지 실행하려면 마지막 명령 대신 `LOCAL_GUEST=true bash local-call.sh`를 사용합니다.

## Railway 배포

[환경 변수 예시](./.env.example)를 참고해 Railway 서비스의 Variables에 설정합니다. 로컬에서 환경 파일을 사용하려면 `node --env-file=.env app.js`로 실행합니다.

| 변수 | 설정 |
| --- | --- |
| `NODE_ENV` | 운영에서는 `production` |
| `CLIENT_ORIGIN` | 끝 슬래시가 없는 Vercel HTTPS 출처 |
| `FIREBASE_PROJECT_ID` | 클라이언트와 동일한 Firebase 프로젝트 ID |
| `MONGODB_URI` | Atlas 연결 문자열. DB 이름 `videosconf`와 사용자 역할 `readWrite@videosconf`의 대소문자를 일치시킵니다. |
| `JWT_SECRET` | 무작위 32바이트 이상으로 생성한 서버 전용 비밀 값 |
| `TURN_URL`, `TURN_SECRET` | 선택 사항. coturn REST 인증에 사용하며 미설정 시 STUN만 사용합니다. |

- Dockerfile과 railway.json을 사용합니다. 참여자 상태와 입장권 서명 키가 메모리에 있어 한 인스턴스로 실행합니다.
- Atlas IP Access List에 서버 송신 IP를 허용합니다. 고정 IP가 없으면 재배포 후 주소가 바뀔 수 있습니다. 임시 허용 기간도 확인하세요.
- 배포 후 상태 확인, 채널 생성과 조회, 두 기기 통화를 검증합니다. 읽기 권한 검사만으로 쓰기 권한까지 확인할 수는 없습니다.
- 저장소 과거 기록에 포함된 인증 정보와 TLS 개인 키는 재사용하지 마세요.
