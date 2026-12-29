#!/usr/bin/env node
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const markup = require("../assets/js/markup.js");
const alternate = require("../assets/js/markup-20261115asterisk.js");
const input = '[chat]\n[message speaker="A & B" time="4:00 p.m." side="left"]Hi __there__.\nSecond line.[/message]\n[message side="right" speaker="友人"]Sure! [blank label="A" /][/message]\n[/chat]';
const normalized = markup.normalizeTags(input);
assert.equal(normalized, markup.normalizeTags(normalized));
assert.match(normalized, /speaker="A &amp; B"/);
assert.match(normalized, /speaker="友人" side="right"/);
assert.doesNotMatch(normalized, /time=""/);
const result = markup.render(input, {section:"本文"});
assert.deepEqual(result.warnings, []);
assert.equal(result.html, alternate.render(input, {section:"本文"}).html);
assert.match(result.html, /class="exam-chat-message exam-chat-message--left"/);
assert.match(result.html, /class="exam-chat-message exam-chat-message--right"/);
assert.match(result.html, /Hi <u>there<\/u>\.<br>Second line\.<\/div><div class="exam-chat-meta">A &amp; B <span class="exam-chat-time">\[4:00 p.m.\]<\/span>/);
assert.match(result.html, /Sure!&nbsp;&nbsp;<span class="blank-badge">Ａ<\/span>/);
assert.doesNotMatch(result.html, /\[\/?(?:chat|message)\b/);
assert.match(markup.strip(input), /A & B \[4:00 p.m.\]: Hi there\.\nSecond line\.\n友人: Sure!/);

const documents = '[boxed layout="document"]\n[heading align="center"]Notice[/heading]\nText.\n[/boxed]\n\n[boxed layout="document"]\n[heading align="center"]Rules[/heading]\n1. Rule.\n[/boxed]';
assert.equal((markup.render(documents).html.match(/exam-boxed-passage exam-boxed-document/g)||[]).length,2);
assert.equal(markup.strip(documents).replace(/\s+/g," ").trim(),"Notice Text. Rules 1. Rule.");
const malformed = [
  '[message speaker="A" side="left"]Text[/message]',
  '[chat]\n[message speaker="A"]Text[/message]\n[/chat]',
  '[chat]\n[message speaker="A" side="center"]Text[/message]\n[/chat]',
  '[chat]\n[message speaker="A" side="right"][/message]\n[/chat]',
  '[chat]\n[message speaker="A" side="left"]Text[/message]\nUnexpected prose\n[/chat]',
  '[chat]\n[message speaker="A" side="right"]Text\n[/chat]',
  '[chat]\n[message speaker="A" speaker="B" side="right"]Text[/message]\n[/chat]',
  '[chat]\n[message speaker="<script>" side="right"]Text[/message]\n[/chat]',
  '[chat]\n[message speaker="A" side="right"]Text[/message] side text\n[/chat]',
  '[chat]\n[message speaker="A" side="right"]Text\n{{本文}}\n[/message]\n[/chat]'
];
for(const text of malformed){
  const warnings=[]; markup.normalizeTags(text,warnings);
  assert.ok(warnings.some(w=>w.code==="invalid_tag"),text);
  const r=markup.render(text);
  assert.doesNotMatch(r.html, /<script>/);
  assert.doesNotMatch(r.html, /class="exam-chat" role="group"/,text);
}
assert.doesNotMatch(markup.render('[dialogue]\nA: Hi.\nB: Fine.\n[/dialogue]').html,/exam-chat/);
assert.equal(fs.readFileSync(path.join(root,"assets/js/markup.js"),"utf8"),fs.readFileSync(path.join(root,"assets/js/markup-20261115asterisk.js"),"utf8"));
assert.equal(fs.readFileSync(path.join(root,"assets/css/main.css"),"utf8"),fs.readFileSync(path.join(root,"assets/css/main-20261118squareimages.css"),"utf8"));
console.log("chat markup passed: valid, malformed, plain extraction, notation compatibility, document frames, duplicate assets");
