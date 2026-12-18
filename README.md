# ガールズちゃんねる サイトプラグイン（Siki）

Siki で [ガールズちゃんねる](https://girlschannel.net/) のトピックを閲覧し、コメント（画像の添付も）、コメントのプラス・マイナスの評価、通報をするためのサイトプラグインです。トピックの作成はできません。

> **注意**: サイトプラグインは Siki 本体と同じ権限で動作します。このプラグインが通信する先は girlschannel.net だけです。ファイル操作や子プロセスの起動はしません（添付する画像は Siki が読み、中身だけをプラグインに渡します）。

## 導入

Siki の「設定 › プラグイン › サイトプラグイン」の「登録一覧」から「ガールズちゃんねる」を導入します。

以前の Siki に内蔵されていたガールズちゃんねるの対応は、このプラグインに置き換わりました。内蔵の対応で保存したログは、そのまま開けます。

閲覧にも書き込みにもログインは要りません。

## 書き込むもの

書き込みは、利用者が Siki で書き込みの操作をしたときだけ行います。

| 操作 | 送る先 | 送る項目 |
| --- | --- | --- |
| コメント | `POST https://girlschannel.net/make_comment/<トピックの id>/`（multipart/form-data） | `is_post`、`is_next`、`is_spam`、`is_error`、`width`、`height`、`is_add_pic`、`id_show_flag`（メール欄に何か書いたとき 1）、名前（`name`）、メール欄（`mailaddr`）、本文（`text`）。画像を添付したときは `filename` も（以前の内蔵の対応と同じ項目） |
| 画像の添付 | 同じ宛先（multipart/form-data）。コメントの前に送ります | 本文（`text`）、名前（`name`）、`anonymous`、`is_next`（0）、`is_post`、画像（`add_pic`） |
| 評価 | `GET https://girlschannel.net/topics/post_value?value=<1 か 0>&topic_id=<トピックの id>&comment_id=vbox<コメントの番号>` | なし（サイトのプラス・マイナスのボタンと同じ要求） |
| 通報 | `GET https://girlschannel.net/topics/report_comment/<コメントの md5>` | なし（サイトの通報のボタンと同じ要求） |

- 画像を添付すると、サイトがまず画像を受け取り、確認のページで画像の名前（`filename`）を返します。その名前を付けてコメントを送ります。添付できるのは JPEG、PNG、GIF、WebP の画像で、5,000,000 バイトまでです（サイトと同じ上限）。
- 通報はコメントのメニューの「通報」から行い、送る前に確認します。サイトの答えに合わせて「通報ありがとうございます。…」か「あなたはこのコメントをすでに通報済みです。」と表示します。以前の内蔵の対応で保存したコメントには通報のキー（md5）がないため、そのコメントのページを読んでキーを調べます。
- サイトが返したエラー（連続投稿など）は、その文を Siki のエラーとして表示します。

## 対応する URL

| URL | 開くもの |
| --- | --- |
| `https://girlschannel.net/`、`/rank/`、`/new/` | 今日の人気トピック（板 `topics`） |
| `https://girlschannel.net/topics/category/<カテゴリ>/` | カテゴリの新着トピック（板はカテゴリ。`news` など） |
| `https://girlschannel.net/topics/<id>/`（`/topics/amp/<id>/` も） | トピック |
| `https://girlschannel.net/topics/<id>/<p>/` | トピックの p ページ目の最初のコメントから |
| `https://girlschannel.net/comment/<id>/<n>/`、`/topics/<id>/#comment<n>` | 指定したコメント |

板とスレッドのキーは、以前の内蔵の対応と同じです。トピックの板は、そのトピックを載せたカテゴリの一覧の板です。一覧から開いていないトピックは、最初のコメントのページ（`/comment/<id>/1/`）のパンくずのカテゴリを一度だけ調べます。調べた板はトピックごとに覚えておきます（3000 件まで）。以前の内蔵の対応が板を決めて保存したトピックは、Siki がその板を使うので、ログはそのまま開けます。

## 動作

- 人気トピックは `/rank/` を、カテゴリは新着の 2 ページ（100 件）を読みます。サムネイルと、最後のコメントの時刻（「3分前」などからも）を一覧に出します。
- コメントの番号はサイトと同じです。トピックのページは 500 件ずつなので、表示しているところだけを読みます（Siki の部分取得。manifest の `siki.thread.partial`）。初めて開いたときは最初のページを読み、読んでいないコメントは「読み込み中」と表示して、そこまでスクロールするとそのページを読みます。更新では、新しいコメントの最初のページを読みます。
- 本文は以前の内蔵の対応と同じ形にします。画像は画像の URL、記事の引用は `[題名](URL)`、アンカーは `>>n` です。
- 削除されたコメント（サイトで番号が飛んでいるところ）は空のコメントにします。
- コメントの評価（プラス・マイナスの数）を表示します。
- 書き込み欄のないトピック（2 か月ほど前のもの。サイトでも評価できません）は過去ログとして扱います。
- 時刻は日本時間として読みます。

## 開発

Node.js 20 以降が必要です。

| コマンド | 内容 |
| --- | --- |
| `npm test` | `test/` の試験を実行します。サイトと同じ形のページを試験の中で作り、ネットワークには接続しません。 |
| `npm run typecheck` | TypeScript の型を検査します。 |
| `npm run build` | `dist/index.js` を作ります。 |
| `npm run validate` | ビルドしたうえで、package.json と `dist/index.js` を Siki と同じ規則で検査します。 |
| `npm run pack` | 配布用の `release/girlschannel-<version>.siki-site.zip` を作り、SHA-256 を表示します。 |

`v1.0.0` のようなタグを push すると、GitHub Actions（`release.yml`）が zip を作って Release に添付します。新しい版は、登録一覧（[sikiapp/siki-site-plugins](https://github.com/sikiapp/siki-site-plugins)）の `index.json` の `versions` に追加します。書き込みの宣言（`siki.post`）を変えたときは、登録一覧の `post` も合わせます。

SDK は npm の [`@romtenma/siki-site-plugin-sdk`](https://www.npmjs.com/package/@romtenma/siki-site-plugin-sdk) を使います。プラグインが SDK から使うのは型だけで、`dist/index.js` には `src/index.ts` のコードだけが入ります。画像の添付（`siki.post.files`）とサイト独自の操作（`siki.post.actions`）を検査で通すには、それに対応した版の SDK が要ります。

## ライセンス

MIT
