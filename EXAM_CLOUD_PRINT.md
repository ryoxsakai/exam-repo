# Exam PDFのクラウド生成（印刷機への送信なし）

## MCPからPDFを生成する

1. 認証された `get_exam_print_bundle`（`exam.get_exam_print_bundle` も可）に、試験IDと用途を指定する。例: `{"exam_id":251,"mode":"booklet"}`。用途は以下の2種類。
   - `booklet`: 問題冊子。全訳・解説・講評を除き、後半は解答のみ。冊子の解答開始位置（左ページ）と通しページ番号を共有レンダラーで処理する。
   - `instructor`: 指導用。解答・解説・全訳を含め、問題本文・設問は除く。表紙なしの場合、1ページ目の左上に年度・大学・日程を表示する。
   - `content_font:"kosugi"` を指定可能。既定は明朝系。
2. 応答の `structuredContent` をアクセス権付きの作業フォルダのJSONとして保存する。**これはPDFではなく、PDF生成に必要な認証済み情報**。既存の印刷用画像の署名URL（15分の有効期限）も含む。公開のリポジトリやストレージに置かない。
3. 同じ版の exam-repo をクラウド上で用意し、Node.js、Playwright、Chromium、Poppler（`pdfinfo`・`pdftotext`）を使う。

```sh
node scripts/render-exam-pdf.cjs /private/bundle.json /private/exam.pdf /private/print-profile.json
```

`print-profile.json` は既存の `PrintSettings.capture` と互換の version:1 / controls / sections 形式。省略時は明示したCLI既定（MD・行間3、ページ番号、横並び最適化等）で生成する。Macの個別保存設定を取得したものではないため、同じ設定に揃える場合は同じプロファイルを指定する。問題冊子・指導用の内容区分はプロファイルのセクションON/OFFに優先する。表紙・文字サイズ・行間・改ページ・番号・最適化等の設定は既存の印刷機能と共有。A4原稿を出力し、B5用紙への拡縮、2面、両面、ホチキスなど物理印刷機の機能は実行しない。

Chromiumが既にある場合は `CHROMIUM_PATH` で実行ファイルを指定できる。Cloudflare Browser Rendering の有料機能は不要。Playwright CDNが利用できないLinuxクラウドでは、npmのopen-source `@sparticuz/chromium` を専用のローカル作業ディレクトリに（`--ignore-scripts`、バージョン固定を推奨）入れ、同パッケージの `executablePath()` を指定して実行できる。通常はGoogle Fontsを使い、オフラインの場合は端末の同系統フォントへフォールバックする。 `EXAM_PRINT_OFFLINE_FONTS=1` はオフライン検査用で、フォントの完全一致を保証しない。

## 結果の検査

- `exam.pdf.validation.json` は実際の生成PDFのA4サイズ・ページ数、ページごとの大問とセクション、孤立見出し、枠外の要素・PDF単語座標、原データからのマークアップ漏れ、画像読込、空白ページ、冊子の解答開始位置、欠落の可能性を報告する。
- 内容・版の取り違えを防ぐため、試験の正確なIDを指定する。問題・解説・全訳の登録不足も警告する。画像が失効/欠落した場合・重大なレイアウトエラーが検出された場合は `hard_errors` を返し、CLIは終了コード2。要確認のPDFは診断用であり、印刷・配布しない。
- 自動検査は原本照合や全ページの目視検査の代替ではない。フォント代替・本文中の参照ページの変換・レンダラー警告等は `needs_review` で示す。文字欠落や大問の孤立、実際のデザインをPDF画像で最終確認する。
- 読み取り専用MCP。短命の画像署名以外に外部アクセスを広げない。CLIでは任意の外部画像・API・認証ページへの通信を拒否する（公式Exam画像の署名URLとGoogle Fontsのみ許可）。クラウド側に永続的な公開PDFエンドポイントは作らない。PDFと検査結果は新規ファイルとしてアクセスモード0600で作成し、既存ファイルに上書きしない。プリンターにジョブを送信しない。

## 回帰テスト

```sh
node scripts/test-exam-print-bundle.mjs
CHROMIUM_PATH=/path/to/chromium node scripts/test-exam-cloud-pdf.cjs
```

認証されたMCPの実経路をSQLiteの合成データで検証。Chromiumで実際に日本語・英語・IPA・会話・複数ページの架空試験をA4出力し、問題冊子4ページ/指導用1ページで内容区分、解答ページ、座標、タグ漏れの検出を確認した。既存の本番問題や印刷先に変更を加えない。
