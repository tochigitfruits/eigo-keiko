'use strict';
/* 英語ドリームマスター　本体（ビルド不要。問題は data/<級>/<科目>.json） */
const VER = '0.2.0';
const KEY = 'eigo-keiko-v1';

/* ---------- 小道具 ---------- */
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const dayNum = (d = new Date()) => Math.floor((d.getTime() - d.getTimezoneOffset() * 6e4) / 864e5);
const today = () => dayNum();
const dstr = n => new Date(n * 864e5).toISOString().slice(0, 10);
const mmss = s => { s = Math.max(0, Math.round(s)); return (s / 60 | 0) + ':' + String(s % 60).padStart(2, '0'); };
const pct = (k, n) => n ? Math.round(k / n * 100) : 0;
const words = t => (String(t).match(/[A-Za-z0-9]+(?:['’\-][A-Za-z0-9]+)*/g) || []).length;
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- 級と科目 ---------- */
const GRADES = {
  g2: {
    name: '2級', cefr: 'B1', desc: '社会性のある話題の英文を読み、聞き、意見と要約を書く。語彙の目安は CEFR B1。',
    write: { opinion: [80, 100], summary: [45, 55] }, wmin: { opinion: 20, summary: 15 },
    mock: { rw: 85, s1: [['vocab', 10], ['idiom', 5], ['grammar', 2]], cloze: 2, mc: [{ kind: 'email', q: 3 }, { kind: 'article', q: 5 }], listen: [{ part: 1, n: 15 }, { part: 2, n: 15 }] }
  },
  p1: {
    name: '準1級', cefr: 'B2', desc: '社会的な話題の論説を読み、聞き、論理的に意見と要約を書く。語彙の目安は CEFR B2。',
    write: { opinion: [120, 150], summary: [60, 70] }, wmin: { opinion: 25, summary: 20 },
    mock: { rw: 90, s1: [['vocab', 15], ['idiom', 3]], cloze: 2, mc: [{ q: 3 }, { q: 4 }], listen: [{ part: 1, n: 12 }, { part: 2, n: 6 }, { part: 3, n: 5 }] }
  }
};
const SUBJ = [
  { k: 'vocab', t: '語彙', d: '短文の空所補充（4択）', unit: '問' },
  { k: 'idiom', t: '熟語・句動詞', d: '短文の空所補充（4択）', unit: '問' },
  { k: 'grammar', t: '文法・語法', d: '空所補充と並べ替え', unit: '問' },
  { k: 'reading', t: '長文', d: '空所補充型と内容一致型。本文を見ながら一問ずつ', unit: '本' },
  { k: 'writing', t: '英作文', d: '意見論述と要約。模範解答と自己点検', unit: '題' },
  { k: 'listening', t: 'リスニング', d: '会話と説明文。台本つき', unit: '問' }
];
const SUBJ_T = Object.fromEntries(SUBJ.map(s => [s.k, s.t]));
const SESSION_LEN = 10;
const PART_T = { 1: '第1部　会話', 2: '第2部　説明文', 3: '第3部　Real-Life' };

/* ---------- 記録（端末内） ---------- */
let S = { v: 1, grade: null, items: {}, days: {}, writings: {}, drafts: {}, mocks: [], set: { rate: 0.95, replay: 'free' } };
let saveOK = true;
try { const r = localStorage.getItem(KEY); if (r) { const o = JSON.parse(r); S = Object.assign(S, o); S.set = Object.assign({ rate: 0.95, replay: 'free' }, o.set || {}); } } catch (e) { saveOK = false; }
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); saveOK = true; } catch (e) { saveOK = false; } }

/* 復習の間隔：間違えたら翌日 → 3日後 → 7日後。7日後に正解したら復習を終える */
const STEP_DAYS = { 1: 1, 2: 3, 3: 7 };
function grade(qid, ok, tag) {
  const t = today();
  const it = S.items[qid] || (S.items[qid] = { n: 0, k: 0, st: 0 });
  it.n++; it.l = t; if (tag) it.t = tag;
  if (!ok) { it.st = 1; it.d = t + 1; }
  else {
    it.k++;
    if (it.st >= 1 && it.d <= t) {
      if (it.st >= 3) { it.st = 0; delete it.d; }
      else { it.st++; it.d = t + STEP_DAYS[it.st]; }
    }
  }
  const ds = dstr(t), day = S.days[ds] || (S.days[ds] = { n: 0, k: 0 });
  day.n++; if (ok) day.k++;
  save();
}
const isDue = qid => { const it = S.items[qid]; return !!(it && it.st >= 1 && it.d <= today()); };
const seen = qid => !!S.items[qid];

/* ---------- 問題データ ---------- */
const DATA = {};
async function load(g, s) {
  const k = g + '/' + s;
  if (DATA[k]) return DATA[k];
  const r = await fetch(`data/${k}.json`);
  if (!r.ok) throw new Error(`data/${k}.json を読み込めません（${r.status}）`);
  const j = await r.json();
  return (DATA[k] = j.items || []);
}
const loadAll = g => Promise.all(SUBJ.map(s => load(g, s.k)));
const qidsOf = (s, u) => (s === 'reading' || s === 'listening') ? u.qs.map((_, i) => u.id + '#' + (i + 1)) : [u.id];
const tagOf = (s, u, i) => {
  if (s === 'reading') return u.type === 'cloze' ? '長文の空所補充' : (u.kind === 'email' ? '内容一致（Eメール）' : '内容一致（説明文）');
  if (s === 'listening') return PART_T[u.part].replace('　', ' ');
  return u.tag || u.pos || '';
};

function subjectInfo(g, s) {
  const items = DATA[g + '/' + s] || [];
  const all = items.flatMap(u => qidsOf(s, u));
  const due = all.filter(isDue).length;
  let n = 0, k = 0; all.forEach(q => { const it = S.items[q]; if (it) { n += it.n; k += it.k; } });
  if (s === 'writing') {
    const done = items.filter(u => (S.writings[u.id] || []).length).length;
    return { total: items.length, done, fresh: items.length - done };
  }
  if (s === 'reading') {
    const dueU = items.filter(u => qidsOf(s, u).some(isDue)).length;
    const fresh = items.filter(u => !qidsOf(s, u).some(seen)).length;
    return { total: items.length, due: dueU, fresh, n, k, qs: all.length };
  }
  return { total: all.length, due, fresh: all.filter(q => !seen(q)).length, n, k };
}

/* 一回分の出題を選ぶ：復習 → 新しい問題 → 正答率の低い問題 */
function planUnits(g, s) {
  const items = DATA[g + '/' + s] || [];
  const t = today();
  const firstDue = u => Math.min(...qidsOf(s, u).map(q => isDue(q) ? S.items[q].d : Infinity));
  const due = items.filter(u => qidsOf(s, u).some(isDue)).sort((a, b) => firstDue(a) - firstDue(b));
  const fresh = items.filter(u => !qidsOf(s, u).some(seen));
  const acc = u => { let n = 0, k = 0; qidsOf(s, u).forEach(q => { const it = S.items[q]; if (it) { n += it.n; k += it.k; } }); return n ? k / n : 1; };
  const rest = shuffle(items.filter(u => !due.includes(u) && !fresh.includes(u))).sort((a, b) => acc(a) - acc(b));
  const order = [...due, ...fresh, ...rest];
  const out = []; let cnt = 0;
  for (const u of order) { if (cnt >= SESSION_LEN) break; out.push(u); cnt += qidsOf(s, u).length; }
  return { units: out, nDue: due.length, t };
}

/* ---------- 画面の切り替え ---------- */
const view = document.getElementById('view'), dlg = document.getElementById('dlg');
let stack = [{ name: 'home' }];
const cur = () => stack[stack.length - 1];
const HOOK = { leave: null };
function go(name, arg) { stack.push({ name, arg }); render(true); }
function back() { if (stack.length > 1) stack.pop(); render(true); }
function home() { stack = [{ name: 'home' }]; render(true); }
function render(focus) {
  if (HOOK.leave) { const f = HOOK.leave; HOOK.leave = null; try { f(); } catch (e) { } }
  stopAudio();
  document.getElementById('gradeLabel').textContent = S.grade ? GRADES[S.grade].name : '';
  const v = cur();
  try { view.innerHTML = VIEWS[v.name](v.arg); }
  catch (e) { view.innerHTML = `<p class="warn">画面を開けませんでした。${esc(e.message)}</p><p><button class="btn" data-act="home">はじめの画面へ</button></p>`; console.error(e); }
  if (focus) { window.scrollTo(0, 0); view.focus({ preventScroll: true }); }
  if (AFTER[v.name]) AFTER[v.name](v.arg);
}
const AFTER = {};
function toast(msg) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = msg; document.body.appendChild(d); setTimeout(() => d.remove(), 2600); }
function openDlg(html) { dlg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`; dlg.hidden = false; const b = dlg.querySelector('button'); if (b) b.focus(); }
function closeDlg() { dlg.hidden = true; dlg.innerHTML = ''; }
dlg.addEventListener('click', e => { if (e.target === dlg) closeDlg(); });
function confirmDlg(title, body, okLabel, onOk) {
  openDlg(`<h2>${title}</h2><p class="note">${body}</p><div class="row" style="margin-top:14px"><button class="btn quiet" data-act="dlg-close">やめる</button><button class="btn pri" data-act="dlg-ok">${okLabel}</button></div>`);
  DLG_OK = onOk;
}
let DLG_OK = null;

/* 文の表示：___ は空所、改行は行替え、[[n]] は長文の空所 */
function stemHtml(q, fill) {
  return esc(q).split('\n').map(l => `<span class="sp">${l.replace(/_{3,}/g, () => `<span class="blank${fill ? ' fill' : ''}">${fill ? esc(fill) : '&nbsp;'}</span>`)}</span>`).join('');
}

/* ---------- 画面 ---------- */
const VIEWS = {
  grades() {
    return `<p class="lead ja">級を選んでください</p><p class="note">あとから右上の「設定」でいつでも変えられます。記録は級ごとに分けて残ります。</p>
    <div class="grades">${Object.entries(GRADES).map(([k, g]) => `<button class="grade" data-act="set-grade" data-g="${k}"><b>英検 ${g.name}</b><small>${g.desc}</small></button>`).join('')}</div>`;
  },
  home() {
    if (!S.grade) return VIEWS.grades();
    const g = S.grade, G = GRADES[g];
    if (!SUBJ.every(s => DATA[g + '/' + s.k])) {
      loadAll(g).then(() => { if (cur().name === 'home') render(false); }).catch(e => { view.innerHTML = `<p class="warn">問題を読み込めませんでした。電波のある所で開き直してください。</p><p class="note">${esc(e.message)}</p>`; });
      return `<p class="note">問題を読み込んでいます…</p>`;
    }
    const streak = (() => { let c = 0, d = today(); if (!S.days[dstr(d)]) d--; while (S.days[dstr(d)]) { c++; d--; } return c; })();
    const td = S.days[dstr(today())];
    const rows = SUBJ.map((s, i) => {
      const f = subjectInfo(g, s.k);
      let sub;
      if (s.k === 'writing') sub = `書いた題 ${f.done} / ${f.total}`;
      else if (s.k === 'reading') sub = `${f.due ? `<span class="due">復習 ${f.due}本</span>　` : ''}まだ読んでいない ${f.fresh}本 / ${f.total}本${f.n ? `　正答率 ${pct(f.k, f.n)}%` : ''}`;
      else sub = `${f.due ? `<span class="due">復習 ${f.due}</span>　` : ''}新しい問題 ${f.fresh} / ${f.total}${f.n ? `　正答率 ${pct(f.k, f.n)}%` : ''}`;
      const act = (s.k === 'reading' || s.k === 'writing') ? 'list' : 'start';
      return `<li><button class="item" data-act="${act}" data-s="${s.k}"><span class="no">${i + 1}</span><span class="t"><b>${s.t}</b><small>${s.d}</small><small>${sub}</small></span><span class="go">${act === 'list' ? '選ぶ' : '始める'}</span></button></li>`;
    }).join('');
    return `<p class="lead ja">英検 ${G.name}　今日の稽古</p>
    <p class="note">科目を一つ選んで始めます。一回 ${SESSION_LEN} 問で、一問ずつ答え合わせをします。${td ? `今日は ${td.n} 問、正答率 ${pct(td.k, td.n)}%。` : ''}${streak > 1 ? `${streak}日つづいています。` : ''}</p>
    <ul class="list" style="margin-top:10px">${rows}</ul>
    <h2 class="sec">模試<small>本番と同じ問題数・制限時間</small></h2>
    <ul class="list"><li><button class="item" data-act="mock-intro"><span class="t"><b>通しで解く</b><small>筆記 ${G.mock.rw}分（英作文2題を含む）のあと、リスニング。答え合わせは最後にまとめて</small></span><span class="go">始める</span></button></li></ul>
    <h2 class="sec">遊びながら覚える<small>正答率や復習の予定には数えない</small></h2>
    <ul class="list"><li><button class="item" data-act="pz-intro" data-k="match"><span class="t"><b>ことば合わせ</b><small>英語と意味を組にしていく。${MATCH_N}組×${MATCH_BOARDS}面のタイムを計る</small></span><span class="go">選ぶ</span></button></li>
    <li><button class="item" data-act="pz-intro" data-k="spell"><span class="t"><b>つづり組み立て</b><small>意味と例文を手がかりに、ばらばらの文字から単語を組み立てる。1回${SPELL_N}語</small></span><span class="go">選ぶ</span></button></li></ul>
    <p class="note" style="margin-top:14px">間違えた問題は翌日、3日後、7日後にもう一度出ます。7日後にも正解できたら復習を終えます。</p>
    ${saveOK ? '' : '<p class="warn" role="alert">このブラウザでは記録を保存できません。閉じると進み具合が消えます。</p>'}
    <p style="margin-top:20px"><button class="back" data-act="grade-pick">級を変える（いま ${G.name}）</button></p>`;
  },

  /* 長文・英作文の一覧 */
  list(s) {
    const g = S.grade, items = DATA[g + '/' + s] || [], st = SUBJ.find(x => x.k === s);
    const plan = planUnits(g, s);
    const nextU = plan.units[0];
    let groups;
    if (s === 'reading') groups = [['長文の空所補充', items.filter(u => u.type === 'cloze')], ['内容一致（Eメール）', items.filter(u => u.type === 'mc' && u.kind === 'email')], ['内容一致（説明文）', items.filter(u => u.type === 'mc' && u.kind !== 'email')]];
    else groups = [['意見論述', items.filter(u => u.type === 'opinion')], ['要約', items.filter(u => u.type === 'summary')]];
    const li = u => {
      let st2;
      if (s === 'reading') { const qs = qidsOf(s, u), dn = qs.filter(isDue).length, sn = qs.filter(seen); const k = sn.reduce((a, q) => a + (S.items[q].k ? 1 : 0), 0); st2 = dn ? `<span class="due">復習あり</span>` : sn.length ? `読んだ` : `まだ`; }
      else { const w = S.writings[u.id] || []; st2 = w.length ? `書いた ${w.length}回` : (S.drafts[u.id] ? '書きかけ' : 'まだ'); }
      const title = s === 'reading' ? u.title : (u.type === 'opinion' ? u.topic : u.title);
      const sub = s === 'reading' ? `${u.qs.length}問・目安 ${u.min}分` : `${GRADES[g].write[u.type].join('〜')}語・目安 ${GRADES[g].wmin[u.type]}分`;
      return `<li><button class="item" data-act="open-unit" data-s="${s}" data-id="${u.id}"><span class="t"><b class="en">${esc(title)}</b><small>${sub}</small></span><span class="n">${st2}</span></button></li>`;
    };
    return `${backBtn()}<p class="lead ja">${st.t}</p><p class="note">${s === 'reading' ? '本文は画面の上に出したまま、設問を一つずつ解きます。間違えた設問がある長文は、翌日・3日後・7日後にもう一度出ます。' : '採点はしません。書き終えたら、模範解答・使える表現と見比べ、自己点検の項目で見直します。'}</p>
    ${nextU ? `<p style="margin-top:12px"><button class="btn pri big" data-act="open-unit" data-s="${s}" data-id="${nextU.id}">${plan.nDue && s === 'reading' ? '復習の長文から始める' : '次の一' + (s === 'reading' ? '本' : '題') + 'を始める'}</button></p>` : ''}
    ${groups.filter(([, a]) => a.length).map(([t, a]) => `<h2 class="sec">${t}<small>${a.length}${st.unit}</small></h2><ul class="list">${a.map(li).join('')}</ul>`).join('')}`;
  },

  /* 一問一答（語彙・熟語・文法・リスニング） */
  quiz() {
    const q = SES.queue[SES.i];
    const head = `<div class="qbar"><span>${SUBJ_T[SES.s]}　${SES.i + 1} / ${SES.queue.length}</span><button class="back" data-act="quit">やめる</button></div>`;
    if (q.kind === 'listen') return head + listenHtml(q);
    if (q.kind === 'order') return head + orderHtml(q);
    return head + `<p class="qhead">${esc(q.head)}</p><div class="stem" id="stem">${stemHtml(q.stem)}</div>
      <div class="choices" id="choices">${q.choices.map((c, i) => `<button class="choice" data-act="pick" data-i="${i}"><kbd>${i + 1}</kbd><span>${esc(c.t)}</span></button>`).join('')}</div>
      <div id="after"></div>`;
  },
  result() {
    const r = SES.results, ok = r.filter(x => x.ok).length;
    return `<p class="lead ja">${SUBJ_T[SES.s]}　稽古のまとめ</p><p class="score">${ok}<small>/ ${r.length} 問 正解</small></p>
    ${r.some(x => !x.ok) ? `<p class="note">間違えた ${r.filter(x => !x.ok).length} 問は、明日もう一度出ます。</p>` : '<p class="note">全問正解です。</p>'}
    <ul class="res" style="margin-top:12px">${r.map(x => `<li><span class="m ${x.ok ? 'ok' : 'ng'}">${x.ok ? '正解' : '誤り'}</span><span><span class="en">${esc(x.label)}</span><small>${esc(x.sub || '')}</small></span></li>`).join('')}</ul>
    <div class="stack" style="margin-top:20px"><button class="btn pri big" data-act="start" data-s="${SES.s}">続けてもう一回</button><button class="btn quiet" data-act="home">はじめの画面へ</button></div>`;
  },

  reading(id) { return readingHtml(id); },
  writing(id) { return writingHtml(id); },
  records() { return recordsHtml(); },
  mockIntro() { return mockIntroHtml(); },
  mock() { return mockHtml(); },
  mockResult() { return mockResultHtml(); }
};
const backBtn = (t) => `<p><button class="back" data-act="back">${t || '戻る'}</button></p>`;

/* ---------- 一問一答の進行 ---------- */
let SES = null;
function buildQuestion(g, s, u) {
  if (s === 'listening') return u.qs.map((qq, i) => ({ kind: 'listen', s, g, u, qi: i, qid: u.id + '#' + (i + 1), tag: tagOf(s, u), choices: shuffle(qq.c.map((t, j) => ({ t, ok: j === 0 }))) }));
  if (u.type === 'order') return [{ kind: 'order', s, g, u, qid: u.id, tag: u.tag, tiles: shuffle(u.parts.map((t, j) => ({ t, j }))) }];
  const head = s === 'vocab' ? '（　）に入れるのに最も適切なものを選びなさい。' : s === 'idiom' ? '（　）に入れるのに最も適切な語句を選びなさい。' : '（　）に入れるのに最も適切なものを選びなさい。';
  return [{ kind: 'choice', s, g, u, qid: u.id, tag: tagOf(s, u), head, stem: u.q, choices: shuffle(u.c.map((t, j) => ({ t, ok: j === 0 }))) }];
}
async function startSession(s) {
  const g = S.grade; await load(g, s);
  const p = planUnits(g, s);
  if (!p.units.length) { toast('この科目の問題がありません'); return; }
  SES = { g, s, queue: p.units.flatMap(u => buildQuestion(g, s, u)), i: 0, results: [], answered: false };
  stack = [{ name: 'home' }, { name: 'quiz' }]; render(true);
}
function expHtml(q, ok) {
  const u = q.u, right = q.kind === 'order' ? u.parts.join(' ') : q.choices.find(c => c.ok).t;
  return `<p class="verdict ${ok ? 'ok' : 'ng'}" role="status">${ok ? '正解' : '不正解'}</p>
   <div class="exp">${q.kind === 'order' ? `<p class="en">${esc(u.q.replace(/\[\s*\]/, right))}</p>` : ''}${u.tr ? `<p class="tr">${esc(u.tr)}</p>` : ''}${u.exp ? `<p>${esc(u.exp)}</p>` : ''}</div>`;
}
function nextBtn() { return `<div class="qfoot"><button class="btn pri big" data-act="next">${SES.i + 1 < SES.queue.length ? '次の問題へ' : '結果を見る'}</button></div>`; }
function answerChoice(i) {
  if (SES.answered) return;
  const q = SES.queue[SES.i], c = q.choices[i], ok = !!c.ok;
  SES.answered = true;
  grade(q.qid, ok, q.tag);
  SES.results.push({ ok, label: q.kind === 'listen' ? (q.u.qs[q.qi].q || q.u.qs[q.qi].c[0]) : q.u.w || q.choices.find(x => x.ok).t, sub: q.kind === 'listen' ? PART_T[q.u.part] : q.u.ja || q.tag });
  view.querySelectorAll('.choice').forEach((b, j) => { b.disabled = true; if (q.choices[j].ok) b.classList.add('ok'); else if (j === i) b.classList.add('ng'); });
  if (q.kind === 'choice') document.getElementById('stem').innerHTML = stemHtml(q.stem, q.choices.find(x => x.ok).t);
  const after = document.getElementById('after');
  after.innerHTML = (q.kind === 'listen' ? listenAfter(q, ok) : expHtml(q, ok)) + nextBtn();
  after.querySelector('.verdict').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function nextQ() {
  stopAudio();
  if (SES.i + 1 < SES.queue.length) { SES.i++; SES.answered = false; render(true); }
  else { stack = [{ name: 'home' }, { name: 'result' }]; render(true); }
}

/* 並べ替え */
function orderHtml(q) {
  const u = q.u, placed = q.placed || (q.placed = []);
  const stem = esc(u.q).replace(/\[\s*\]/, '<span class="blank" style="min-width:7em">&nbsp;</span>').split('\n').map(l => `<span class="sp">${l}</span>`).join('');
  return `<p class="qhead">下の語句をすべて使い、正しい順に並べて（　）に入れ、文を完成させなさい。</p>
  <div class="stem">${stem}</div>
  <div class="slots" id="slots">${placed.length ? placed.map((ti, k) => `<button class="tile" data-act="unplace" data-k="${k}">${esc(q.tiles[ti].t)}</button>`).join('') : '<span class="ph">下の語句を順にタップ</span>'}</div>
  <div class="tiles">${q.tiles.map((t, i) => `<button class="tile" data-act="place" data-i="${i}"${placed.includes(i) ? ' disabled' : ''}>${esc(t.t)}</button>`).join('')}</div>
  <div class="row" style="margin-top:14px"><button class="btn quiet" data-act="order-clear">やり直す</button><button class="btn pri" data-act="order-check"${placed.length === q.tiles.length ? '' : ' disabled'}>答え合わせ</button></div>
  <div id="after"></div>`;
}
function orderCheck() {
  const q = SES.queue[SES.i]; if (SES.answered) return;
  const got = q.placed.map(i => q.tiles[i].t).join(' ');
  const alts = [q.u.parts, ...(q.u.alt || [])].map(a => a.join(' '));
  const ok = alts.includes(got);
  SES.answered = true; grade(q.qid, ok, q.tag);
  SES.results.push({ ok, label: q.u.parts.join(' '), sub: q.tag });
  view.querySelectorAll('.tile,.row .btn').forEach(b => b.disabled = true);
  const after = document.getElementById('after');
  after.innerHTML = (ok ? '' : `<p class="note" style="margin-top:12px">あなたの答え：<span class="en">${esc(got)}</span></p>`) + expHtml(q, ok) + nextBtn();
  after.querySelector('.verdict').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

/* ---------- 音声：音声ファイルがあればそれを、なければ端末の読み上げ ---------- */
const AUD = { el: null, probe: {}, token: 0 };
const TTS = { ok: typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined', v: null };
function audioUrl(g, u) { return u.audio || `audio/${g}/${u.id}.mp3`; }
async function hasAudio(url) {
  if (url in AUD.probe) return AUD.probe[url];
  let ok = false;
  try {
    if ('caches' in window) { const m = await caches.match(url); if (m) ok = true; }
    if (!ok && navigator.onLine !== false) {
      const r = await fetch(url, { method: 'HEAD', cache: 'no-store' });
      ok = r.ok && !/text\/html/.test(r.headers.get('content-type') || '');
    }
  } catch (e) { ok = false; }
  return (AUD.probe[url] = ok);
}
function voices() {
  if (TTS.v) return TTS.v;
  if (!TTS.ok) return null;
  const vs = speechSynthesis.getVoices().filter(v => /^en[-_]/i.test(v.lang));
  if (!vs.length) return null;
  const us = vs.filter(v => /en[-_]US/i.test(v.lang)), pool = us.length ? us : vs;
  const find = (names, from) => { for (const n of names) { const v = from.find(x => x.name.includes(n)); if (v) return v; } return null; };
  const F = ['Samantha', 'Allison', 'Ava', 'Susan', 'Zoe', 'Nicky', 'Aria', 'Jenny', 'Zira', 'Google US English', 'Female'];
  const M = ['Alex', 'Tom', 'Aaron', 'Evan', 'Nathan', 'Fred', 'Guy', 'David', 'Mark', 'Male', 'Daniel'];
  const w = find(F, pool) || pool[0];
  const m = find(M, pool.filter(v => v !== w)) || find(M, vs.filter(v => v !== w)) || null;
  const n = vs.find(v => v !== w && v !== m && /en[-_](GB|US)/i.test(v.lang)) || m || w;
  return (TTS.v = { W: { v: w, p: 1.05 }, M: m ? { v: m, p: 1 } : { v: w, p: 0.75 }, N: { v: n, p: n === w ? 0.92 : 1 } });
}
if (TTS.ok) try { speechSynthesis.onvoiceschanged = () => { TTS.v = null; }; } catch (e) { }
function say(text, who, tok) {
  return new Promise(res => {
    if (!TTS.ok || tok !== AUD.token) return res();
    const V = voices(), vv = V ? (V[who] || V.N) : null;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = vv && vv.v ? vv.v.lang : 'en-US'; if (vv && vv.v) u.voice = vv.v; u.pitch = vv ? vv.p : 1; u.rate = S.set.rate || 0.95;
    let done = false; const fin = () => { if (!done) { done = true; res(); } };
    u.onend = fin; u.onerror = fin;
    setTimeout(fin, (words(text) / 2.1 / (S.set.rate || 0.95) + 3) * 1000);
    speechSynthesis.speak(u);
  });
}
function stopAudio() {
  AUD.token++;
  if (TTS.ok) try { speechSynthesis.cancel(); } catch (e) { }
  if (AUD.el) try { AUD.el.pause(); } catch (e) { }
}
/* 放送を流す。what: 'all'（本文と全設問）/ 数字（本文と、その設問だけ）/ 'q'+数字（設問だけ） */
async function playItem(g, u, what, onState) {
  stopAudio(); const tok = ++AUD.token;
  const url = audioUrl(g, u);
  if (typeof what !== 'string' || what === 'all') {
    if (await hasAudio(url)) {
      if (tok !== AUD.token) return;
      onState && onState('play');
      await new Promise(res => { const el = AUD.el || (AUD.el = new Audio()); el.src = url; el.onended = res; el.onerror = res; el.play().catch(res); });
      onState && onState(tok === AUD.token ? 'end' : 'stop'); return;
    }
  }
  if (!TTS.ok) { onState && onState('nospeech'); return; }
  onState && onState('play');
  const qsToRead = what === 'all' ? u.qs.map((_, i) => i) : typeof what === 'number' ? [what] : [parseInt(String(what).slice(1))];
  if (!(typeof what === 'string' && what[0] === 'q')) {
    for (const [sp, tx] of u.lines) { if (tok !== AUD.token) return; await say(tx, sp === 'W' ? 'W' : sp === 'M' ? 'M' : 'N', tok); await sleep(350); }
    await sleep(500);
  }
  if (u.part !== 3) for (const i of qsToRead) {
    if (tok !== AUD.token) return;
    await say((u.qs.length > 1 ? `Question number ${i + 1}. ` : 'Question. ') + u.qs[i].q, 'N', tok); await sleep(300);
  }
  onState && onState(tok === AUD.token ? 'end' : 'stop');
}

/* リスニングの一問 */
function listenHtml(q) {
  const u = q.u, qq = u.qs[q.qi];
  const pre = u.part === 3 ? `<div class="situ"><span class="lab">Situation</span>${esc(u.situation)}</div><div class="situ"><span class="lab">Question</span>${esc(qq.q)}</div>` : '';
  const multi = u.qs.length > 1 ? `<p class="note">この放送には設問が ${u.qs.length} つあります（${q.qi + 1} つ目）。</p>` : '';
  return `<p class="qhead">${PART_T[u.part]}　放送を聞き、最も適切な答えを選びなさい。</p>${pre}${multi}
  <div class="play"><button class="btn pri" data-act="listen-play" id="playBtn">${q.played && S.set.replay === 'once' ? '放送は終わりました' : q.played ? 'もう一度聞く' : '放送を聞く'}</button><span class="st" id="playSt"></span></div>
  <div class="choices" id="choices">${q.choices.map((c, i) => `<button class="choice" data-act="pick" data-i="${i}"><kbd>${i + 1}</kbd><span>${esc(c.t)}</span></button>`).join('')}</div>
  <div id="after"></div>`;
}
function listenPlay() {
  const q = SES.queue[SES.i];
  if (q.played && S.set.replay === 'once' && !SES.answered) return;
  const b = document.getElementById('playBtn'), st = document.getElementById('playSt');
  const what = q.qi > 0 && !q.played ? 'q' + q.qi : q.qi;
  q.played = true;
  playItem(q.g, q.u, what, s => {
    if (!st || !st.isConnected) return;
    if (s === 'play') { st.textContent = '放送中…'; b.disabled = true; }
    else if (s === 'nospeech') { st.textContent = 'この端末では読み上げが使えません。答えたあと台本を読めます。'; }
    else { st.textContent = ''; b.disabled = S.set.replay === 'once' && !SES.answered; b.textContent = b.disabled ? '放送は終わりました' : 'もう一度聞く'; }
  });
}
function scriptHtml(u, withQ) {
  const who = { W: '女性', M: '男性', N: '' };
  return `<div class="script">${u.part === 3 ? '' : ''}${u.lines.map(([sp, tx]) => `<p>${who[sp] ? `<b>${who[sp]}</b>` : ''}${esc(tx)}</p>`).join('')}${withQ ? u.qs.map((x, i) => u.part === 3 ? '' : `<p><b>${u.qs.length > 1 ? 'Question ' + (i + 1) : 'Question'}</b>${esc(x.q)}</p>`).join('') : ''}</div>`;
}
function listenAfter(q, ok) {
  const u = q.u, qq = u.qs[q.qi];
  return `<p class="verdict ${ok ? 'ok' : 'ng'}" role="status">${ok ? '正解' : '不正解'}</p>
  <div class="exp">${qq.exp ? `<p>${esc(qq.exp)}</p>` : ''}</div>
  <details open><summary>台本</summary>${scriptHtml(u, true)}</details>
  <details><summary>訳</summary><p>${esc(u.tr)}</p>${qq.qtr ? `<p class="note">設問：${esc(qq.qtr)}</p>` : ''}</details>`;
}

/* ---------- 長文 ---------- */
let RS = null;
function passageHtml(u, curQ, R) {
  R = R === undefined ? RS : R;
  const head = u.kind === 'email' ? `<div class="mail">${[['From', u.mail.from], ['To', u.mail.to], ['Date', u.mail.date], ['Subject', u.mail.subject]].map(([a, b]) => `<div><span>${a}:</span>${esc(b)}</div>`).join('')}</div>` : `<p class="ptitle">${esc(u.title)}</p>`;
  const body = u.p.map(par => `<p>${esc(par).replace(/\[\[(\d+)\]\]/g, (m, n) => { n = +n; const cls = curQ === n - 1 ? ' now' : (R && R.ans[n - 1] != null ? ' done' : ''); return `<span class="cz${cls}" id="cz${n}">( ${R && R.ans[n - 1] != null && u.type === 'cloze' ? esc(u.qs[n - 1].c[0]) : n} )</span>`; })}</p>`).join('');
  return head + `<div class="passage${u.kind === 'email' ? ' mailbody' : ''}">${body}</div>`;
}
function openReading(id) {
  const u = DATA[S.grade + '/reading'].find(x => x.id === id);
  RS = { u, qi: 0, ans: [], choices: u.qs.map(q => shuffle(q.c.map((t, j) => ({ t, ok: j === 0 })))), start: Date.now(), size: '' };
  go('reading', id);
}
function readingHtml() {
  const u = RS.u, done = RS.qi >= u.qs.length;
  const tools = `<div class="ptools"><span id="rtime"></span><span><button data-act="psize" data-v="short">本文を小さく</button> <button data-act="psize" data-v="tall">大きく</button></span></div>`;
  const pass = `<div class="lpass ${RS.size}" id="lpass">${tools}${passageHtml(u, done ? -1 : RS.qi)}</div>`;
  const top = `<div class="qbar"><span>${u.type === 'cloze' ? '長文の空所補充' : u.kind === 'email' ? '内容一致（Eメール）' : '内容一致（説明文）'}　目安 ${u.min}分</span><button class="back" data-act="quit-reading">やめる</button></div>`;
  if (done) {
    const ok = RS.ans.filter(Boolean).length;
    return top + pass + `<p class="score">${ok}<small>/ ${u.qs.length} 問 正解　かかった時間 ${mmss((RS.end - RS.start) / 1000)}（目安 ${u.min}分）</small></p>
    ${RS.ans.some(x => !x) ? '<p class="note">間違えた設問があるので、この長文は明日もう一度出ます。</p>' : ''}
    <details><summary>全訳</summary><div class="trlist">${u.tr.map(t => `<p>${esc(t)}</p>`).join('')}</div></details>
    <details><summary>設問の解説</summary>${u.qs.map((q, i) => `<div class="exp"><p><b>${u.type === 'cloze' ? `( ${i + 1} )` : `問${i + 1}`}</b>　${RS.ans[i] ? '正解' : '不正解'}　<span class="en">${esc(q.c[0])}</span></p>${q.exp ? `<p>${esc(q.exp)}</p>` : ''}</div>`).join('')}</details>
    <div class="stack" style="margin-top:18px"><button class="btn pri big" data-act="list" data-s="reading">長文の一覧へ</button><button class="btn quiet" data-act="home">はじめの画面へ</button></div>`;
  }
  const q = u.qs[RS.qi], ch = RS.choices[RS.qi];
  const ask = u.type === 'cloze' ? `( ${RS.qi + 1} ) に入れるのに最も適切なものを選びなさい。` : `<span class="qtext">${esc(q.q)}</span>`;
  return top + pass + `<p class="qhead">設問 ${RS.qi + 1} / ${u.qs.length}</p><p>${ask}</p>
  <div class="choices" id="choices">${ch.map((c, i) => `<button class="choice" data-act="rpick" data-i="${i}"><kbd>${i + 1}</kbd><span>${esc(c.t)}</span></button>`).join('')}</div><div id="after"></div>`;
}
AFTER.reading = () => {
  const lp = document.getElementById('lpass'), cz = document.getElementById('cz' + (RS.qi + 1));
  if (lp && cz) lp.scrollTop = Math.max(0, cz.offsetTop - lp.offsetTop - lp.clientHeight / 3);
  const el = document.getElementById('rtime');
  const tick = () => { if (!el || !el.isConnected) return clearInterval(t); el.textContent = RS.end ? '' : '経過 ' + mmss((Date.now() - RS.start) / 1000) + ` / 目安 ${RS.u.min}:00`; };
  const t = setInterval(tick, 1000); tick();
  HOOK.leave = () => clearInterval(t);
};
function readingPick(i) {
  if (RS.ans[RS.qi] != null) return;
  const u = RS.u, ch = RS.choices[RS.qi], ok = !!ch[i].ok;
  RS.ans[RS.qi] = ok; grade(u.id + '#' + (RS.qi + 1), ok, tagOf('reading', u));
  view.querySelectorAll('#choices .choice').forEach((b, j) => { b.disabled = true; if (ch[j].ok) b.classList.add('ok'); else if (j === i) b.classList.add('ng'); });
  const q = u.qs[RS.qi], last = RS.qi + 1 >= u.qs.length;
  if (u.type === 'cloze') { const cz = document.getElementById('cz' + (RS.qi + 1)); if (cz) { cz.textContent = `( ${q.c[0]} )`; cz.classList.add('done'); } }
  document.getElementById('after').innerHTML = `<p class="verdict ${ok ? 'ok' : 'ng'}" role="status">${ok ? '正解' : '不正解'}</p><div class="exp">${q.exp ? `<p>${esc(q.exp)}</p>` : ''}</div>
  <div class="qfoot"><button class="btn pri big" data-act="rnext">${last ? '結果と全訳を見る' : '次の設問へ'}</button></div>`;
  document.querySelector('#after .verdict').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

/* ---------- 英作文 ---------- */
let WS = null;
const CHECKS = {
  opinion: g => [
    '最初の文で、自分の立場（賛成か反対か、など）をはっきり示した',
    g === 'p1' ? '示された POINTS のうち2つを使って、理由を2つ書いた' : '理由を2つ書き、それぞれに説明や具体例をつけた',
    g === 'p1' ? '序論・本論・結論の3つに分けて書いた' : '最後に、もう一度自分の立場をまとめた',
    '理由どうしをつなぐ語（First / Second / In addition など）を使った',
    '同じ語や言い回しのくり返しを避けた',
    '時制、主語と動詞の一致、冠詞、名詞の単数・複数を見直した',
    '語数が目安の範囲に入っている'
  ],
  summary: () => [
    '本文にない情報や、自分の意見を入れていない',
    '本文の文をそのまま写さず、自分の言葉で言い換えた',
    '具体例はまとめて、一般的な言い方にした',
    '要点どうしのつながり（しかし・その結果 など）が分かるように書いた',
    '時制、主語と動詞の一致、冠詞、つづりを見直した',
    '語数が目安の範囲に入っている'
  ]
};
function openWriting(id) {
  const u = DATA[S.grade + '/writing'].find(x => x.id === id);
  const d = S.drafts[id] || {};
  WS = { u, memo: d.memo || '', text: d.text || '', done: false, start: Date.now(), checks: [] };
  go('writing', id);
}
function writingPrompt(u, g) {
  const [a, b] = GRADES[g].write[u.type];
  if (u.type === 'opinion') {
    const ins = g === 'p1'
      ? `次の TOPIC について、自分の意見を英語で書きなさい。下の POINTS から2つを選び、理由として使うこと。序論・本論・結論の形で書く。語数の目安は ${a}〜${b} 語。`
      : `次の TOPIC について、自分の意見とその理由を2つ、英語で書きなさい。POINTS は理由を考えるときの手がかりで、ほかの観点を使ってもよい。語数の目安は ${a}〜${b} 語。`;
    return `<p class="note">${ins}</p><div class="topic" style="margin-top:8px"><span class="lab">TOPIC</span>${esc(u.topic)}<span class="lab" style="margin-top:8px">POINTS</span><ul class="points">${u.points.map(p => `<li>${esc(p)}</li>`).join('')}</ul></div>`;
  }
  return `<p class="note">次の英文を読み、その内容を英語で要約しなさい。できるだけ自分の言葉で書くこと。語数の目安は ${a}〜${b} 語。</p><div class="topic" style="margin-top:8px"><span class="lab">${esc(u.title)}</span>${u.text.map(p => `<p style="margin-top:6px">${esc(p)}</p>`).join('')}</div>`;
}
function writingHtml() {
  const u = WS.u, g = S.grade, [a, b] = GRADES[g].write[u.type];
  const top = `<div class="qbar"><span>${u.type === 'opinion' ? '英作文　意見論述' : '英作文　要約'}　目安 ${GRADES[g].wmin[u.type]}分</span><button class="back" data-act="back">一覧へ</button></div>`;
  if (!WS.done) {
    return top + writingPrompt(u, g) + `
    <p class="note" style="margin-top:16px">構成メモ（日本語でもよい。答案には数えません）</p>
    <textarea class="memo" id="wmemo" rows="3" placeholder="${u.type === 'opinion' ? '立場／理由1／理由2／まとめ' : '要点1／要点2／要点3'}">${esc(WS.memo)}</textarea>
    <p class="note" style="margin-top:12px">答案</p>
    <textarea id="wtext" rows="10" autocapitalize="sentences" spellcheck="false" lang="en">${esc(WS.text)}</textarea>
    <div class="wc"><span id="wtime"></span><span>語数 <b id="wcount">0</b>（目安 ${a}〜${b}）</span></div>
    <div class="qfoot"><button class="btn pri big" data-act="w-done">書き終えた（模範解答と見比べる）</button></div>`;
  }
  const n = words(WS.text), inR = n >= a && n <= b;
  const checks = [...(u.type === 'summary' ? (u.keys || []).map(k => '要点を入れた：' + k) : []), ...CHECKS[u.type](g)];
  return top + `<details><summary>問題をもう一度見る</summary>${writingPrompt(u, g)}</details>
  <h2 class="sec">あなたの答案<small>${n}語（目安 ${a}〜${b}語${inR ? '' : '、範囲外'}）</small></h2>
  <div class="model" style="border-left-color:var(--line)">${WS.text.trim() ? WS.text.trim().split(/\n+/).map(p => `<p>${esc(p)}</p>`).join('') : '<p class="note">（何も書いていません）</p>'}</div>
  <h2 class="sec">模範解答<small>${words(u.model.join(' '))}語</small></h2>
  <div class="model">${u.model.map(p => `<p>${esc(p)}</p>`).join('')}</div>
  ${u.modelTr ? `<details><summary>模範解答の訳</summary><p>${esc(u.modelTr)}</p></details>` : ''}
  ${u.outline ? `<h2 class="sec">構成</h2><ol style="margin:6px 0 0;padding-left:1.4em">${u.outline.map(o => `<li>${esc(o)}</li>`).join('')}</ol>` : ''}
  <h2 class="sec">使える表現</h2><ul class="phr">${u.phrases.map(p => `<li><b>${esc(p.en)}</b><small>${esc(p.ja)}</small></li>`).join('')}</ul>
  <h2 class="sec">自己点検<small>英検の観点は 内容・構成・語彙・文法 の4つ</small></h2>
  <ul class="checks">${checks.map((c, i) => `<li><label><input type="checkbox" data-ck="${i}"${WS.checks[i] ? ' checked' : ''}><span>${esc(c)}</span></label></li>`).join('')}</ul>
  <div class="stack" style="margin-top:18px"><button class="btn pri big" data-act="w-save">点検を終えて記録する</button><button class="btn quiet" data-act="w-retry">書き直す</button></div>`;
}
AFTER.writing = () => {
  const ta = document.getElementById('wtext'), memo = document.getElementById('wmemo');
  if (!ta) return;
  const [a, b] = GRADES[S.grade].write[WS.u.type];
  const upd = () => { const n = words(ta.value), el = document.getElementById('wcount'); el.textContent = n; el.className = n >= a && n <= b ? 'in' : n > b ? 'out' : ''; WS.text = ta.value; WS.memo = memo.value; S.drafts[WS.u.id] = { text: WS.text, memo: WS.memo }; save(); };
  ta.addEventListener('input', upd); memo.addEventListener('input', upd); upd();
  const el = document.getElementById('wtime'), m = GRADES[S.grade].wmin[WS.u.type];
  const tick = () => { if (!el.isConnected) return clearInterval(t); el.textContent = '経過 ' + mmss((Date.now() - WS.start) / 1000) + ` / 目安 ${m}:00`; };
  const t = setInterval(tick, 1000); tick(); HOOK.leave = () => clearInterval(t);
};

/* ---------- 記録 ---------- */
function recordsHtml() {
  const g = S.grade;
  if (!g) return VIEWS.grades();
  const rows = SUBJ.filter(s => s.k !== 'writing').map(s => {
    const pre = g + '-' + s.k[0];
    const its = Object.entries(S.items).filter(([q]) => q.startsWith(g + '-' + ({ vocab: 'v', idiom: 'i', grammar: 'g', reading: 'r', listening: 'l' })[s.k] + '-'));
    let n = 0, k = 0, due = 0; its.forEach(([q, it]) => { n += it.n; k += it.k; if (isDue(q)) due++; });
    const tags = {}; its.forEach(([, it]) => { if (!it.t) return; const x = tags[it.t] || (tags[it.t] = { n: 0, k: 0 }); x.n += it.n; x.k += it.k; });
    const weak = Object.entries(tags).filter(([, x]) => x.n >= 3).sort((a, b) => a[1].k / a[1].n - b[1].k / b[1].n).slice(0, 3);
    return { s, n, k, due, weak, qn: its.length };
  });
  const t = today(), last = [...Array(30)].map((_, i) => S.days[dstr(t - 29 + i)] || { n: 0, k: 0 }), mx = Math.max(10, ...last.map(d => d.n));
  const wr = Object.entries(S.writings).filter(([id]) => id.startsWith(g + '-'));
  return `${backBtn()}<p class="lead ja">記録　英検 ${GRADES[g].name}</p>
  <table class="tbl" style="margin-top:8px"><thead><tr><th>科目</th><th class="r">解いた数</th><th class="r">正答率</th><th class="r">復習待ち</th></tr></thead><tbody>
  ${rows.map(r => `<tr><td>${r.s.t}</td><td class="r">${r.n}</td><td class="r">${r.n ? pct(r.k, r.n) + '%' : '—'}</td><td class="r">${r.due}</td></tr>`).join('')}
  <tr><td>英作文</td><td class="r">${wr.reduce((a, [, x]) => a + x.length, 0)}題</td><td class="r">—</td><td class="r">—</td></tr></tbody></table>
  <h2 class="sec">弱点<small>正答率の低い分野（3回以上解いたもの）</small></h2>
  ${rows.some(r => r.weak.length) ? `<table class="tbl"><tbody>${rows.filter(r => r.weak.length).map(r => r.weak.map(([tg, x], i) => `<tr><td>${i ? '' : r.s.t}</td><td>${esc(tg)}</td><td class="r">${x.k} / ${x.n}</td><td class="r">${pct(x.k, x.n)}%</td></tr>`).join('')).join('')}</tbody></table>` : '<p class="note">まだ分析できるほど解いていません。各分野3回以上解くと出ます。</p>'}
  <h2 class="sec">直近30日の問題数</h2>
  <div class="days" role="img" aria-label="直近30日に解いた問題数">${last.map(d => `<i class="${d.n ? '' : 'z'}" style="height:${d.n ? Math.max(3, d.n / mx * 100) : 1}%"></i>`).join('')}</div>
  <div class="dayax"><span>${dstr(t - 29)}</span><span>${dstr(t)}</span></div>
  <h2 class="sec">模試</h2>
  ${S.mocks.filter(m => m.g === g).length ? `<table class="tbl"><tbody>${S.mocks.filter(m => m.g === g).slice(-10).reverse().map(m => `<tr><td>${m.at}</td>${m.parts.map(p => `<td class="r" title="${esc(p.t)}">${esc(p.s)} ${p.k}/${p.n}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p class="note">まだ受けていません。</p>'}
  <p class="note" style="margin-top:20px">記録はこの端末のブラウザに保存されます。iPhoneでは、ホーム画面に追加したアプリとSafariで記録が別々になります。移すときは「設定」の書き出しと読み込みを使ってください。</p>`;
}

/* ---------- 模試 ---------- */
let MK = null;
function mockIntroHtml() {
  const g = S.grade, M = GRADES[g].mock;
  const n1 = M.s1.reduce((a, x) => a + x[1], 0);
  const nmc = M.mc.reduce((a, x) => a + x.q, 0);
  const lsN = M.listen.reduce((a, p) => a + (g === 'p1' && p.part === 2 ? p.n * 2 : p.n), 0);
  return `${backBtn()}<p class="lead ja">模試　英検 ${GRADES[g].name}</p>
  <table class="tbl" style="margin-top:8px"><tbody>
  <tr><th>筆記 ${M.rw}分</th><td>大問1 短文の語句空所補充 ${n1}問<br>大問2 長文の語句空所補充 ${M.cloze * 3}問<br>大問3 長文の内容一致選択 ${nmc}問<br>大問4 英文要約 1題<br>大問5 英作文（意見論述）1題</td></tr>
  <tr><th>リスニング</th><td>${M.listen.map(p => `${PART_T[p.part]} ${g === 'p1' && p.part === 2 ? p.n * 2 : p.n}問`).join('<br>')}<br>計 ${lsN}問。放送は1回だけ</td></tr></tbody></table>
  <p class="note" style="margin-top:10px">筆記は大問を行き来でき、選んだ答えはあとで変えられます。時間になるとリスニングに進みます。リスニングは、放送のあと1問につき10秒で次に進みます。答え合わせは最後にまとめて行います。英作文は採点せず、模範解答を示します。</p>
  <p class="note">試作の段階では、問題が足りない部分は本番より少なく出ます。</p>
  <div class="stack" style="margin-top:16px"><button class="btn pri big" data-act="mock-start">筆記を始める</button></div>`;
}
async function mockStart() {
  const g = S.grade, M = GRADES[g].mock; await loadAll(g);
  const pickN = (a, n) => shuffle(a).slice(0, n);
  const pages = [], num = { n: 0 };
  const s1 = M.s1.flatMap(([s, n]) => pickN(DATA[g + '/' + s].filter(u => u.type !== 'order'), n).map(u => ({ s, u, qid: u.id, tag: tagOf(s, u), ch: shuffle(u.c.map((t, j) => ({ t, ok: j === 0 }))) })));
  s1.forEach(q => q.no = ++num.n);
  pages.push({ t: '大問1　短文の語句空所補充', kind: 'short', qs: s1 });
  const rd = DATA[g + '/reading'];
  pickN(rd.filter(u => u.type === 'cloze'), M.cloze).forEach((u, i) => pages.push({ t: `大問2　長文の語句空所補充（${'AB'[i]}）`, kind: 'read', sec: 2, u, qs: u.qs.map((q, j) => ({ u, qid: u.id + '#' + (j + 1), tag: tagOf('reading', u), no: ++num.n, ch: shuffle(q.c.map((t, k) => ({ t, ok: k === 0 }))) })) }));
  const used = new Set();
  M.mc.forEach((spec, i) => {
    const pool = rd.filter(u => u.type === 'mc' && !used.has(u) && (spec.kind ? (spec.kind === 'email' ? u.kind === 'email' : u.kind !== 'email') : u.qs.length === spec.q));
    const u = pickN(pool, 1)[0]; if (!u) return; used.add(u);
    pages.push({ t: `大問3　長文の内容一致選択（${'AB'[i]}）`, kind: 'read', sec: 3, u, qs: u.qs.map((q, j) => ({ u, qid: u.id + '#' + (j + 1), tag: tagOf('reading', u), no: ++num.n, ch: shuffle(q.c.map((t, k) => ({ t, ok: k === 0 }))) })) });
  });
  const wr = DATA[g + '/writing'];
  pages.push({ t: '大問4　英文要約', kind: 'write', u: pickN(wr.filter(u => u.type === 'summary'), 1)[0], text: '' });
  pages.push({ t: '大問5　英作文', kind: 'write', u: pickN(wr.filter(u => u.type === 'opinion'), 1)[0], text: '' });
  const ls = DATA[g + '/listening'], lsList = [];
  M.listen.forEach(p => pickN(ls.filter(u => u.part === p.part), p.n).forEach(u => lsList.push({ u, qs: u.qs.map((q, j) => ({ qid: u.id + '#' + (j + 1), tag: tagOf('listening', u), ch: shuffle(q.c.map((t, k) => ({ t, ok: k === 0 }))) })) })));
  MK = { g, pages, p: 0, ans: {}, end: Date.now() + M.rw * 60000, phase: 'rw', ls: lsList, li: 0, lstate: 'ready', started: dstr(today()) };
  stack = [{ name: 'home' }, { name: 'mock' }]; render(true);
}
function mockHtml() {
  if (MK.phase === 'rw') {
    const pg = MK.pages[MK.p];
    const bar = `<div class="mbar"><span class="tm" id="mtm"></span><span class="row" style="flex-wrap:nowrap"><button class="tool" data-act="m-sheet">解答状況</button><button class="tool" data-act="m-prev"${MK.p ? '' : ' disabled'}>前へ</button><button class="tool" data-act="m-next">${MK.p + 1 < MK.pages.length ? '次へ' : '終える'}</button></span></div>`;
    let body = `<p class="lead ja" style="margin-top:12px;font-size:1.0625rem">${pg.t}</p>`;
    const chs = q => `<div class="choices">${q.ch.map((c, i) => `<button class="choice${MK.ans[q.qid] === i ? ' sel' : ''}" data-act="m-pick" data-q="${q.qid}" data-i="${i}"><kbd>${i + 1}</kbd><span>${esc(c.t)}</span></button>`).join('')}</div>`;
    if (pg.kind === 'short') body += pg.qs.map(q => `<div class="mq"><div class="stem"><span class="num">(${q.no})</span>${stemHtml(q.u.q)}</div>${chs(q)}</div>`).join('');
    else if (pg.kind === 'read') body = `<div class="lpass" style="top:54px">${passageHtml(pg.u, -1, null).replace(/\( (\d+) \)/g, (m, n) => `( ${pg.qs[n - 1] ? pg.qs[n - 1].no : n} )`)}</div>` + body + pg.qs.map((q, j) => `<div class="mq"><p>${pg.u.type === 'cloze' ? `<span class="num">(${q.no})</span>` : `<span class="num">(${q.no})</span><span class="qtext">${esc(pg.u.qs[j].q)}</span>`}</p>${chs(q)}</div>`).join('');
    else { const [a, b] = GRADES[MK.g].write[pg.u.type]; body += writingPrompt(pg.u, MK.g) + `<textarea id="mtext" rows="10" spellcheck="false" lang="en" style="margin-top:12px">${esc(pg.text)}</textarea><div class="wc"><span></span><span>語数 <b id="wcount">0</b>（目安 ${a}〜${b}）</span></div>`; }
    if (MK.p + 1 >= MK.pages.length) body += `<div class="stack" style="margin-top:16px"><button class="btn pri big" data-act="m-to-ls">筆記を終えてリスニングへ</button></div>`;
    return bar + body;
  }
  if (MK.phase === 'ls-intro') return `<p class="lead ja">リスニング</p><p class="note">放送は1回だけです。放送のあと、1問につき10秒で次に進みます。音が出ることを確かめてから始めてください。</p><div class="stack" style="margin-top:16px"><button class="btn pri big" data-act="m-ls-go">リスニングを始める</button><button class="btn quiet" data-act="voice-test">音の確認</button></div>`;
  if (MK.phase === 'ls') {
    const it = MK.ls[MK.li], u = it.u;
    const head = `<div class="mbar"><span>${PART_T[u.part]}　${MK.li + 1} / ${MK.ls.length}</span><span class="st" id="mls"></span></div>`;
    const situ = u.part === 3 ? `<div class="situ"><span class="lab">Situation</span>${esc(u.situation)}</div><div class="situ"><span class="lab">Question</span>${esc(u.qs[0].q)}</div>` : '';
    return head + situ + it.qs.map((q, j) => `<div class="mq">${it.qs.length > 1 ? `<p class="note">設問 ${j + 1}</p>` : ''}<div class="choices">${q.ch.map((c, i) => `<button class="choice${MK.ans[q.qid] === i ? ' sel' : ''}" data-act="m-pick" data-q="${q.qid}" data-i="${i}"><kbd>${i + 1}</kbd><span>${esc(c.t)}</span></button>`).join('')}</div></div>`).join('') + `<div class="cd" id="mcd"></div><div class="stack"><button class="btn quiet" data-act="m-ls-skip" id="mskip" disabled>次へ進む</button></div>`;
  }
  return '';
}
AFTER.mock = () => {
  if (MK.phase === 'rw') {
    const el = document.getElementById('mtm');
    const tick = () => { if (!el.isConnected) return clearInterval(t); const left = (MK.end - Date.now()) / 1000; el.textContent = '残り ' + mmss(left); el.classList.toggle('low', left < 300); if (left <= 0) { clearInterval(t); toast('筆記の時間が終わりました'); mockSaveText(); MK.phase = 'ls-intro'; render(true); } };
    const t = setInterval(tick, 1000); tick(); HOOK.leave = () => { clearInterval(t); mockSaveText(); };
    const ta = document.getElementById('mtext');
    if (ta) { const pg = MK.pages[MK.p]; const [a, b] = GRADES[MK.g].write[pg.u.type]; const upd = () => { pg.text = ta.value; const n = words(ta.value), w = document.getElementById('wcount'); w.textContent = n; w.className = n >= a && n <= b ? 'in' : n > b ? 'out' : ''; }; ta.addEventListener('input', upd); upd(); }
  }
  if (MK.phase === 'ls') mockListenRun();
};
function mockSaveText() { const ta = document.getElementById('mtext'); if (ta && MK && MK.pages[MK.p].kind === 'write') MK.pages[MK.p].text = ta.value; }
async function mockListenRun() {
  const it = MK.ls[MK.li], my = MK.li, st = document.getElementById('mls'), cd = document.getElementById('mcd'), sk = document.getElementById('mskip');
  if (MK.lstate !== 'ready') return; MK.lstate = 'playing';
  await sleep(it.u.part === 3 ? 6000 : 800);
  if (MK.li !== my || MK.phase !== 'ls') return;
  if (st && st.isConnected) st.textContent = '放送中…';
  let nos = false;
  await new Promise(res => playItem(MK.g, it.u, 'all', s => { if (s === 'nospeech') nos = true; if (s !== 'play') res(); }));
  if (nos && st && st.isConnected) { st.textContent = 'この端末では読み上げが使えません'; return void (MK.lstate = 'answer', sk && (sk.disabled = false)); }
  if (MK.li !== my || MK.phase !== 'ls') return;
  if (st && st.isConnected) st.textContent = '';
  MK.lstate = 'answer'; if (sk) sk.disabled = false;
  let left = 10 * it.qs.length;
  const t = setInterval(() => { if (MK.li !== my || !cd.isConnected) return clearInterval(t); cd.textContent = left; if (left-- <= 0) { clearInterval(t); mockListenNext(); } }, 1000);
  cd.textContent = left;
}
function mockListenNext() {
  stopAudio();
  if (MK.li + 1 < MK.ls.length) { MK.li++; MK.lstate = 'ready'; render(true); }
  else mockFinish();
}
function mockFinish() {
  stopAudio();
  const parts = [];
  const add = (t, s, qs) => { const k = qs.filter(q => q.ch[MK.ans[q.qid]] && q.ch[MK.ans[q.qid]].ok).length; parts.push({ t, s, k, n: qs.length }); };
  const p1 = MK.pages.filter(p => p.kind === 'short').flatMap(p => p.qs), p2 = MK.pages.filter(p => p.sec === 2).flatMap(p => p.qs), p3 = MK.pages.filter(p => p.sec === 3).flatMap(p => p.qs);
  add('大問1', '大1', p1); add('大問2', '大2', p2); add('大問3', '大3', p3);
  [1, 2, 3].forEach(n => { const qs = MK.ls.filter(x => x.u.part === n).flatMap(x => x.qs); if (qs.length) add('リスニング' + PART_T[n], 'L' + n, qs); });
  [...p1, ...p2, ...p3, ...MK.ls.flatMap(x => x.qs)].forEach(q => grade(q.qid, !!(q.ch[MK.ans[q.qid]] && q.ch[MK.ans[q.qid]].ok), q.tag));
  MK.parts = parts; MK.phase = 'done';
  S.mocks.push({ g: MK.g, at: MK.started, parts: parts.map(({ t, s, k, n }) => ({ t, s, k, n })) }); save();
  stack = [{ name: 'home' }, { name: 'mockResult' }]; render(true);
}
function mockResultHtml() {
  const tot = MK.parts.reduce((a, p) => a + p.k, 0), n = MK.parts.reduce((a, p) => a + p.n, 0);
  const review = MK.pages.filter(p => p.kind !== 'write').flatMap(p => p.qs.map(q => ({ q, p }))).concat(MK.ls.flatMap(x => x.qs.map((q, j) => ({ q, ls: x, j })))).filter(({ q }) => !(q.ch[MK.ans[q.qid]] && q.ch[MK.ans[q.qid]].ok));
  return `<p class="lead ja">模試の結果</p><p class="score">${tot}<small>/ ${n} 問 正解（英作文を除く）</small></p>
  <table class="tbl" style="margin-top:8px"><tbody>${MK.parts.map(p => `<tr><td>${esc(p.t)}</td><td class="r">${p.k} / ${p.n}</td><td class="r">${pct(p.k, p.n)}%</td></tr>`).join('')}</tbody></table>
  <p class="note" style="margin-top:8px">間違えた問題は、それぞれの科目の復習に入りました（翌日・3日後・7日後）。</p>
  ${MK.pages.filter(p => p.kind === 'write').map(p => `<h2 class="sec">${esc(p.t)}<small>${words(p.text)}語</small></h2><div class="model" style="border-left-color:var(--line)">${p.text.trim() ? p.text.trim().split(/\n+/).map(x => `<p>${esc(x)}</p>`).join('') : '<p class="note">（何も書いていません）</p>'}</div><details><summary>模範解答</summary><div class="model">${p.u.model.map(x => `<p>${esc(x)}</p>`).join('')}</div></details>`).join('')}
  <h2 class="sec">間違えた問題<small>${review.length}問</small></h2>
  ${review.length ? `<ul class="res">${review.map(({ q, p, ls, j }) => { const right = q.ch.find(c => c.ok).t; const mine = q.ch[MK.ans[q.qid]]; return `<li><span class="m ng">誤り</span><span><span class="en">${p && p.kind === 'short' ? esc(q.u.q.replace(/_{3,}/, '( ' + right + ' )')) : esc(right)}</span><small>${mine ? 'あなたの答え：' + esc(mine.t) : '無解答'}${ls ? '　' + PART_T[ls.u.part] : ''}</small></span></li>`; }).join('')}</ul>` : '<p class="note">ありません。</p>'}
  <div class="stack" style="margin-top:20px"><button class="btn pri big" data-act="home">はじめの画面へ</button></div>`;
}

/* ---------- 設定 ---------- */
function settingsDlg() {
  const r = S.set.rate || 0.95;
  openDlg(`<h2>設定</h2>
  <p class="note">級</p><div class="seg">${Object.entries(GRADES).map(([k, g]) => `<button class="opt" role="radio" aria-checked="${S.grade === k}" data-act="set-grade" data-g="${k}">${g.name}</button>`).join('')}</div>
  <p class="note" style="margin-top:14px">読み上げの速さ（音声ファイルがない問題）</p><div class="seg">${[[0.8, 'ゆっくり'], [0.95, 'ふつう'], [1.05, '速め']].map(([v, l]) => `<button class="opt" role="radio" aria-checked="${r === v}" data-act="rate" data-v="${v}">${l}</button>`).join('')}</div>
  <p class="note" style="margin-top:14px">稽古中の聞き直し</p><div class="seg"><button class="opt" role="radio" aria-checked="${S.set.replay !== 'once'}" data-act="replay" data-v="free">何度でも</button><button class="opt" role="radio" aria-checked="${S.set.replay === 'once'}" data-act="replay" data-v="once">本番どおり1回</button></div>
  <button class="opt" data-act="voice-test"><span>音の確認</span><small>男性と女性の声で短い会話を流します</small></button>
  <h2 style="margin-top:18px">記録</h2>
  <button class="opt" data-act="export"><span>記録を書き出す</span><small>ファイルに保存</small></button>
  <button class="opt" data-act="import"><span>記録を読み込む</span><small>書き出したファイルから戻す</small></button>
  <button class="opt" data-act="reset"><span>記録を消す</span><small>すべての級の記録</small></button>
  <p class="note" style="margin-top:12px">版 ${VER}</p>
  <div class="row" style="margin-top:12px"><button class="btn" data-act="dlg-close">閉じる</button></div>`);
}
function voiceTest() {
  const u = { id: 'test', part: 1, lines: [['W', 'Hello. Can you hear my voice clearly?'], ['M', 'Yes, I can hear you very well.']], qs: [] };
  if (!TTS.ok) { toast('この端末では読み上げが使えません'); return; }
  (async () => { stopAudio(); const tok = ++AUD.token; for (const [sp, tx] of u.lines) await say(tx, sp, tok); })();
}
function exportRec() {
  const blob = new Blob([JSON.stringify(S)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `eigo-keiko-${dstr(today())}.json`;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
function importRec() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'application/json,.json';
  inp.onchange = () => {
    const f = inp.files[0]; if (!f) return;
    f.text().then(t => {
      let o; try { o = JSON.parse(t); } catch (e) { toast('読み込めないファイルです'); return; }
      if (!o || o.v !== 1 || typeof o.items !== 'object') { toast('英語ドリームマスターの記録ではありません'); return; }
      confirmDlg('記録を読み込みますか', 'いまの端末の記録は、読み込んだ記録に置きかわります。', '読み込む', () => { S = Object.assign({ v: 1, grade: null, items: {}, days: {}, writings: {}, drafts: {}, mocks: [], set: { rate: 0.95, replay: 'free' } }, o); save(); closeDlg(); home(); toast('読み込みました'); });
    });
  };
  inp.click();
}

/* ---------- 遊びながら覚える（ことば合わせ・つづり組み立て） ----------
   正答率や復習の予定には数えない。語は、復習中の語（間違えた語）を多めに混ぜる */
const PZ_T = { match: 'ことば合わせ', spell: 'つづり組み立て' };
const PZ_SRC = { vocab: '単語', idiom: '熟語' };
const MATCH_N = 6, MATCH_BOARDS = 3, SPELL_N = 8;
let PZ = null;
function pzRec(g) { S.puz = S.puz || {}; const r = (S.puz[g] = S.puz[g] || {}); r.match = r.match || {}; r.spell = r.spell || {}; return r; }
function pzPick(g, s, n, ok) {
  const seenW = new Set(), seenJ = new Set(), out = [];
  const all = (DATA[g + '/' + s] || []).filter(ok);
  const rev = shuffle(all.filter(u => S.items[u.id] && S.items[u.id].st >= 1));
  const other = shuffle(all.filter(u => !(S.items[u.id] && S.items[u.id].st >= 1)));
  const take = (list, max) => { for (const u of list) { if (out.length >= max) break; const w = u.w.toLowerCase(), j = u.ja; if (seenW.has(w) || seenJ.has(j)) continue; seenW.add(w); seenJ.add(j); out.push(u); } };
  take(rev, Math.ceil(n / 2)); take(other, n); take(rev, n);
  return shuffle(out);
}
const spellOK = u => /^[a-z]{4,12}$/.test(u.c[0]);
async function pzStart(k, s) {
  const g = S.grade; await load(g, s);
  if (k === 'match') {
    const words = pzPick(g, s, MATCH_N * MATCH_BOARDS, () => true);
    const boards = []; for (let i = 0; i < MATCH_BOARDS; i++) boards.push(words.slice(i * MATCH_N, (i + 1) * MATCH_N));
    PZ = { k, g, s, words, boards, b: 0, done: new Set(), selL: null, selR: null, miss: 0, start: Date.now(), end: 0 };
    pzBoard();
  } else {
    const words = pzPick(g, 'vocab', SPELL_N, spellOK).map(u => {
      const t = u.c[0]; let tiles;
      for (let n = 0; n < 8; n++) { tiles = shuffle([...t].map((ch, j) => ({ ch, j }))); if (tiles.map(x => x.ch).join('') !== t) break; }
      return { u, t, tiles, placed: [], state: '', hint: 0, miss: 0 };
    });
    PZ = { k, g, s: 'vocab', words, i: 0, start: Date.now(), end: 0 };
  }
  stack = [{ name: 'home' }, { name: 'pzIntro', arg: k }, { name: k }]; render(true);
}
function pzBoard() { const bw = PZ.boards[PZ.b]; PZ.L = shuffle(bw.map((_, i) => i)); PZ.R = shuffle(bw.map((_, i) => i)); PZ.done = new Set(); PZ.selL = PZ.selR = null; PZ.flash = null; }
function pzTimer() {
  const st = PZ; if (!st || st.end) return;
  const tick = () => { const e = document.getElementById('ptime'); if (e && PZ === st) e.textContent = mmss((Date.now() - st.start) / 1000); };
  const t = setInterval(tick, 500); tick(); HOOK.leave = () => clearInterval(t);
}
AFTER.match = pzTimer; AFTER.spell = pzTimer;
function pzQuitBar(label) { return `<div class="qbar"><span>${label}</span><span class="ptime" id="ptime">0:00</span><button class="back" data-act="pz-quit">やめる</button></div>`; }

VIEWS.pzIntro = k => {
  if (!S.grade) return VIEWS.grades();
  const g = S.grade, r = pzRec(g)[k];
  const best = s => { const b = r[s]; return b && b.plays ? (k === 'match' ? `最短 ${mmss(b.best)}・${b.plays}回` : `自力で ${b.best} / ${SPELL_N}語・${b.plays}回`) : 'まだ'; };
  const btn = (s, t, sub) => `<li><button class="item" data-act="pz-start" data-k="${k}" data-s="${s}"><span class="t"><b>${t}</b><small>${sub}</small></span><span class="n">${best(s)}</span></button></li>`;
  const desc = k === 'match'
    ? `左の英語と右の意味を、組になるように一つずつ押していきます。${MATCH_N}組で1面、${MATCH_BOARDS}面を解き終えるまでの時間を計ります。`
    : `意味と例文を手がかりに、ばらばらの文字を押して単語を組み立てます。1回${SPELL_N}語。キーボードがあれば文字を打っても入ります。`;
  return `${backBtn()}<p class="lead ja">${PZ_T[k]}</p><p class="note">${desc}語は英検 ${GRADES[g].name} の問題から選び、復習中の語を多めに混ぜます。ここでの結果は、正答率や復習の予定には数えません。</p>
  <ul class="list" style="margin-top:12px">${k === 'match'
    ? btn('vocab', '単語で', `${GRADES[g].name}の語彙から${MATCH_N * MATCH_BOARDS}語`) + btn('idiom', '熟語で', `${GRADES[g].name}の熟語・句動詞から${MATCH_N * MATCH_BOARDS}語`)
    : btn('vocab', '単語で', `${GRADES[g].name}の語彙から${SPELL_N}語（4〜12文字の語）`)}</ul>`;
};

VIEWS.match = () => {
  const bw = PZ.boards[PZ.b], f = PZ.flash || {};
  const cls = (side, i) => ['mt', side === 'L' ? 'en' : 'ja', PZ.done.has(i) ? 'done' : '', (side === 'L' ? PZ.selL : PZ.selR) === i ? 'sel' : '', (side === 'L' ? f.l : f.r) === i ? 'bad' : ''].filter(Boolean).join(' ');
  const L = PZ.L.map(i => `<button class="${cls('L', i)}" data-act="pz-l" data-i="${i}"${PZ.done.has(i) ? ' disabled' : ''}>${esc(bw[i].w)}</button>`).join('');
  const R = PZ.R.map(i => `<button class="${cls('R', i)}" data-act="pz-r" data-i="${i}"${PZ.done.has(i) ? ' disabled' : ''}>${esc(bw[i].ja)}</button>`).join('');
  return pzQuitBar(`${PZ_T.match}（${PZ_SRC[PZ.s]}）　${PZ.b + 1} / ${PZ.boards.length}面`)
    + `<p class="note">英語を押してから、その意味を押します。　組にした数 ${PZ.done.size} / ${bw.length}　間違い ${PZ.miss}回</p>
    <div class="mgrid"><div class="mcol">${L}</div><div class="mcol">${R}</div></div>`;
};
function matchTap(side, i) {
  if (PZ.done.has(i) || PZ.flash) return;
  if (side === 'L') PZ.selL = PZ.selL === i ? null : i; else PZ.selR = PZ.selR === i ? null : i;
  if (PZ.selL != null && PZ.selR != null) {
    const l = PZ.selL, r = PZ.selR; PZ.selL = PZ.selR = null;
    if (l === r) {
      PZ.done.add(l);
      if (PZ.done.size === PZ.boards[PZ.b].length) {
        if (PZ.b + 1 < PZ.boards.length) { PZ.b++; pzBoard(); render(false); return; }
        return pzFinish();
      }
    } else {
      PZ.miss++; PZ.flash = { l, r }; const st = PZ;
      setTimeout(() => { if (PZ === st && cur().name === 'match') { st.flash = null; render(false); } }, 550);
    }
  }
  render(false);
}

VIEWS.spell = () => {
  const w = PZ.words[PZ.i], u = w.u, fin = w.state === 'ok' || w.state === 'give';
  const slots = [...w.t].map((ch, k) => fin ? `<span class="sslot">${esc(w.t[k])}</span>` : w.placed[k] != null ? `<button class="sslot" data-act="sp-slot" data-k="${k}" aria-label="${k + 1}文字目を外す">${esc(w.tiles[w.placed[k]].ch)}</button>` : `<span class="sslot"></span>`).join('');
  const used = new Set(w.placed);
  const tiles = fin ? '' : `<div class="tiles">${w.tiles.map((t, k) => `<button class="tile" data-act="sp-tile" data-i="${k}"${used.has(k) ? ' disabled' : ''}>${esc(t.ch)}</button>`).join('')}</div>`;
  const msg = w.state === 'ng' ? `<p class="warn" role="status">つづりが違います。文字を押して外し、並べ直してください。</p>` : '';
  const inflect = w.t !== u.w.toLowerCase() ? `<small>${fin ? `文に合う形で書く問題（もとの形は ${esc(u.w)}）` : '文に合う形（-s・-ed などがついた形）で書きます'}</small>` : '';
  const after = fin ? `<div class="exp ${w.state === 'ok' ? 'ok' : 'ng'}"><p><b>${w.state === 'ok' ? (w.hint ? `正解（ヒント ${w.hint}回）` : '正解') : '答え'}</b>　<span class="en">${esc(u.w)}</span>　${esc(u.ja)}</p><p class="note">${esc(u.tr || '')}</p></div>
    <div class="qfoot"><button class="btn pri big" data-act="sp-next">${PZ.i + 1 < PZ.words.length ? '次の語へ' : '結果を見る'}</button></div>`
    : `<div class="row" style="margin-top:14px"><button class="btn quiet" data-act="sp-clear"${w.placed.length ? '' : ' disabled'}>全部外す</button><button class="btn quiet" data-act="sp-hint">1文字ヒント</button><button class="btn quiet" data-act="sp-give">答えを見る</button></div>`;
  return pzQuitBar(`${PZ_T.spell}　${PZ.i + 1} / ${PZ.words.length}語`)
    + `<p class="spell-ja"><b>${esc(u.ja)}</b><small>${esc(u.pos || '')}・${w.t.length}文字</small>${inflect}</p>
    <div class="stem" style="margin-top:10px">${stemHtml(u.q, fin ? w.t : '')}</div>
    <div class="sslots${w.state === 'ok' ? ' ok' : w.state === 'ng' ? ' ng' : ''}" style="--n:${w.t.length}">${slots}</div>${msg}${tiles}${after}`;
};
function spellPlace(k) {
  const w = PZ.words[PZ.i]; if (w.state === 'ok' || w.state === 'give' || w.placed.includes(k) || w.placed.length >= w.t.length) return;
  w.placed.push(k); w.state = '';
  if (w.placed.length === w.t.length) {
    if (w.placed.map(x => w.tiles[x].ch).join('') === w.t) w.state = 'ok'; else { w.state = 'ng'; w.miss++; }
  }
  render(false);
}
function spellUnplace(k) { const w = PZ.words[PZ.i]; if (w.state === 'ok' || w.state === 'give' || !w.placed.length) return; if (k == null) w.placed.pop(); else w.placed.splice(k, 1); w.state = ''; render(false); }
function spellHint() {
  const w = PZ.words[PZ.i]; if (w.state === 'ok' || w.state === 'give') return;
  let n = 0; while (n < w.placed.length && w.tiles[w.placed[n]].ch === w.t[n]) n++;
  w.placed = w.placed.slice(0, n);
  const used = new Set(w.placed), k = w.tiles.findIndex((t, x) => !used.has(x) && t.ch === w.t[n]);
  w.hint++; w.state = ''; if (k >= 0) spellPlace(k); else render(false);
}
function spellKey(ch) {
  const w = PZ.words[PZ.i]; const used = new Set(w.placed);
  const k = w.tiles.findIndex((t, x) => !used.has(x) && t.ch === ch); if (k >= 0) spellPlace(k);
}

function pzFinish() {
  PZ.end = Date.now(); const sec = Math.round((PZ.end - PZ.start) / 1000);
  const r = pzRec(PZ.g)[PZ.k], b = (r[PZ.s] = r[PZ.s] || { plays: 0, best: null });
  b.plays++;
  if (PZ.k === 'match') { PZ.newBest = b.best == null || sec < b.best; if (PZ.newBest) b.best = sec; }
  else { const self = PZ.words.filter(w => w.state === 'ok' && !w.hint).length; PZ.self = self; PZ.newBest = b.best == null || self > b.best; if (PZ.newBest) b.best = self; }
  PZ.sec = sec; save();
  stack = [{ name: 'home' }, { name: 'pzIntro', arg: PZ.k }, { name: 'pzResult' }]; render(true);
}
VIEWS.pzResult = () => {
  const k = PZ.k, r = pzRec(PZ.g)[k][PZ.s];
  let head, list;
  if (k === 'match') {
    head = `<p class="score">${mmss(PZ.sec)}<small>　間違い ${PZ.miss}回</small></p><p class="note">${PZ.newBest ? 'これまでで一番速い記録です。' : `これまでの最短は ${mmss(r.best)}。`}</p>`;
    list = PZ.words.map(u => `<li><span class="m ok">　</span><span><span class="en">${esc(u.w)}</span><small>${esc(u.ja)}</small></span></li>`).join('');
  } else {
    const ok = PZ.words.filter(w => w.state === 'ok').length;
    head = `<p class="score">${PZ.self}<small>/ ${PZ.words.length} 語を自力で</small></p><p class="note">ヒントを使って正解 ${ok - PZ.self}語、答えを見た語 ${PZ.words.length - ok}語。かかった時間 ${mmss(PZ.sec)}。${PZ.newBest ? 'これまでで一番よい記録です。' : ''}</p>`;
    list = PZ.words.map(w => { const m = w.state === 'ok' && !w.hint ? ['ok', '自力'] : w.state === 'ok' ? ['ok', 'ヒント'] : ['ng', '答え']; return `<li><span class="m ${m[0]}">${m[1]}</span><span><span class="en">${esc(w.u.w)}</span><small>${esc(w.u.ja)}</small></span></li>`; }).join('');
  }
  return `<p class="lead ja">${PZ_T[k]}${k === 'match' ? `（${PZ_SRC[PZ.s]}）` : ''}　まとめ</p>${head}
  <h2 class="sec">今回の語</h2><ul class="res pz">${list}</ul>
  <div class="stack" style="margin-top:20px"><button class="btn pri big" data-act="pz-start" data-k="${k}" data-s="${PZ.s}">もう一回</button><button class="btn quiet" data-act="home">はじめの画面へ</button></div>`;
};

/* ---------- 操作 ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
  const d = b.dataset, a = d.act;
  switch (a) {
    case 'home': closeDlg(); if (cur().name === 'mock' && MK && MK.phase !== 'done') return confirmDlg('模試をやめますか', '途中までの答えは記録されません。', 'やめる', () => { MK = null; closeDlg(); home(); }); home(); break;
    case 'back': back(); break;
    case 'grade-pick': stack = [{ name: 'grades' }]; render(true); break;
    case 'set-grade': S.grade = d.g; save(); closeDlg(); home(); break;
    case 'records': closeDlg(); if (cur().name === 'mock' && MK && MK.phase !== 'done') return toast('模試の途中です'); if (S.grade) loadAll(S.grade).catch(() => { }); go('records'); break;
    case 'settings': settingsDlg(); break;
    case 'dlg-close': closeDlg(); break;
    case 'dlg-ok': if (DLG_OK) { const f = DLG_OK; DLG_OK = null; f(); } break;
    case 'start': startSession(d.s).catch(err => toast(err.message)); break;
    case 'list': load(S.grade, d.s).then(() => { stack = [{ name: 'home' }, { name: 'list', arg: d.s }]; render(true); }).catch(err => toast(err.message)); break;
    case 'open-unit': d.s === 'reading' ? openReading(d.id) : openWriting(d.id); break;
    case 'pick': answerChoice(+d.i); break;
    case 'next': nextQ(); break;
    case 'quit': confirmDlg('稽古をやめますか', 'ここまでに答えた問題は記録されています。', 'やめる', () => { closeDlg(); home(); }); break;
    case 'place': { const q = SES.queue[SES.i]; if (SES.answered) return; q.placed.push(+d.i); render(false); break; }
    case 'unplace': { const q = SES.queue[SES.i]; if (SES.answered) return; q.placed.splice(+d.k, 1); render(false); break; }
    case 'order-clear': { const q = SES.queue[SES.i]; if (SES.answered) return; q.placed = []; render(false); break; }
    case 'order-check': orderCheck(); break;
    case 'listen-play': listenPlay(); break;
    case 'rpick': readingPick(+d.i); break;
    case 'rnext': RS.qi++; if (RS.qi >= RS.u.qs.length) RS.end = Date.now(); render(false); if (RS.qi >= RS.u.qs.length) window.scrollTo(0, 0); else { const c = document.getElementById('choices'); if (c) c.scrollIntoView({ block: 'center' }); } break;
    case 'psize': RS.size = RS.size === d.v ? '' : d.v; document.getElementById('lpass').className = 'lpass ' + RS.size; break;
    case 'quit-reading': confirmDlg('この長文をやめますか', '答えた設問は記録されています。', 'やめる', () => { closeDlg(); back(); }); break;
    case 'w-done': WS.done = true; render(true); break;
    case 'w-retry': WS.done = false; WS.start = Date.now(); render(true); break;
    case 'w-save': { const cks = [...view.querySelectorAll('[data-ck]')].map(x => x.checked); (S.writings[WS.u.id] = S.writings[WS.u.id] || []).push({ at: dstr(today()), text: WS.text, n: words(WS.text), ck: cks.filter(Boolean).length + '/' + cks.length }); delete S.drafts[WS.u.id]; const ds = dstr(today()); S.days[ds] = S.days[ds] || { n: 0, k: 0 }; save(); toast('記録しました'); back(); break; }
    case 'mock-intro': go('mockIntro'); break;
    case 'mock-start': mockStart().catch(err => toast(err.message)); break;
    case 'm-pick': MK.ans[d.q] = +d.i; b.parentElement.querySelectorAll('.choice').forEach((x, i) => x.classList.toggle('sel', i === +d.i)); break;
    case 'm-prev': mockSaveText(); MK.p--; render(true); break;
    case 'm-next': mockSaveText(); if (MK.p + 1 < MK.pages.length) { MK.p++; render(true); } else confirmDlg('筆記を終えますか', '終えるとリスニングに進み、筆記には戻れません。', '終える', () => { closeDlg(); MK.phase = 'ls-intro'; render(true); }); break;
    case 'm-to-ls': mockSaveText(); confirmDlg('筆記を終えますか', '終えるとリスニングに進み、筆記には戻れません。', '終える', () => { closeDlg(); MK.phase = 'ls-intro'; render(true); }); break;
    case 'm-sheet': { mockSaveText(); const qs = MK.pages.flatMap((p, pi) => (p.qs || []).map(q => ({ q, pi }))); openDlg(`<h2>解答状況</h2><p class="note">番号を押すと、その問題の大問へ移ります。</p><div class="sheetnav">${qs.map(({ q, pi }) => `<button class="${MK.ans[q.qid] != null ? 'done' : ''}" data-act="m-jump" data-p="${pi}">${q.no}</button>`).join('')}</div><div class="sheetnav" style="grid-template-columns:1fr 1fr">${MK.pages.map((p, pi) => p.kind === 'write' ? `<button class="${p.text.trim() ? 'done' : ''}" data-act="m-jump" data-p="${pi}">${esc(p.t.split('　')[1])}</button>` : '').join('')}</div><div class="row" style="margin-top:12px"><button class="btn" data-act="dlg-close">閉じる</button></div>`); break; }
    case 'm-jump': closeDlg(); MK.p = +d.p; render(true); break;
    case 'm-ls-go': if (!MK.ls.length) return mockFinish(); MK.phase = 'ls'; MK.li = 0; MK.lstate = 'ready'; render(true); break;
    case 'm-ls-skip': mockListenNext(); break;
    case 'rate': S.set.rate = +d.v; save(); settingsDlg(); break;
    case 'replay': S.set.replay = d.v; save(); settingsDlg(); break;
    case 'voice-test': voiceTest(); break;
    case 'export': exportRec(); break;
    case 'import': importRec(); break;
    case 'pz-intro': if (S.grade) Promise.all([load(S.grade, 'vocab'), load(S.grade, 'idiom')]).catch(() => { }); go('pzIntro', d.k); break;
    case 'pz-start': pzStart(d.k, d.s).catch(err => toast(err.message)); break;
    case 'pz-quit': confirmDlg('やめますか', 'ここまでの結果は残りません。', 'やめる', () => { closeDlg(); PZ = null; stack = [{ name: 'home' }, { name: 'pzIntro', arg: cur().name === 'spell' ? 'spell' : 'match' }]; render(true); }); break;
    case 'pz-l': matchTap('L', +d.i); break;
    case 'pz-r': matchTap('R', +d.i); break;
    case 'sp-tile': { const w = PZ.words[PZ.i]; const at = w.placed.indexOf(+d.i); if (at < 0) spellPlace(+d.i); break; }
    case 'sp-slot': spellUnplace(+d.k); break;
    case 'sp-clear': { const w = PZ.words[PZ.i]; if (w.state !== 'ok' && w.state !== 'give') { w.placed = []; w.state = ''; render(false); } break; }
    case 'sp-hint': spellHint(); break;
    case 'sp-give': { const w = PZ.words[PZ.i]; w.state = 'give'; render(false); break; }
    case 'sp-next': if (PZ.i + 1 < PZ.words.length) { PZ.i++; render(true); } else pzFinish(); break;
    case 'reset': confirmDlg('記録を消しますか', 'すべての級の、解いた記録・英作文・模試の結果が消えます。元に戻せません。', '消す', () => { const set = S.set; S = { v: 1, grade: null, items: {}, days: {}, writings: {}, drafts: {}, mocks: [], set }; save(); closeDlg(); home(); }); break;
  }
});
document.addEventListener('change', e => { const c = e.target.closest('[data-ck]'); if (c && WS) WS.checks[+c.dataset.ck] = c.checked; });
document.addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('textarea,input')) return;
  if (cur().name === 'spell' && PZ && !e.metaKey && !e.ctrlKey) { if (/^[a-zA-Z]$/.test(e.key)) { spellKey(e.key.toLowerCase()); return; } if (e.key === 'Backspace') { e.preventDefault(); spellUnplace(); return; } }
  if (/^[1-4]$/.test(e.key)) { const n = +e.key - 1, v = cur().name; if (v === 'quiz' && !SES.answered && SES.queue[SES.i].kind !== 'order') answerChoice(n); else if (v === 'reading' && RS.qi < RS.u.qs.length) readingPick(n); }
  else if (e.key === 'Enter') { const n = document.querySelector('[data-act=next],[data-act=rnext],[data-act=sp-next]'); if (n) n.click(); }
});

/* ---------- 起動 ---------- */
render(true);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
