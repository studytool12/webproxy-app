# webproxy

依存パッケージなしのNode製プロキシ。同じコードがRender（`ROLE=render`）とPi（`ROLE=pi`）で動く。

## 配置

1. PCでパスワードを決める: `node src/password.js`。`.env` に復元できない値（`PASSWORD_HASH`）だけが保存される。`.env` はGitに入らない。
2. Render: GitHubリポジトリに置き（公開でも非公開でもよい）、`render.yaml` のBlueprintで作る。`PASSWORD_HASH`、`SHARED_SECRET`、`PI_URL` に `.env` と同じ値を入れる。
3. Pi: フォルダーと `.env` をコピーし、`bash pi/setup.sh` を実行する。443番が使用中なら `FUNNEL_PORT=8443` を付け、`PI_URL` にも `:8443` を付ける。
4. iPad: `https://<名前>.onrender.com` を開き、パスワードでログインする。

パスワードを変えるときは手順1をやり直し、RenderとPiの `PASSWORD_HASH` を差し替える。全端末がログアウトされる。

`PI_URL` を空にすればRender単体で動く。

## 設定（環境変数）

| 名前 | 既定 | 内容 |
|---|---|---|
| `BUDGET_GB` | 4.5 | 月間上限。Renderの5GBはワークスペース全体の合計なので、他のサービスがあれば下げる |
| `ECO_AT` / `LITE_AT` / `STOP_AT` | 0.6 / 0.85 / 0.97 | フォント停止 / JS停止 / Render停止 |
| `BLOCK_ADD` / `BLOCK_REMOVE` | なし | 動画サイトの追加と解除（空白かカンマ区切り） |
| `ADS_ADD` / `ADS_REMOVE` | なし | 広告・計測ホストの追加と解除 |
| `BLOCK_CIDRS` | なし | 追加で接続を禁止するIP範囲 |
| `SEARCH_URL` | DuckDuckGo HTML版 | 検索先 |
| `CACHE_MB` | 96（Pi 512） | メモリキャッシュ |

一覧の本体は `config/blocked.txt` と `config/ads.txt`。

## 注意

- ページは生成元のない隔離枠で動き、Cookieはサイトごとに分けて保管する。ただしサイトのパスワードは自分のRenderサーバーを通るため、銀行などのログインには使わない。
- 管理者ページは `/_/admin`。パスワードは `node src/password.js admin` で決め、`ADMIN_HASH` をRenderに登録する。
- Render側で画像と動画を直リンクにするため、その配信元にはiPadのIPが見える。学校側で配信元が遮断されていれば画像は出ない。
- Renderの無料時間は月750時間で、ワークスペースの全サービスの合計。使い切ると、無料のサービスは月末まで全部止まる。
- 使用量は概算。正確な値はRenderのダッシュボードで見る。

## 確認

`npm test`、`node test/live.mjs <公開URL>`（実サイトの表示と中継量）、`node test/edge.mjs sw|on|off`（Edgeでの実測）、`node test/bench.mjs <URL> <パスワード>`

アイコンは [Lucide](https://lucide.dev)（`LICENSE-lucide.txt`）。
