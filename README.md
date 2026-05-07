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

- `/respon channel set read-channel:#codes post-channel:#results`: 受付番号を読むチャンネルと結果を投稿するチャンネルを設定します。
- `/respon login`: Bot ホスト上で respon ログイン用ブラウザを開き、成功した session cookie を保存します。
- `/respon logout`: 保存済み session を削除します。
- `/respon status`: 登録状態を確認します。

GUI のない環境では、Bot 管理者が同じホストで次を実行して cookie を登録できます。

```sh
npm run login -- --discord-user-id <Discord user ID>
```

## Notes

ID/password は保存しません。保存するのはログイン済み cookie だけです。MFA、CAPTCHA、位置情報要求、想定外の画面が出た場合は自動突破せず、再ログインまたは手動対応が必要な失敗として扱います。
