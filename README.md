# auto-respon

Discord に投稿された 9 桁の respon 受付番号を、登録済みユーザーの respon セッションで提出する Bot です。

## Setup

```sh
nix develop
npm install
npm run build
cp .env.example .env
```

`nix develop` provides Node.js, npm, OpenSSL, and Chromium for Playwright.
Because Playwright browsers are provided by Nix, do not run
`npx playwright install chromium` in this repository.

`.env` の例:

```env
RESPON_BASE_URL=https://atmnb.tsukuba.ac.jp
RESPON_SYSTEM_ID=tsukuba
RESPON_ATTEND_PATH=
DATABASE_URL=file:./data/bot.sqlite
ENCRYPTION_KEY=<openssl rand -base64 32>
```

Discord slash command を登録:

```sh
npm run register-commands
```

Bot 起動:

```sh
npm run start
```

## Commands

- `/set-channel`: 実行されたチャンネルを、受付番号の読み取り・結果投稿チャンネルに設定します。
- `/register`: Discord modal に respon の `Cookie` header または `SESSION` cookie value を貼り付け、Discord ユーザーに紐付けて保存します。登録時には authcheck せず、実際の有効性は受付番号投稿時に判定します。
- `/status`: 自分の respon session 登録状態とチャンネル設定を確認します。

`/register` に貼る値は、ブラウザで respon にログインした後に取得します。

1. ブラウザで `RESPON_BASE_URL + /attend/${RESPON_SYSTEM_ID}` を開いてログインする。
2. Developer Tools を開く。
3. Application/Storage → Cookies → `RESPON_BASE_URL` を開く。
4. うまくいかない場合は Network タブで `/api/authcheck` を開き、Request Headers の `Cookie` header 全体をコピーする。
5. Discord で `/register` を実行し、modal に貼り付ける。

`Cookie: ...`、Firefox の request headers JSON、`SESSION=...`、`SESSION: "..."`、value だけのどれでも受け付けます。

## Notes

ID/password は保存しません。保存するのはログイン済み cookie だけです。MFA、CAPTCHA、位置情報要求、想定外の画面が出た場合は自動突破せず、再ログインまたは手動対応が必要な失敗として扱います。
