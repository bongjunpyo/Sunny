# jun 운영 인증 준비 — #109

main 이미지 빌드·검증·배포·롤백은 [기존 jun 파이프라인](../../deploy/jun/README.md)을 따른다.
서버 compose 정본은 [compose.yml](compose.yml)이다. 서버 `/home/jp/stdrd-infra/sunny`에 복사하고,
`web.image`는 현재 사용 중인 main 릴리스 태그로 지정한다. Actions `deploy-jun` 실행 중에는 파일을 교체하지 않는다.

## 준비 파일

서버 디렉터리에 compose.yml, web.env, db.env, manage.env, certs/, pg_hba.conf,
저장소 `backend/postgres/init/001-roles.sh` 사본을 둔다. 환경 파일은 0600, 디렉터리는 0700으로 관리한다.
`web.env`는 컨테이너 사용자도 Docker가 주입하므로 파일 자체를 읽을 권한은 필요 없다.
전체 `docker compose config`는 비밀값을 펼치므로 `config -q`만 사용한다.

- `db.env`에는 `POSTGRES_DB=sunny`, `POSTGRES_USER=sunny_admin`, `POSTGRES_PASSWORD`,
  `SUNNY_PG_ADMIN_PASSWORD`(같은 관리 비밀번호), `SUNNY_PG_APP_PASSWORD`, `SUNNY_PG_AUTH_PASSWORD`,
  `POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256 --auth-local=scram-sha-256`를 둔다.
- `manage.env`에는 위 세 `SUNNY_PG_*_PASSWORD`만 둔다. 기존 DB 비밀번호를 자동 생성하거나 변경하지 않는다.
- `web.env`에는 `BETTER_AUTH_URL=https://sunny.stdrd.store`, 32자 이상의 `BETTER_AUTH_SECRET`,
  `AUTH_DATABASE_URL`, `RESEND_API_KEY`, `AUTH_EMAIL_FROM`을 둔다.
  `AUTH_DATABASE_URL`은 `sunny_auth` 역할과 `db:5432/sunny`를 사용하고,
  query는 `sslmode=verify-full&sslrootcert=/sunny-certs/ca.crt`다. 비밀번호는 URL 인코딩한다.
- #108 완료 후 준표가 신호할 때 `AUTH_ENABLED=true`를 설정한다. 준비 중에는 이 값을 생략한다.
- 개발 파일 메일·사진·주문 활성화 flag는 운영 설정에 넣지 않는다. 상품 mock 설정은 기존 이미지를 따른다.

## 인증서

CA 개인 키는 서버의 별도 비공개 디렉터리에서 보관한다. certs/에는 공개 CA와 서버 인증서·키만 둔다.
서버 인증서 SAN은 `DNS:db`, 용도는 `serverAuth`로 발급한다. 예를 들어 별도 CA 디렉터리에서 다음을 실행한다.

```sh
umask 077
openssl req -x509 -newkey rsa:3072 -nodes -days 3650 -subj /CN=Sunny-DB-CA -keyout ca.key -out ca.crt
openssl req -newkey rsa:3072 -nodes -subj /CN=db -keyout server.key -out server.csr
printf 'subjectAltName=DNS:db\nextendedKeyUsage=serverAuth\n' > server.ext
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 90 -extfile server.ext -out server.crt
```

서버 키는 postgres:17-bookworm의 postgres UID/GID를 확인해 소유자를 지정하고 0600으로 설정한다.
CA·서버 인증서는 0644, 컨테이너에서 읽는 certs 디렉터리는 0755로 한다.
CA 키를 certs/에 복사하지 않는다. 만료 30일 전 같은 CA로 서버 인증서를 재발급하고,
`docker compose exec -T db sh -c 'kill -HUP 1'`로 재로딩한다. 연결 검사를 다시 실행한다.
CA 교체 시 신·구 CA 신뢰 전환과 web 컨테이너 재생성을 함께 계획한다.

## DB 준비·검증

web에는 터널용 stdrd와 DB 내부 망을 함께 연결하고 db에는 내부 망만 연결한다.
DB는 외부 포트를 공개하지 않는다. web의 depends_on은 두지 않아 review 검증이 별도 DB를 시작하지 않게 한다.
production volume/network 이름은 review와 같은 DB를 가리킨다. review는 기존 web 서비스 override를 사용한다.

```sh
cd /home/jp/stdrd-infra/sunny
docker compose config -q
docker compose up -d --wait db
# 아래는 최신 main 체크아웃에서 실행. 경로는 실제 서버 경로로 지정한다.
python3 backend/postgres/manage.py --compose-file /home/jp/stdrd-infra/sunny/compose.yml --project sunny --env-file /home/jp/stdrd-infra/sunny/manage.env migrate
python3 backend/postgres/manage.py --compose-file /home/jp/stdrd-infra/sunny/compose.yml --project sunny --env-file /home/jp/stdrd-infra/sunny/manage.env check
```

운영 옵션은 migrate/status/check만 지원하며 기본 개발 대상 명령은 그대로다.
운영 check는 DB 컨테이너에서 서비스 DNS `db`로 새 verify-full TLS 연결을 열어 실제 역할·비밀번호·권한을 검사한다.
0001~0004를 모두 적용하고 재실행 시 skipped를 확인한다. 기존 이력 checksum을 바꾸지 않는다.
평문 거부는 `docker compose exec -T db psql 'host=db dbname=sunny user=sunny_auth sslmode=disable' -c 'SELECT 1'`로 확인한다.
비밀번호를 명령 인자에 붙이지 않는다.
`docker inspect`에서 db의 공개 port가 비어 있고 내부 네트워크 하나에만 붙는지 확인한다.

임시 web 검증은 기존 파이프라인의 verify 단계로 실행한다. 준비 중 공개 web의 AUTH_ENABLED는 비워 둔다.
마지막 활성화는 #108 완료·준표 신호 뒤 web.env에 flag를 추가하고 `docker compose up -d web`으로 적용한다.

## Resend·IP·원인 로그

Resend에서 sunny 전용 발송 서브도메인을 등록한다. 실제 도메인 화면의 DKIM·SPF/MX 등 DNS
레코드 이름·종류·값을 준표에게 전달해 Cloudflare에 추가한다. 도메인 검증 완료 후 발송 전용 API 키를 web.env에 둔다.
개발 테스트의 모의 발송과 실제 Gmail·네이버 인증 메일 수신을 각각 기록한다. 무료 구간만 사용한다.
도메인별 DNS 값과 키는 추정해 작성하지 않는다.

인증 실패 로그는 auth_disabled/config_missing/db_tls_required/db_unreachable/db_privileges_rejected/unknown 중
고정 분류만 남긴다. 원본 오류·연결 문자열·이메일·토큰은 로그에 넣지 않는다.
Cloudflare 터널 뒤 세션 ipAddress와 실제 접속 IP를 확인한다. 실제 검증 후 필요하면 #109 허용 범위의
`auth-core.ts` IP 헤더 설정을 조정한다. 외부에서 들어오는 IP 헤더의 신뢰 경계도 함께 확인한다.

## 백업·복원

서버의 저장소 밖 0700 백업 디렉터리에서 아래 방식으로 하루 한 번 cron을 실행한다.
같은 디렉터리의 생성된 sunny-*.dump만 7일 보관한다. 백업 권한은 0600이다.

```sh
set -eu
umask 077
cd /home/jp/stdrd-infra/sunny
install -d -m 0700 /secure-backups
backup="/secure-backups/sunny-$(date +%Y%m%d-%H%M%S).dump"
trap 'rm -f "$backup.partial"' EXIT
docker compose exec -T db sh -c 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec pg_dump -U sunny_admin -d sunny -Fc' > "$backup.partial"
mv "$backup.partial" "$backup"
find /secure-backups -maxdepth 1 -type f -name 'sunny-*.dump' -mtime +6 -exec rm {} \;
```

복원 시험은 별도 임시 PostgreSQL17에 전역 역할부터 재사용 init으로 만들고 빈 sunny DB에
`pg_restore --exit-on-error`로 적용한다. production DB를 복원 대상으로 쓰지 않는다.
마이그레이션 이력·소유자·RLS·실제 인증 조회를 확인하고 결과만 기록한다.
실서비스 롤백 명령과 릴리스 이력은 [jun 배포 문서](../../deploy/jun/README.md#수동-복구)에 위임한다.

## 2026-11-25 로컬 검증

무작위 프로젝트·네트워크·볼륨과 하루 유효 임시 CA를 사용한 PostgreSQL17에서
0001~0004 적용 및 재실행 skipped, 운영 대상 check, 세 역할 TLS 인증·잘못된 비밀번호 거부,
평문 거부, 외부 포트 없음·내부망 격리, pg_dump → 별도 빈 DB 복원을 확인했다.
Docker Desktop 검증에서는 bind mount UID 차이 때문에 임시 서버 키를 컨테이너 파일에 복사해 postgres 소유·0600으로 맞췄다.
서버 적용 시에는 위 인증서 권한 지침을 사용한다.

Python 단위 검사 18개 통과(개발 DB opt-in 10개는 생략), 일반 테스트 51개,
임시 PG의 주문 18개·인증 27개·사진 21개 및 게스트 주문 HTTP 흐름을 통과했다.
빌드·타입 검사와 실제 Next 서버의 auth_disabled/config_missing/db_tls_required 503 분류 로그를 확인했다.
검증에 생성한 DB·볼륨·임시 환경 파일은 정리했다.

jun 실서버 DB·환경 적용, Resend 도메인 DNS 값 확인·Gmail/네이버 실제 수신,
실제 클라이언트 IP와 공개 가입·로그인·로그아웃, 실서비스 복구는 후속 서버 검증으로 남아 있다.
