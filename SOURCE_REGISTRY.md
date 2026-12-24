# 入試原本PDFの対応付け（MCP）

原本のPDFを大学・年度・方式と大問単位で照合するための、管理者専用の対応表です。本文記事の引用元を示す `[source]` とは別の概念です。

## 取得：`get_exam_source`

まず `list_exams` で正確な試験を特定し、その ID を使います。完全一致の大学名・年度・方式でも取得できます。ID と完全一致条件を同時に渡す場合は両者が一致しなければエラーになります。

例：2024年度北里大学医学部一般選抜・前期（1月26日）大問1。

```json
{"exam_id":251,"question_number":1}
```

- 大問番号を省略すれば、登録済みの原本と確認済みページ対応をまとめて返します。
- `page_ranges` は **表紙を含むPDF自体の1始まりの物理ページ** です。冊子内の印刷ページ番号とは区別します。問題・解答・解説・全訳の離れたページは用途別に複数登録できます。
- `page_mapping_status: not_mapped` のときは原本の該当ページは未確認です。推定でページ番号を登録せず、PDF画像から確認してください。
- `no_registered_source` は原本不存在の意味ではありません。既定のOneDriveなど、既に認可された資料を確認してください。
- `verified_at` / `verification_note` は登録時点の照合情報であり、リンクの現時点でのアクセスやPDFの変更有無までは確認していません。原本照合では毎回、必要なページを実際に読んで内容・版を確認します。
- `stale_or_invalid_records` がある場合に、古い大学・方式の記録を現在の試験に転用しません。

### Provider

| provider | locator | アクセス方法 |
|---|---|---|
| `public_url` | 認証不要の公開HTTPS URL | `open.url` と `open.page_urls` から原本を取得可能。公開先へのアクセスを呼出側で確認する。 |
| `onedrive` | 正確な `driveId:itemId` | OneDriveの認可済み接続で正確なファイルを取得する。Exam自体によるログイン・ダウンロードは未実装。 |
| `google_drive` | 正確な fileId | Google Driveの認可済み接続で正確なファイルを取得する。Exam自体によるOAuth・ダウンロードは未実装。 |
| `private_r2` | `originals/` 配下の正確なオブジェクトキー | 原本専用の非公開バインディングが整備されるまでは `provider_not_configured`。公開画像バケットに入れない。 |

この段階の実装は原本対応表と公開資料へのリンク取得に限定します。非公開PDFの取得許可範囲・保存場所・課金は変えず、アップロード・コピー・外部fetch・公開配布は行いません。署名付きURL・共有リンク・APIキー・OAuthトークン・ローカルファイルパスは登録しません。`verification_note` にも秘密情報を記録しません。

公開資料の確認例：

- [北里大学の過去問題案内](https://www.kitasato-u.ac.jp/jp/goukaku/undergraduate_ad/past_test/index.html) が案内する赤本オンライン。
- 2024年度北里大学医学部一般選抜前期英語（ID 251）の [問題PDF](https://akahon.net/public/uploads/Document/QuestionAnswer/kitasato-u/kit_2024_0126_eng_q.pdf)：全17頁、大問ⅠはPDF物理2〜7頁（冊子1〜6頁）。大問Ⅱ以降の問題PDFページ番号は未照合。
- 同じ [大学指定掲載版の解答PDF](https://akahon.net/public/uploads/Document/QuestionAnswer/kitasato-u/kit_2024_0126_eng_a.pdf)：全1頁、大問Ⅰ〜Ⅶの答えが同じ物理1頁。大学公式の正答表そのものとは区別します。
- これらの初期公開マッピングだけは確認済みの静的カタログから返します。D1で同じ `source_id` を明示登録するとそちらを優先します。別大学・別年度・別方式へ推測で適用しません。

## 登録・更新：`register_exam_source`

対応する原本の大学・年度・方式・科目と、大問の該当PDFページを確認した後にだけ登録します。元の問題・解答・解説・全訳・印刷設定を変更しません。

以下は上記確認済み公開資料の例です。

```json
{
  "exam_id": 251,
  "university_name": "北里",
  "year": 2024,
  "schedule": "前期",
  "source_id": "akahon-kitasato-2024-0126-questions",
  "provider": "public_url",
  "locator": "https://akahon.net/public/uploads/Document/QuestionAnswer/kitasato-u/kit_2024_0126_eng_q.pdf",
  "document_role": "questions",
  "title": "2024年度 北里大学医学部 一般選抜英語 問題（1月26日）",
  "page_count": 17,
  "page_ranges": [{"question_number":1,"role":"question","start_page":2,"end_page":7}],
  "verification_note": "2026-12-24に冊子1〜6頁と大問1を画像照合",
  "expected_revision": 0,
  "confirm": true
}
```

- 新規登録・初期公開カタログから変更する場合 `expected_revision: 0`、保存済みの更新は取得結果の `revision` を指定します。競合時は停止し、再取得して内容を確認します。既存ページ対応を更新するときは、確認済みの全範囲を指定し直してください。
- 複数のPDF（問題・解答・資料別途など）には異なる `source_id` を使います。
- PDFの総ページ数が確認できない場合でも原本識別子だけは登録可能ですが、ページ範囲がある場合には `page_count` が必要です。
- `confirm=true` は原本の照合・正確な試験ID・ページ範囲・登録の承認を確認した場合だけ使用してください。
- 原本PDFやページ番号を取得・照合したことを示すのは呼出側であり、D1の登録だけで原本を確認済みとみなしません。

## 認証・保存

両ツールとも既存の管理者APIキーで許可したMCPの `exams:write` スコープが必要です（閲覧専用接続には非公開原本の識別子を返しません）。`register_exam_source` は変更操作として公開され、`get_exam_source` は原本対応表の読み取り専用です。

対応表は既存D1の独立した `exam_original_sources` テーブルにのみ保存します。原本PDFの複製や資格情報の永続化はせず、既存R2・質問・解答・印刷設定・公開範囲に変更を加えません。

ローカル回帰テストは Node 24 で `node --test scripts/test-exam-sources.mjs`。
