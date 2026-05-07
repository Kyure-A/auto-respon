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
- `/register`: Discord modal に respon の User ID と password を入力し、Discord ユーザーに紐付けて暗号化保存します。
- `/status`: 自分の respon credential 登録状態とチャンネル設定を確認します。

`/register` に入力する値は、筑波大統一認証の User ID と password です。

## Notes

ID/password は AES-GCM で暗号化して SQLite に保存します。MFA、CAPTCHA、位置情報要求、想定外の画面が出た場合は自動突破せず、再ログイン必要または失敗として扱います。
