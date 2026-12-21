// 問題データの点検（形式・語数・空所の数・選択肢の重複など）。使い方: node tools/validate.js
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const W = t => (String(t).match(/[A-Za-z0-9]+(?:['’\-][A-Za-z0-9]+)*/g) || []).length;
const RANGE = { g2: { opinion: [80, 100], summary: [45, 55] }, p1: { opinion: [120, 150], summary: [60, 70] } };
let err = 0, warn = 0; const ids = new Set();
const E = (id, m) => { err++; console.log('誤り', id, m); };
const Wn = (id, m) => { warn++; console.log('注意', id, m); };
function choices(id, c) {
  if (!Array.isArray(c) || c.length !== 4) return E(id, '選択肢が4つでない');
  if (new Set(c.map(x => x.trim().toLowerCase())).size !== 4) E(id, '選択肢が重複');
  const L = c.map(x => x.length), mx = Math.max(...L.slice(1));
  if (L[0] > mx * 1.35 && L[0] - mx > 8) Wn(id, `正解だけ長い（${L[0]}字 / ほか最大${mx}字）`);
}
const count = {};
for (const g of ['g2', 'p1']) for (const s of ['vocab', 'idiom', 'grammar', 'reading', 'writing', 'listening']) {
  const f = path.join(root, 'data', g, s + '.json');
  if (!fs.existsSync(f)) { E(f, 'ファイルがない'); continue; }
  let j; try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { E(f, 'JSONとして読めない ' + e.message); continue; }
  if (j.subject !== s || j.grade !== g) E(f, 'subject/grade が違う');
  let nq = 0;
  for (const u of j.items) {
    const id = u.id || '(idなし)';
    if (ids.has(id)) E(id, 'id の重複'); ids.add(id);
    const pre = { vocab: 'v', idiom: 'i', grammar: 'g', reading: 'r', writing: 'w', listening: 'l' }[s];
    if (!id.startsWith(`${g}-${pre}-`)) E(id, 'id の形が違う');
    if (s === 'vocab' || s === 'idiom' || (s === 'grammar' && u.type === 'blank')) {
      if (!/_{3,}/.test(u.q)) E(id, '空所 ___ がない');
      choices(id, u.c); if (!u.tr || !u.exp) E(id, '訳か解説がない'); nq++;
    } else if (s === 'grammar') {
      if (u.type !== 'order') E(id, 'type が blank/order でない');
      if (!/\[\s*\]/.test(u.q)) E(id, '[ ] がない');
      if (!Array.isArray(u.parts) || u.parts.length < 3) E(id, 'parts が少ない');
      if (new Set(u.parts).size !== u.parts.length) Wn(id, 'parts に同じ語句がある'); nq++;
    } else if (s === 'reading') {
      if (!['cloze', 'mc'].includes(u.type)) E(id, 'type');
      if (u.kind === 'email' && !u.mail) E(id, 'mail がない');
      const text = u.p.join(' '), marks = (text.match(/\[\[(\d+)\]\]/g) || []).length;
      if (u.type === 'cloze' && marks !== u.qs.length) E(id, `空所の数 ${marks} と設問の数 ${u.qs.length} が違う`);
      if (u.type === 'mc' && marks) E(id, '内容一致に空所がある');
      if (!Array.isArray(u.tr) || u.tr.length !== u.p.length) Wn(id, '全訳の段落数が本文と違う');
      u.qs.forEach((q, i) => { choices(id + '#' + (i + 1), q.c); if (u.type === 'mc' && !q.q) E(id, '設問文がない'); if (!q.exp) Wn(id + '#' + (i + 1), '解説がない'); });
      nq += u.qs.length; console.log('　', id, u.type, u.kind, W(text.replace(/\[\[\d+\]\]/g, 'x')) + '語', u.qs.length + '問');
    } else if (s === 'writing') {
      const [a, b] = RANGE[g][u.type], n = W(u.model.join(' '));
      if (n < a || n > b) E(id, `模範解答 ${n}語（目安 ${a}〜${b}）`);
      if (u.type === 'opinion' && (!u.topic || !u.points || u.points.length < (g === 'p1' ? 4 : 3))) E(id, 'topic/points');
      if (u.type === 'summary' && (!u.text || !u.keys)) E(id, 'text/keys');
      if (!u.phrases || !u.phrases.length) E(id, 'phrases がない'); nq++;
    } else if (s === 'listening') {
      if (![1, 2, 3].includes(u.part)) E(id, 'part');
      if (u.part === 3 && !u.situation) E(id, 'situation がない');
      if (!u.lines.every(l => ['W', 'M', 'N'].includes(l[0]))) E(id, '話し手が W/M/N でない');
      u.qs.forEach((q, i) => { choices(id + '#' + (i + 1), q.c); if (!q.q) E(id, '設問文がない'); });
      if (!u.tr) E(id, '訳がない'); nq += u.qs.length;
    }
  }
  count[g + '/' + s] = nq;
}
console.log('\n問題数', count);
console.log(`誤り ${err} 件、注意 ${warn} 件`);
process.exit(err ? 1 : 0);
