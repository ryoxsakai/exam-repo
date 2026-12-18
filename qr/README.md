# 過去問印刷QR

- `/qr/` は既存のExamログインを使い、同一オリジンの `GET /api/exams` から試験一覧を読む。問題本文・PDF・ログイン情報をQRやブラウザー保存に含めない。保存するのは最後に開いた年度だけ。
- `EXAM1:年度:大学コード:日程コード:冊子種別`（例：`EXAM1:2026:TEIKYO:D1:Q`）。`Q` は問題冊子、`M` は通常の指導用マニュアル、`M2` は指導用マニュアルの2面（B5横・両面短辺・左上1か所留め、印刷ステーション0.13.6以降）。指導用のQR表示中に切り替え、ダイアログを開くたび通常に戻る。問題冊子に2面の切り替えは表示しない。Macの「過去問印刷」と大学・日程コードを一致させる。Mac対応がない日程や重複するコードを別の日程に読み替えない。
- 年度は上のボタンのみで切り替える。大学は読みがなの五十音順。左の目次で該当する行へ縦スクロールする。
- QRは端末内でその都度生成する。読み取り後の取得・出力はMacアプリが行い、このページからプリンタを操作しない。
- iPhoneのSafari共有メニューから「ホーム画面に追加」。ログインを求められた場合は既存のExamアクセスページでログインし、「過去問印刷QR」へ戻る。

## Third-party license

`qrcode-generator-2.0.4.js` is the unmodified `dist/qrcode.js` from the
[`qrcode-generator@2.0.4` npm distribution](https://www.npmjs.com/package/qrcode-generator/v/2.0.4).
Copyright (c) 2009 Kazuhiko Arase, under the MIT License:

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the “Software”), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
