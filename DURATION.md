# 試験時間の原本確認・登録

試験時間の正本は D1 の年度・方式別の確認記録（`exam_duration_evidence`）です。MD や CSV の数値を別の正本として二重管理しません。既存の大学初期値・方式別・試験別例外は消さず、原本未確認の参考値として維持します。優先順位は **原本確認済みの個別記録 → 個別の参考値 → 方式の参考値 → 大学の参考値 → 未登録** です。

## 原本確認

1. Exam ID と大学・年度・方式が一致することを確認する。入試年度と実施年、一般選抜の前後期・1次/2次、別日程を混同しない。
2. [SOURCE_REGISTRY.md](SOURCE_REGISTRY.md) に従い、非公開 R2 に同期された OneDrive 正本コピーや大学の公式PDFを確認する。必ず表紙・試験上の指示・問題の該当箇所の画像を読み、印字された時間と適用される科目を確認する。
3. 原本ID・登録版・物理PDFページ番号（表紙含む1始まり）・確認メモを指定する。本文ページと試験時間の出典ページが同じとは限らない。未登録の原本は実物照合のうえ先に登録する。認可URL、秘密、原本本文全体は保存しない。
4. 英語単独の時間 (`english`) と他科目を含めた合計 (`combined`) は独立した観測値。合計時間から英語単独の時間を割り出さない。合計の科目名は原本どおり「英数合計」「英語・数学合計」などとし、確認できた場合にだけ登録する。異なる原本で確認してよい。原本に記載がない時間は未確認のまま。旧値や他年度からの推測を確認済みにしない。
5. 既存値と異なる場合にも原本で一致する大学・年度・方式・科目を再確認する。両方ある場合は個別時間と合計時間を混同せず、両方を登録する。
6. 同じ原本・同じ PDF 内容のハッシュを指す非公開 R2 のページマップ改訂だけでは時間の確認は失効しない。別ファイル・別方式・公開/OneDrive 等の原本改訂の場合は再確認が必要。

## MCP（管理者・既存 exams:write）

- `list_exam_duration_evidence`（`exam_id` 任意）で現在の確認値・確認状態・参考値を読む。
- `export_exam_duration_csv` で全登録試験の編集用 CSV を取得。
- `preview_exam_duration_changes` に `rows` または `csv` を指定。差分と `proposal_hash` が返る。1回に変更できる試験は最大20件。空欄・未入力は変更しない。
- 承認済みの点検範囲に限り、差分の大学・年度・方式、分数、科目、原本ID・登録版・物理ページ、記録の revision を照合し、同じ内容と `proposal_hash`、`confirm=true` を `apply_exam_duration_changes` に渡す。競合時は全件停止して再取得・再プレビュー。応答不明時は再取得して反映確認。旧参考値・問題データ・原本ファイルは変更しない。

行の例（架空データ・実運用でそのまま送らない）:

```json
{
  "exam_id": 12345,
  "university_name": "大学名",
  "year": 2024,
  "schedule": "前期",
  "expected_revision": 0,
  "english": {
    "minutes": 60,
    "source_id": "verified-original",
    "source_revision": 1,
    "source_page": 1,
    "note": "問題冊子表紙の英語60分を画像確認"
  },
  "combined": {
    "minutes": 120,
    "label": "英数合計",
    "source_id": "verified-original",
    "source_revision": 1,
    "source_page": 2,
    "note": "実施要項の英語・数学合計120分を画像確認"
  }
}
```

`combined` は根拠がなければ省略する。英語単独が不明な場合も `english` は省略する。D1 に変更履歴と旧内容を残す。公開閲覧/印刷APIは根拠の内部ロケータを返さない。

## CSV

管理者の問題印刷設定の「試験時間」から全試験の CSV をダウンロードし、必要な欄を編集して読み込む。「差分確認」と「確認済みの差分を反映」は別の操作。ヘッダーの順序と試験識別4列、`expected_revision` を変えない。文字コードは UTF-8（BOM 可）。Excel 等で編集する場合も CSV UTF-8 とする。

| 列 | 内容 |
| --- | --- |
| exam_id, university_name, year, schedule | 完全一致する登録試験の識別子 |
| expected_revision | 取得時の確認記録の版。未登録は0 |
| english_minutes, english_source_id, english_source_revision, english_source_page, english_note | 英語単独の原本確認 |
| combined_minutes, combined_label, combined_source_id, combined_source_revision, combined_source_page, combined_note | 複数科目合計の原本確認 |
| english_status, combined_status, display_text | 読み取り用。編集しても登録値にはならない |

元の値と同じ確認済み行は変更しない。空欄だけでは既存の確認済み観測値を消さない。原本未確認に戻す必要がある場合は別途監査を行う。インポート最大20変更試験（全体エクスポートから変更対象の行に絞ってもよい）。

## 印刷・点検

認証済みの `/api/exams/:id/print-duration` と MCP `get_exam`/`get_exam_print_bundle` は同じ解決結果を返す。新しい表紙は `display_text` を優先する。英語だけ確認なら「時間：75分」、両方確認なら「英語：60分／英数合計：120分」、従来の未確認値は「参考：60分（未確認）」、未登録は無表示。印刷・冊子・QRの共有レンダラーで同じ結果にする。既存の手入力された保存印刷セット表紙はそのまま。

定時点検では原本を取得できた試験の表紙や指示に時間があれば、上記 MCP で確認・登録し、保存後の有効な時間と印刷表紙を照合する。既存設定と原本が食い違う場合は、科目と方式を確認した上で確定値のみ登録する。原本を確認できない場合は参考値のままとし、監査記録に残す。
