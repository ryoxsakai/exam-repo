(function (global) {
  "use strict";
  // 登録ページと閲覧モーダルで同じタグ一覧・選択範囲の操作を使う。
  const definitions = [
    {"l": "問", "t": "問 [question][/question]", "b": "[question]", "a": "[/question]"},
    {"l": "子問", "t": "子問 [question level=\"2\"][/question]", "b": "[question level=\"2\"]", "a": "[/question]"},
    {"l": "孫問", "t": "孫問 [question level=\"3\"][/question]", "b": "[question level=\"3\"]", "a": "[/question]"},
    {"l": "空所", "t": "空所 [blank][/blank]", "b": "[blank]", "a": "[/blank]"},
    {"l": "広空所", "t": "広空所 [blank size=\"wide\"][/blank]", "b": "[blank size=\"wide\"]", "a": "[/blank]"},
    {"l": "1行空所", "t": "1行空所 [blank size=\"full\"][/blank]", "b": "[blank size=\"full\"]", "a": "[/blank]"},
    {"l": "選択", "t": "選択 [choice][/choice]", "b": "[choice]", "a": "[/choice]"},
    {"l": "丸文字", "t": "丸文字 [circled][/circled]", "b": "[circled]", "a": "[/circled]"},
    {"l": "蛍光", "t": "蛍光 [highlight][/highlight]", "b": "[highlight]", "a": "[/highlight]"},
    {"l": "色", "t": "色 [highlight color=\"yellow\"][/highlight]", "b": "[highlight color=\"yellow\"]", "a": "[/highlight]"},
    {"l": "二重", "t": "二重 [underlined style=\"double\"][/underlined]", "b": "[underlined style=\"double\"]", "a": "[/underlined]"},
    {"l": "下線", "t": "下線 [underlined][/underlined]", "b": "[underlined]", "a": "[/underlined]"},
    {"l": "番号付", "t": "番号付 [underlined label=\"(1)\"][/underlined]", "b": "[underlined label=\"(1)\"]", "a": "[/underlined]"},
    {"l": "太字", "t": "太字 [bold][/bold]", "b": "[bold]", "a": "[/bold]"},
    {"l": "語注", "t": "語注 [note meaning=\"訳\"][/note]", "b": "[note meaning=\"訳\"]", "a": "[/note]"},
    {"l": "指定語注", "t": "指定語注 [note id=\"note1\" meaning=\"訳\"][/note]", "b": "[note id=\"note1\" meaning=\"訳\"]", "a": "[/note]"},
    {"l": "注配置", "t": "注配置 [notes ref=\"note1\" /]", "b": "\n[notes ref=\"note1\" /]\n", "a": ""},
    {"l": "自由注", "t": "自由注 [annotation][/annotation]", "b": "\n[annotation]\n", "a": "\n[/annotation]\n"},
    {"l": "段落", "t": "段落 [paragraph][/paragraph]", "b": "[paragraph]", "a": "[/paragraph]", "ls": true},
    {"l": "斜", "t": "斜 [italic][/italic]", "b": "[italic]", "a": "[/italic]"},
    {"l": "出典", "t": "出典 [source][/source]", "b": "[source]", "a": "[/source]"},
    {"l": "波線", "t": "波線 [underlined style=\"wavy\"][/underlined]", "b": "[underlined style=\"wavy\"]", "a": "[/underlined]"},
    {"l": "上付", "t": "上付 [superscript][/superscript]", "b": "[superscript]", "a": "[/superscript]"},
    {"l": "下付", "t": "下付 [subscript][/subscript]", "b": "[subscript]", "a": "[/subscript]"},
    {"l": "詰め", "t": "詰め [no-indent /]", "b": "[no-indent /]", "a": "", "ls": true},
    {"l": "改行", "t": "改行 [break /]", "b": "[break /]", "a": ""},
    {"l": "区切", "t": "区切 [divider /]", "b": "\n[divider /]\n", "a": ""},
    {"l": "語群", "t": "語群（1行1項目、またはタグと同じ行にまとめて入力）", "b": "\n[word-bank]\n", "a": "\n[/word-bank]\n"},
    {"l": "枠", "t": "枠 [boxed][/boxed]", "b": "\n[boxed]\n", "a": "\n[/boxed]\n"},
    {"l": "罫線", "t": "罫線 [answer-lines rows=\"3\" /]", "b": "\n[answer-lines rows=\"3\" /]\n", "a": ""},
    {"l": "マス", "t": "マス [answer-box max=\"100\" /]", "b": "\n[answer-box max=\"100\" /]\n", "a": ""},
    { l: "表",   t: "表（Markdown記法。| でセル区切り）", b: "\n| 見出し1 | 見出し2 |\n| --- | --- |\n| 　 | 　 |\n| 　 | 　 |\n", a: "" },
    {l:"マーク番号", b:'[mark label="1" /]', edit:'1'},
    {l:"括弧付きマーク", b:'[mark label="1" mode="parenthesis" /]', edit:'1', attribute:'label'},
    {l:"マーク風子問", b:'[question level="2" badge="mark"]', a:'[/question]'},
    {l:"枠なし子問", b:'[question level="2" badge="plain"]', a:'[/question]'},
    {l:"ラベル", b:'[label value="A" /]', edit:'A'},
    {l:"文中参照", b:"[ref]", a:"[/ref]", sample:"(ア)"},
    {l:"ゴシック", b:'[gothic]', a:'[/gothic]'},
    {l:"丸括弧空所", b:'[blank mode="parenthesis"]', a:'[/blank]'},
    {l:"角括弧空所", b:'[blank mode="bracket"]', a:'[/blank]'},
    {l:"角括弧＋下線空所", b:'[blank mode="bracket" underline="true"]', a:'[/blank]'},
    {l:"下線空所", b:'[blank mode="underline"]', a:'[/blank]'},
    {l:"下付き番号の下線空所", b:'[blank mode="underline" label-position="before-subscript"]', a:'[/blank]'},
    {l:"下付き括弧番号の下線空所", b:'[blank mode="underline" label-position="before-subscript" label-shape="parenthesis"]', a:'[/blank]'},
    {l:"下付き枠番号の下線空所", b:'[blank mode="underline" label-position="before-subscript" label-shape="boxed"]', a:'[/blank]'},
    {l:"脱文位置", b:'[insert-slot label="a" /]', edit:'a', attribute:'label'},
    {l:"角括弧脱文位置", b:'[insert-slot label="あ" mode="bracket" /]', edit:'あ', attribute:'label'},
    {l:"整序空所", b:'[order-slots mode="parenthesis"]', a:'[/order-slots]', sample:'[][][]'},
    {l:"選択肢整列", b:'\n[aligned-choices /]\n'},
    {l:"段落番号", b:'[paragraph label="1" /]', edit:'1'},
    {l:"P1: 段落番号", b:'[paragraph label="1" mode="pcolon" /] ', edit:'1', attribute:'label', ls:true},
    {l:"コロン付き段落", b:'[paragraph label="A" mode="colon" /] ', edit:'A', attribute:'label', ls:true},
    {l:"空所参照（丸括弧）", b:'[ref type="blank" mode="parenthesis"]', a:'[/ref]', sample:'A'},
    {l:"空所参照（角括弧）", b:'[ref type="blank" mode="bracket"]', a:'[/ref]', sample:'A'},
    {l:"段落参照（枠）", b:'[ref type="paragraph" mode="boxed"]', a:'[/ref]', sample:'1'},
    {l:"段落参照（角括弧）", b:'[ref type="paragraph" mode="bracket"]', a:'[/ref]', sample:'1'},
    {l:"段落参照（P:）", b:'[ref type="paragraph" mode="pcolon"]', a:'[/ref]', sample:'1'},
    {l:"段落参照（:）", b:'[ref type="paragraph" mode="colon"]', a:'[/ref]', sample:'1'},
    {l:"段落参照（sec）", b:'[ref type="paragraph" mode="sec"]', a:'[/ref]', sample:'1'},
    {l:"sec番号", b:'[paragraph type="sec" label="1" /]', edit:'1'},
    {l:"通常行", b:'[plain-line /]', ls:true},
    {l:"見出し", b:'\n[heading]', a:'[/heading]\n'},
    {l:"枠付き文書", b:'\n[boxed layout="document"]\n', a:'\n[/boxed]\n'},
    {l:"会話", b:'\n[dialogue]\n', a:'\n[/dialogue]\n', sample:'A: \nB: '},
    {l:"チャット", b:'\n[chat]\n', a:'\n[/chat]\n', sample:'[message speaker="A" time="4:00 p.m." side="left"]Hello.[/message]\n[message speaker="B" time="4:01 p.m." side="right"]Hi.[/message]'},
    {l:"チャット発言", b:'[message speaker="A" time="4:00 p.m." side="left"]', a:'[/message]', sample:'Hello.'},
    {l:"会話継続", t:"会話中の同じ話者の継続段落 [continue /]", b:'[continue /] ', ls:true},
    {l:"発音記号", b:'[ipa]', a:'[/ipa]'},
    {l:"発音問題", b:'\n[pronunciation]\n', a:'\n[/pronunciation]\n', sample:'[syllable label="1"]音節[/syllable]'},
    {l:"音節", b:'[syllable label="1"]', a:'[/syllable]'},
    {l:"表（罫線指定）", b:'\n[table borders="none"]\n', a:'\n[/table]\n', sample:'| Ａ | Ｂ |\n| --- | --- |\n| 　 | 　 |'},
    {l:"段組", b:'\n[columns count="2"]\n[column]\n', a:'\n[/column]\n[column]\n\n[/column]\n[/columns]\n'},
    {l:"段組の列", b:'\n[column]\n', a:'\n[/column]\n'},
    {l:"1語解答欄", b:'\n[answer-box type="word" /]\n'},
    {l:"解答グリッド", b:'\n[answer-grid type="word" labels="1-4" /]\n', edit:'1-4'},
    {l:"画像タグ", b:'[image src="/api/image/sample.png" alt="図" /]', edit:'/api/image/sample.png'},
    {l:"ページ参照", b:'[page-ref target="map" format="page {n}" fallback="the map" /]', edit:'map'},
  ].map(d=>Object.freeze(d));

  function insert(input, d, range) {
    if (input.disabled || !d) return false;
    const {b:before, a:after = "", ls:lineStart = false, edit, attribute, sample = ""}=d;
    const value=input.value;
    let start=range?.start ?? input.selectionStart, end=range?.end ?? input.selectionEnd;
    if (lineStart && (!after || start===end)) start=end=value.slice(0,start).lastIndexOf("\n")+1;
    if (!after) end=start; // 単独タグはカーソル位置に挿入し、選択文字を消さない。
    const selected=value.slice(start,end), content=selected || sample;
    const replacement=before+content+after;
    if (input.maxLength>=0 && value.length-(end-start)+replacement.length>input.maxLength) return false;
    input.setRangeText(replacement,start,end,"end");
    const needle=attribute ? attribute+'="'+edit+'"' : '"'+edit+'"';
    const editAt=edit ? before.indexOf(needle) : -1;
    input.focus({preventScroll:true});
    if (editAt>=0) {
      const caret=start+editAt+needle.indexOf('"')+1;
      input.setSelectionRange(caret,caret+edit.length);
    } else if (after) {
      input.setSelectionRange(start+before.length,start+before.length+content.length);
    }
    input.dispatchEvent(new Event("input",{bubbles:true}));
    return true;
  }

  function pickImage(onFile) {
    const chooser=document.createElement("input");
    chooser.type="file";
    chooser.accept="image/*";
    chooser.addEventListener("change",()=>{if(chooser.files?.[0]) onFile(chooser.files[0]);},{once:true});
    chooser.click();
  }

  function imageSnippet(path) {
    if (!/^\/api\/image\/(?:img\/)?[a-z0-9_.-]+$/i.test(path)) throw Error("画像の保存先を確認できません。");
    return {b:'[image src="'+path+'" alt="図" /]'};
  }

  global.ExamMarkupToolbar=Object.freeze({definitions:Object.freeze(definitions),insert,pickImage,imageSnippet});
})(window);

