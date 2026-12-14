# 解答の登録・表記ルール

大問ごとの解答面は **解答 → 解説 → 全訳** の順に登録・表示・印刷する。掲載する項目だけをこの順に置く。原本にない項目は [原本にない内容の扱い](UNIVRULES.md#原本にない内容の扱い) に従う。

解説の登録・修正では [COMMENTARY.md](COMMENTARY.md) で番号の役割、段落、選択肢の書き方を確認する。

対象は `{{解答}}` と解答専用欄。問題面の記入欄は [UNIVRULES.md](UNIVRULES.md)、タグの構文は [MARKUP.md](MARKUP.md) を参照する。大学別の指示や原本の解答条件を優先する。

## 空所と正答

原則として1解答1行。空所のラベルだけを `blank` に入れ、半角スペースを1つ置いて正答を書く。横棒や整列用の空白は入力しない。短い解答の横並びは解答最適化に任せる。

```text
{{解答}}
[blank mode="answer" label="A" /] [circled label="1" /]
[blank mode="answer" label="B" /] [circled label="3" /]
[blank mode="answer" label="ア" /] however
```

## 番号の役割

| 対象 | 入力例 |
| --- | --- |
| 小問の正答 | `[question]問1[/question] [circled label="3" /]` |
| 子設問 | `[question level="2"](1)[/question] however` |
| マーク番号と空所の併記 | `[mark label="21" /] [blank mode="answer" label="A" /] [circled label="2" /]` |
| 複数選択 | `[circled label="1" /]・[circled label="3" /]（順不同）` |
| 整序 | `[circled label="3" /] → [circled label="1" /] → [circled label="2" /]` |
| 誤文訂正 | `[circled label="3" /] increase → increases` |

小問の階層、空所、マーク番号、下線部を原本と照合し、同じ番号でも役割を区別する。単独の小問やマークに空所ラベルを足さない。本文や解説中で空所を参照するときは問題側の形を使う。

## 記述と別解

- 語句は大文字・小文字、語形を保持する。英文・和訳は文末の句読点を確認する。英作文や長い和訳は段落を維持する。
- 同時に答えるものは「・」、置き換え可能な短い別解は「 / 」で区切る。長い別解は改行して「【別解】」、解答例には「【解答例】」を使う。順不同・許容解・解答例は原本で確認できる範囲に限る。
- 根拠や解法は `{{解説}}`、本文全体の訳は `{{全訳}}` へ分ける。和訳設問の答えは解答に残す。

## 親設問に属する短い解答

親番号を独立した行に置き、子設問の解答は1項目ずつ改行する。解答最適化を有効にすると、同じ親の下に並ぶ短い選択式・正誤・英単語の解答は、紙幅に合わせて並ぶ。空所や通しマークごとの正答も、親番号の次の行から1項目1行で記す。親番号が `(1)` や `2.` の場合も、同じ親の短い解答を一組として扱う。複数段落や孫設問を含むまとまりは階層を保持する。

```text
[question]問1[/question]
[question level="2"](i)[/question] [circled label="B" /]
[question level="2"](ii)[/question] [circled label="A" /]
[question]問2[/question]
[blank mode="answer" label="ア" /] an
[blank mode="answer" label="イ" /] the
```

## 既存データの扱い

原本と照合した箇所から移行する。直接入力された横棒を外すのは、解答ラベルの区切りと確認できた場合に限る。保存前後で解答数、番号、正答と別解を照合し、閲覧・通常印刷・冊子印刷で番号の対応と改行を確認する。
