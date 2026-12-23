'use strict';
const $ = (id) => document.getElementById(id);
const D = timelineData;
const { events: E, periods: P, groups: G, paths: T } = D;
const idx = Object.assign(Object.create(null), Object.fromEntries(E.map((e) => [e.k, e])));
const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const norm = (s) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[《》「」“”‘’。·，、\s]/g, '')
    .replace(/^(\d{4})年?(\d{1,2})月(\d{1,2})日?$/, '$1.$2.$3')
    .replace(/^(\d{4})年$/, '$1')
    .replace(/^(\d{4})年(\d{1,2})月?$/, '$1.$2')
    .replace(/(\d)[-/](?=\d)/g, '$1.')
    .replace(/\.0(\d)/g, '.$1');
const el = (n, cls, html = '') => {
  let a = document.createElement(n);
  a.className = cls;
  a.innerHTML = html;
  return a;
};
const pad = (n) => String(n).padStart(2, '0');
const searchIndex = E.map((e) =>
  norm(
    [
      e.title,
      e.n,
      e.cue,
      e.alias,
      e.d,
      e.shown,
      e.full,
      e.raw,
      e.body,
      e.tip,
      e.sub.flat().join(' '),
      e.tag,
      e.intro,
      e.blocks.flat().join(' '),
      e.exam.map(([y, n, t, m, x]) => y + '第' + n + '题' + t + m + x).join(' '),
      G[e.g].title,
    ].join('|'),
  ),
);
const map = $('diagram'),
  dialog = $('dialog');
let mode = 'read',
  closed = new Set(),
  current = null,
  showing = E,
  zoom = 100,
  printing = false,
  whiteList = null,
  drawFrame = 0;
const chevron = (folded) =>
  '<svg class="ico" aria-hidden="true" viewBox="0 0 24 24"><path d="M6 12h12' +
  (folded ? 'M12 6v12' : '') +
  '"/></svg>';
T.forEach(([name], n) => $('path').add(new Option(name, n)));
let originKey = null,
  restoreEl = null,
  restoreY = 0;
const FOCUS = E.filter((e) => e.forecast).sort((a, b) => a.forecast.order - b.forecast.order);
// Reading position and stars stay in this browser.
const storageKey = 'kaoyan-history-review-v1';
let saved = new Set(),
  canSave = true,
  resumeKey = '',
  saveTimer;
try {
  saved = new Set(JSON.parse(localStorage.getItem(storageKey) || '[]').filter((k) => idx[k]));
  resumeKey = localStorage.getItem(storageKey + '-last') || '';
} catch {
  canSave = false;
}
const scopeEl = $('scope'),
  yearEl = $('qyear'),
  typeEl = $('qtype'),
  tieEl = $('qtie');
for (let i = 2026; i >= 2009; i--) yearEl.add(new Option(i + ' 年', i));
function navRecord(k, read = false) {
  const e = idx[k];
  if (!e) return;
  const update = (read && mode !== 'read') || !showing.includes(e) || closed.has(e.g);
  if (read) mode = 'read';
  if (!showing.includes(e)) {
    clearControls();
    closed.clear();
  }
  closed.delete(e.g);
  if (update) render();
  const b = $('event-' + k);
  if (!b) return;
  (b.closest('.record') || b).scrollIntoView({ block: 'start' });
  b.focus({ preventScroll: true });
  map.querySelectorAll('.focused').forEach((el) => el.classList.remove('focused'));
  b.classList.add('focused');
}
function rememberPlace() {
  clearTimeout(saveTimer);
  if (!canSave || printing || dialog.open || mode !== 'read' || scrollY < 500) return;
  saveTimer = setTimeout(() => {
    if (printing || dialog.open || mode !== 'read' || scrollY < 500) return;
    const y = document.querySelector('.toolbg').getBoundingClientRect().bottom + 60;
    const rec = [...map.querySelectorAll('.record')].find((e) => e.getBoundingClientRect().bottom > y);
    if (rec)
      try {
        localStorage.setItem(storageKey + '-last', rec.dataset.id);
      } catch {}
  }, 450);
}
function syncSaved() {
  const v = saved.size;
  $('savedOption').textContent = '待复习 · ' + v;
  $('savedLink').textContent = '待复习 ' + v;
  $('savedLink').hidden = !v;
  for (const b of document.querySelectorAll('[data-save]')) {
    const st = saved.has(b.dataset.save);
    b.setAttribute('aria-pressed', String(st));
    b.textContent = st ? '★ 已标记' : '☆ 标记';
    b.setAttribute('aria-label', (st ? '移出待复习 · ' : '加入待复习 · ') + idx[b.dataset.save].title);
  }
}
let toastTimer = 0;
function toast(message) {
  $('notice').textContent = message;
  $('notice').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('notice').hidden = true), 2200);
}
function toggleSave(k) {
  if (!idx[k]) return;
  const remove = saved.has(k);
  if (remove) saved.delete(k);
  else saved.add(k);
  try {
    localStorage.setItem(storageKey, JSON.stringify([...saved]));
  } catch {
    canSave = false;
  }
  syncSaved();
  toast((remove ? '已移出待复习' : '已加入待复习') + (canSave ? '' : ' · 本次打开期间有效'));
  if (scopeEl.value === 'saved' && !dialog.open) {
    const before = $('event-' + k)?.closest('.record'),
      next = before?.nextElementSibling || before?.previousElementSibling,
      top = next?.getBoundingClientRect().top;
    render();
    if (next?.dataset.id) {
      const item = $('event-' + next.dataset.id)?.closest('.record');
      if (item) scrollBy(0, item.getBoundingClientRect().top - top);
    }
  }
}
const saveButton = (k) =>
  '<button type="button" class="save" data-save="' +
  k +
  '" aria-pressed="' +
  saved.has(k) +
  '">☆ 标记</button>';
const toTime = (t) =>
  t
    .trim()
    .replace(/年|[-\/]/g, '.')
    .replace(/月/g, '.')
    .replace(/日|[.]+$/g, '')
    .replace(/\.+$/, '')
    .split('.')
    .map(Number);
function dateHit(e, term) {
  const bits = toTime(term),
    y = bits[0],
    d = bits.join('.');
  const dates = [e.d, e.shown, ...(e.dates || []), ...e.sub.map((a) => a[0])]
    .map((a) => a.split(/[–—]/)[0])
    .map((a) => toTime(a).join('.'));
  if (dates.some((a) => a === d || a.startsWith(d + '.'))) return true;
  const ranges = {
    15: '1898.6.11 1898.9.21',
    26: '1922.7.16 1922.7.23',
    29: '1927.4 1927.7',
    m6: '1929.12.28 1929.12.29',
    sov: '1931.11.7 1931.11.20',
    35: '1935.1.15 1935.1.17',
    wy: '1935.12.17 1935.12.25',
    lc: '1937.8.22 1937.8.25',
    coop: '1937.9.22 1937.9.23',
    38: '1938.5 1938.6',
    39: '1938.9 1938.11',
    r1: '1944.5.21 1945.4.20',
    42: '1945.4.23 1945.6.11',
    44: '1945.8.28 1945.10.10',
    a43: '1948.9.12 1949.1.31',
    51: '1950.10 1953.7',
    55: '1956.9.15 1956.9.27',
    64: '1978.12.18 1978.12.22',
    r2: '1981.6.27 1981.6.29',
    68: '1992.1.18 1992.2.21',
    r3: '2021.11.8 2021.11.11',
    l66: '2024.7.15 2024.7.18',
    l67b: '2025.10.20 2025.10.23',
    plen5: '2026.10.26 2026.10.29',
    a02: '1840.6 1842.8',
    12: '1894.7 1895.4',
  };
  const range = ranges[e.k];
  if (!range) return false;
  const v = (a) => a.slice(0, bits.length).reduce((x, n) => 100 * x + n, 0);
  let [s, b] = range.split(' ').map(toTime);
  return bits.length <= s.length && bits.length <= b.length && v(s) <= v(bits) && v(bits) <= v(b);
}
const extraIndex = E.map((e) =>
  norm(
    [
      e.exam.map((q) => q[5]).join(' '),
      e.forecast ? [e.forecast.ask, e.forecast.answer, e.forecast.why].join(' ') : '',
    ].join(' '),
  ),
);
let examQuery = null;
// A bare year finds events. Adding 真题 or a question number searches the exam index.
function parseSearch() {
  const raw = $('search')
    .value.normalize('NFKC')
    .trim()
    .replace(/(\d{4})\s*年\s*(?=\d{1,2}\s*月)/g, '$1年')
    .replace(/(\d{1,2})\s*月\s*(?=\d{1,2}日)/g, '$1月');
  const qm =
    raw.match(/^(20(?:0[9]|1\d|2[0-6]))\s*年?\s*(?:第\s*|真题\s*|[·#]\s*)(\d{1,2})\s*题?$/) ||
    raw.match(/^(20(?:0[9]|1\d|2[0-6]))\s*年?\s+(\d{1,2})\s*题?$/) ||
    raw.match(/^(20(?:0[9]|1\d|2[0-6]))\s*年\s*(\d{1,2})题$/);
  const onlyYear = raw.match(/^(20(?:0[9]|1\d|2[0-6]))\s*年?\s*(?:真题|考过|考题|试题)$/);
  examQuery = qm ? [Number(qm[1]), Number(qm[2])] : onlyYear ? [Number(onlyYear[1]), 0] : null;
  return examQuery ? [] : raw.split(/\s+/).map(norm).filter(Boolean);
}
function visibleQ(e) {
  return e.exam.filter(
    ([y, n, t, h]) =>
      (!examQuery || (y === examQuery[0] && (!examQuery[1] || n === examQuery[1]))) &&
      (scopeEl.value !== 'exam' ||
        ((!yearEl.value || (yearEl.value === 'recent' ? y >= 2024 : y === Number(yearEl.value))) &&
          (!typeEl.value || typeEl.value === t) &&
          (!tieEl.value || (tieEl.value === 'direct' ? h === '直考' : h !== '直考')))),
  );
}
function filter() {
  const path = $('path').value,
    terms = parseSearch(),
    scope = scopeEl.value;
  whiteList = path === '' ? null : T[+path][2];
  return E.filter((e) => {
    if (whiteList && !whiteList.includes(e.k)) return false;
    if ((examQuery || scope === 'exam') && !visibleQ(e).length) return false;
    if (
      !{
        all: true,
        key: e.blocks.length,
        exam: true,
        org: !e.src,
        site: e.src !== 4,
        new: e.src === 4,
        saved: saved.has(e.k),
        forecast: e.forecast && (!$('tier').value || e.forecast.level === Number($('tier').value)),
      }[scope]
    )
      return false;
    return terms.every((term) => {
      if (/^\d{4}(\.\d{1,2}){0,2}$/.test(term)) return dateHit(e, term);
      const years = term.match(/^(\d{4})[.至—–~](\d{4})$/);
      if (years) return Number(e.d.slice(0, 4)) >= +years[1] && Number(e.d.slice(0, 4)) <= +years[2];
      return searchIndex[e.num - 1].includes(term) || extraIndex[e.num - 1].includes(term);
    });
  });
}
function yearsLine(e, full = false) {
  const questions = full ? e.exam : visibleQ(e),
    yrs = new Set(questions.filter((q) => q[3] === '直考').map((q) => q[0]));
  return yrs.size
    ? '<div class="yearsHit"><b>直考</b> ' +
        [...yrs]
          .map((y) => '<button data-hit="' + y + '" aria-label="查看' + y + '年直考题">' + y + '</button>')
          .join(' · ') +
        '</div>'
    : '';
}
const flag = (e) =>
  !e.forecast
    ? ''
    : '<span class="flag l' +
      e.forecast.level +
      '">' +
      (e.forecast.level === 1 ? '重点自测' : '串联自测') +
      '</span>';
function focusHTML(e, dialogView = false) {
  const f = e.forecast;
  if (!f) return '';
  const jump = f.chain
    .map((k) =>
      k === e.k
        ? '<b>' + esc(e.title) + '</b>'
        : '<button data-linkto="' + k + '">' + esc(idx[k].title) + '</button>',
    )
    .join('<i>→</i>');
  return (
    '<section class="focusBox l' +
    f.level +
    '"><div class="fTitle"><strong>' +
    esc(f.ask) +
    '</strong><span>' +
    f.typ +
    '</span></div><p>' +
    esc(f.why) +
    '</p><details ' +
    (dialogView ? 'open' : '') +
    '><summary>核对答题思路</summary><p>' +
    esc(f.answer) +
    '</p><div class="compareLinks">' +
    jump +
    '</div><a target="_blank" rel="noopener" href="' +
    esc(D.refs[f.ref]) +
    '">' +
    esc(f.ref) +
    ' ↗</a></details></section>'
  );
}
const fmtQuestion = ([y, n, t, k, x, caption]) =>
  '<div class="examline ' +
  (k === '直考' ? 'direct' : 'rel') +
  '" data-q="' +
  y +
  '-' +
  n +
  '"><b><span>' +
  y +
  ' · ' +
  n +
  '</span> ' +
  t +
  '<i>' +
  k +
  '</i></b><p><strong>' +
  esc(caption) +
  '</strong><span>' +
  esc(x) +
  '</span></p></div>';
function examHTML(e, dialogView = false) {
  const arr = dialogView ? e.exam : visibleQ(e);
  const showFirst = dialogView && showing.includes(e) && (scopeEl.value === 'exam' || examQuery);
  if (showFirst) {
    const hit = visibleQ(e);
    if (hit.length < e.exam.length) {
      const extra = e.exam.filter((q) => !hit.includes(q));
      return (
        '<div class="examBox"><strong>本次筛选 · ' +
        hit.length +
        ' 题</strong>' +
        hit.map(fmtQuestion).join('') +
        '<details class="older"><summary>其余 ' +
        extra.length +
        ' 题</summary>' +
        extra.map(fmtQuestion).join('') +
        '</details></div>'
      );
    }
  }
  if (!arr.length) return '';
  const expanded = dialogView || scopeEl.value === 'exam' || !!$('search').value.trim(),
    head = expanded ? arr : arr.filter((q) => q[0] >= 2024),
    rest = expanded ? [] : arr.filter((q) => q[0] < 2024);
  const fmt = fmtQuestion;
  const ytext = [...new Set(rest.map((v) => v[0]))].join('、');
  return (
    '<div class="examBox">' +
    head.map(fmt).join('') +
    (rest.length
      ? '<details class="older"><summary>往年考法 · ' +
        rest.length +
        ' 题 <small>' +
        ytext +
        '</small></summary>' +
        rest.map(fmt).join('') +
        '</details>'
      : '') +
    '</div>'
  );
}
function record(e) {
  const items = visibleQ(e),
    asExam = scopeEl.value === 'exam' || examQuery,
    asFocus = scopeEl.value === 'forecast';
  const n = el('article', 'record' + (e.blocks.length ? ' major' : ''));
  n.dataset.origin = e.src === 0 ? '0' : e.src === 4 ? '2' : '1';
  n.dataset.id = e.k;
  const fact = factsHTML(e, true),
    exam = examHTML(e),
    focus = focusHTML(e);
  const labels =
    (e.blocks.length ? '<span class="rmark">' + e.blocks.length + ' 项考点</span>' : '') +
    (items.length
      ? '<button class="rmark recent" data-hit="all" aria-label="查看该事件的 ' +
        items.length +
        ' 道题">' +
        items.length +
        ' 道题 ↘</button>'
      : '');
  const body = asExam
    ? exam + '<details class="readmore"><summary>展开事件与考点</summary>' + fact + focus + '</details>'
    : asFocus
      ? focus + '<details class="readmore"><summary>展开考点与历年题</summary>' + fact + exam + '</details>'
      : fact + focus + exam;
  n.innerHTML =
    '<div class="railcol"><time title="' +
    esc(e.full) +
    '">' +
    e.shown +
    '</time>' +
    saveButton(e.k) +
    '</div><div class="rHead"><button class="rbutton' +
    (current === e.k ? ' focused' : '') +
    '" data-key="' +
    e.k +
    '" id="event-' +
    e.k +
    '" aria-label="' +
    esc(e.full + ' ' + e.n + '，查看详情和关联事件') +
    '">' +
    esc(e.n) +
    '</button><p class="rcue">' +
    esc(e.cue) +
    '</p>' +
    (e.intro ? '<p class="addNote">' + esc(e.intro) + '</p>' : '') +
    '<div class="rmarks">' +
    flag(e) +
    labels +
    '</div>' +
    yearsLine(e) +
    '</div><div class="notes">' +
    body +
    '</div>';
  return n;
}
function clearControls() {
  for (const id of ['path', 'search', 'qyear', 'qtype', 'qtie', 'tier']) $(id).value = '';
  scopeEl.value = 'all';
  examQuery = null;
}
function resetFilters() {
  clearControls();
  reFilter();
}
function reFilter() {
  const exam = scopeEl.value === 'exam',
    focus = scopeEl.value === 'forecast';
  if ((focus || exam) && mode === 'story') mode = 'read';
  closed = mode === 'story' ? new Set(G.map((g) => g.g)) : new Set();
  render();
  ensureTop();
}
function activeUI() {
  const exam = scopeEl.value === 'exam',
    f = scopeEl.value === 'forecast';
  $('examTools').hidden = !exam;
  $('ftools').hidden = !f;
  const all = showing.flatMap(visibleQ),
    direct = all.filter((v) => v[3] === '直考').length;
  $('qstatus').textContent = all.length + ' 题 · 直考 ' + direct + ' 题';
  $('qstatus').title = '其余为关联、比较、跨期或材料题';
  $('count').textContent = $('mcount').textContent =
    exam || examQuery
      ? showing.length + ' 个事件 · ' + all.length + ' 题'
      : f
        ? showing.length + ' 个事件 · 优先 ' + showing.filter((e) => e.forecast.level === 1).length + ' 个'
        : $('count').textContent;
  if (scopeEl.value === 'saved' && saved.size === 0)
    $('empty').textContent = '还没有标记。回到全部事件，点日期旁的“☆ 标记”即可加入待复习。';
  else $('empty').textContent = '没有匹配的事件。可以调整年份、关键词或清除筛选。';
  $('ftags').innerHTML = f
    ? FOCUS.filter((e) => showing.includes(e))
        .map(
          (e) =>
            '<button class="l' +
            e.forecast.level +
            '" data-spot="' +
            e.k +
            '">' +
            (e.k === 'a31' ? '长征胜利' : e.k === '19' ? '辛亥革命' : e.title) +
            '</button>',
        )
        .join('')
    : '';
  if (exam || f)
    $('guide').textContent =
      mode === 'read'
        ? exam
          ? '按题意归纳，可筛年份和题型。'
          : '点问题下方核对答题思路。'
        : '点事件名查看详情。';
  $('listIntro').hidden = !(!exam && !f && scopeEl.value === 'all' && !$('search').value && !$('path').value);
  syncSaved();
}
function dateMeta(e) {
  const f = e.forecast
    ? '<span class="leafFlag l' +
      e.forecast.level +
      '">' +
      (e.forecast.level === 1 ? '优先' : '串联') +
      '</span>'
    : '';
  const direct = printing
    ? e.direct
    : [
        ...new Set(
          visibleQ(e)
            .filter((q) => q[3] === '直考')
            .map((q) => q[0]),
        ),
      ];
  const hits = direct.length
    ? '<span class="leafHits">直考 ' +
      direct
        .slice()
        .reverse()
        .map(String)
        .map((x) => x.slice(-2))
        .join(' / ') +
      '</span>'
    : '';
  return f + hits ? '<span class="leafTags">' + f + hits + '</span>' : '';
}

function branch(g, side, items) {
  const hide = !printing && closed.has(g.g),
    phase = P[g.p];
  const piece = el('article', 'branch ' + side);
  piece.dataset.g = g.g;
  piece.id = 'g-' + g.g;
  piece.setAttribute('aria-label', g.title + '，' + g.span);
  const main = el(
    'button',
    'node',
    '<span class="grp">' +
      pad(g.g + 1) +
      '</span><strong>' +
      g.title +
      '</strong><span class="span">' +
      g.span +
      '</span>' +
      chevron(hide),
  );
  main.dataset.toggle = g.g;
  main.setAttribute('aria-expanded', String(!hide));
  main.setAttribute(
    'aria-label',
    g.title + '，' + (hide ? '展开' + items.length + '个事件' : '收起事件，查看主线'),
  );
  piece.append(main, el('div', 'fan'));
  if (hide) {
    const story = el('button', 'story', '<span class="lead">' + g.story + '</span>');
    story.dataset.toggle = g.g;
    piece.append(story);
  } else {
    const list = el('ol', 'twigs');
    items.forEach((e) => {
      const li = el('li', '');
      const query = norm($('search').value.trim());
      const subMatch =
        !printing && query.length > 0 && !norm(e.title).includes(query)
          ? e.sub.find((x) => norm(x.join(' ')).includes(query))
          : null;
      const hint = subMatch ? subMatch.join(' · ') : e.cue;
      const leaf = el(
        'button',
        'leaf' + (current === e.k ? ' focused' : ''),
        '<time>' +
          e.shown +
          '</time><b>' +
          e.title +
          '</b><span class="cue"><span class="cueText">' +
          hint +
          '</span>' +
          dateMeta(e) +
          '</span>',
      );
      leaf.setAttribute(
        'aria-label',
        [
          e.full,
          e.n,
          e.cue,
          D.src[e.src],
          e.direct.length ? '直考 ' + e.direct.join('、') : '',
          e.forecast ? (e.forecast.level === 1 ? '优先复习' : '串联复习') : '',
        ].join('，'),
      );
      leaf.dataset.key = e.k;
      leaf.dataset.source = e.src;
      leaf.id = 'event-' + e.k;
      if (e.blocks.length) {
        leaf.classList.add('hasKey');
        leaf.querySelector('b').dataset.k = e.blocks.length;
      }
      li.append(leaf);
      list.append(li);
    });
    piece.append(list);
  }
  return piece;
}
function factsHTML(e, full) {
  const rows = full
    ? e.blocks.length
      ? [...e.blocks, ['辨析', e.tip]]
      : [
          ['事件', e.body],
          ['辨析', e.tip],
        ]
    : e.blocks;
  if (full) for (const row of e.sub) rows.push(row);
  return (
    '<div class="kgrid">' +
    rows
      .map(
        ([label, text], i) =>
          '<div class="krow' +
          (label === '辨析' ? ' minor' : '') +
          (i < e.blocks.length ? ' point' : '') +
          '"><b>' +
          esc(label) +
          '</b><p>' +
          esc(text) +
          '</p></div>',
      )
      .join('') +
    '</div>'
  );
}
function highlight() {
  const words = $('search')
    .value.trim()
    .split(/\s+/)
    .filter((w) => w && w.length < 80)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return;
  const re = new RegExp('(' + words.join('|') + ')', 'gi');
  for (const el of map.querySelectorAll(
    '.krow p,.krow b,.examline p strong,.examline p span,.rbutton,.rcue,.addNote,.leaf b,.leaf .cueText,.focusBox strong,.focusBox p',
  )) {
    const bits = el.textContent.split(re);
    if (bits.length === 1) continue;
    el.innerHTML = bits.map((b, i) => (i % 2 ? '<mark>' + esc(b) + '</mark>' : esc(b))).join('');
  }
}

function render() {
  showing = printing ? E : filter();
  const nav = document.createDocumentFragment(),
    tree = document.createDocumentFragment();
  const digits = showing.length;
  const scope = $('scope').value,
    read = mode === 'read' && !printing;
  map.classList.toggle('read', read);
  map.classList.toggle('examsOnly', read && scope === 'exam');
  const facts = showing.reduce((a, e) => a + e.blocks.length, 0),
    questions = showing.reduce((a, e) => a + e.exam.length, 0);
  $('count').textContent = $('mcount').textContent =
    digits +
    ' 个事件' +
    (scope === 'exam' ? ' · ' + questions + ' 道题' : facts ? ' · ' + facts + ' 条分项考点' : '');
  $('scope').classList.toggle('chosen', scope !== 'all');
  for (const b of $('modes').children) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  $('empty').hidden = digits > 0;
  $('end').hidden = !digits;
  const path = $('path').value;
  const filtering = scope !== 'all' || path !== '' || $('search').value.trim();
  $('clear').hidden = $('mclear').hidden = !filtering;
  $('spot').hidden = !!filtering;
  $('path').classList.toggle('chosen', path !== '');
  $('routeIntro').hidden = path === '';
  $('routeIntro').innerHTML = path !== '' ? '<b>' + T[+path][0] + '</b><span>' + T[+path][1] + '</span>' : '';
  const groups = G.filter((g) => showing.some((e) => e.g === g.g));
  $('jump').replaceChildren(
    new Option('跳转分支', ''),
    ...groups.map((g) => new Option(pad(g.g + 1) + ' ' + g.title + ' · ' + g.span, g.g)),
  );
  $('jump').disabled = !groups.length;
  $('guide').textContent =
    mode === 'story'
      ? '点分支展开事件。'
      : mode === 'map'
        ? '标题旁数字是考点数，点事件查看。'
        : scope === 'exam'
          ? '按年份和题号查考点。'
          : '点事件名看前后联系和来源。';
  P.forEach(([name, short, span, prompt], p) => {
    const items = showing.filter((e) => e.p === p);
    if (!items.length) return;
    const era = el('section', 'era');
    era.dataset.p = p;
    era.id = 'period-' + p;
    const item = el(
      'a',
      '',
      '<span class="navlong">' +
        short +
        '</span><span class="navshort">' +
        ['救亡', '革命', '建设', '改革', '新时代'][p] +
        '</span>',
    );
    item.href = '#period-' + p;
    item.dataset.p = p;
    item.setAttribute('aria-label', name);
    item.title = name + ' · ' + items.length + ' 个事件';
    nav.append(item);
    const first = el(
      'div',
      'eraTop',
      '<h2 class="eraHeading"><span class="epoch">' +
        span +
        '</span><span class="name">' +
        name +
        '</span><span class="minor">' +
        items.length +
        ' 个事件</span></h2>',
    );
    if (read) first.append(el('p', 'ask', prompt));
    era.append(first);
    const children = groups.filter((g) => g.p === p);
    if (read) {
      for (const g of children) {
        const part = el(
          'div',
          'part',
          '<div class="partHead"><b>' +
            g.span +
            '</b><h3><small>' +
            pad(g.g + 1) +
            '</small>' +
            g.title +
            '</h3><p>' +
            g.story +
            '</p></div>',
        );
        part.id = 'g-' + g.g;
        for (const e of items.filter((e) => e.g === g.g)) part.append(record(e));
        era.append(part);
      }
    } else
      for (let j = 0; j < children.length; j += 2) {
        const pair = el('div', 'pair');
        for (const [t, z] of children.slice(j, j + 2).entries()) {
          pair.append(
            branch(
              z,
              t ? 'right' : 'left',
              items.filter((e) => e.g === z.g),
            ),
          );
        }
        if (pair.children.length === 1) pair.classList.add('single');
        era.append(pair);
      }
    tree.append(era);
  });
  $('toc').replaceChildren(...nav.childNodes);
  map.replaceChildren(...tree.childNodes);
  if (!printing) {
    activeUI();
    if (mode !== 'story') highlight();
  }
  if (!digits) $('toc').append(el('span', 'hint', '暂无匹配'));
  draw();
  syncNav();
  schedule();
}
const quant = (n) => Math.round(n * 100) / 100;
// Connect nodes after text wrapping and zoom settle.
function draw() {
  const svgs = [];
  for (const piece of map.querySelectorAll('.branch')) {
    const fan = piece.querySelector('.fan'),
      fr = fan.getBoundingClientRect(),
      node = piece.querySelector('.node').getBoundingClientRect();
    if (!fr.width || !fr.height) continue;
    const z = fr.width / fan.offsetWidth,
      w = fr.width / z,
      h = fr.height / z;
    const vertical = node.bottom <= fr.top + 1,
      fromRight = !vertical && node.left >= fr.right - 1;
    const cx = vertical ? 5 : 0,
      cy = vertical ? 0 : h / 2;
    const ents = [...piece.querySelectorAll('.leaf,.story')];
    let svg =
      '<svg aria-hidden="true" viewBox="0 0 ' +
      quant(w) +
      ' ' +
      quant(h) +
      '" preserveAspectRatio="none"><g' +
      (fromRight ? ' transform="translate(' + quant(w) + ' 0) scale(-1 1)"' : '') +
      '>';
    const tx = w - 1;
    for (const ent of ents) {
      const b = ent.getBoundingClientRect(),
        ty = quant((b.top + b.height / 2 - fr.top) / z);
      const p = vertical
        ? 'M5 0 V' + quant(Math.max(0, ty - 13)) + ' Q5 ' + ty + ' ' + tx + ' ' + ty
        : 'M' +
          cx +
          ' ' +
          quant(cy) +
          ' C' +
          quant(w * 0.54) +
          ' ' +
          quant(cy) +
          ' ' +
          quant(w * 0.41) +
          ' ' +
          ty +
          ' ' +
          tx +
          ' ' +
          ty;
      svg += '<path d="' + p + '"/>';
      if (ent.classList.contains('leaf')) {
        svg +=
          ent.dataset.source === '4'
            ? '<circle class="added" cx="' + tx + '" cy="' + ty + '" r="3.35"/>'
            : ent.dataset.source === '0'
              ? '<circle cx="' + tx + '" cy="' + ty + '" r="3.15"/>'
              : '<rect x="' +
                (tx - 3.1) +
                '" y="' +
                (ty - 3.1) +
                '" width="6.2" height="6.2" transform="rotate(45 ' +
                tx +
                ' ' +
                ty +
                ')"/>';
      }
    }
    svgs.push([fan, svg + '</g></svg>']);
  }
  for (const [f, s] of svgs) f.innerHTML = s;
  document.documentElement.style.setProperty(
    '--top',
    document.querySelector('.toolbg').offsetHeight + 10 + 'px',
  );
}
function schedule() {
  cancelAnimationFrame(drawFrame);
  drawFrame = requestAnimationFrame(() => {
    draw();
    syncNav();
  });
}
function syncNav() {
  $('up').hidden = scrollY < 640;
  $('progress').style.width =
    Math.min(1, Math.max(0, scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight))) *
      100 +
    '%';
  let currentSection = map.querySelector('.era');
  for (const era of map.children) {
    if (era.getBoundingClientRect().top <= document.querySelector('.toolbg').offsetHeight + 90)
      currentSection = era;
  }
  if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2 && window.scrollY > 20)
    currentSection = map.lastElementChild;
  for (const a of $('toc').querySelectorAll('a'))
    a.classList.toggle('on', currentSection?.dataset.p === a.dataset.p);
}
function ensureTop() {
  if (
    document.querySelector('.toolbg').offsetTop > 0 &&
    scrollY > document.querySelector('.mast').offsetHeight
  )
    window.scrollTo(0, document.querySelector('.mast').offsetHeight);
}
function resize(n) {
  zoom = Math.max(75, Math.min(160, n));
  map.style.zoom = zoom / 100;
  $('resetZoom').textContent = zoom + '%';
  $('smaller').disabled = zoom <= 75;
  $('larger').disabled = zoom >= 160;
  schedule();
}
function toggleBranch(n) {
  const select = () => map.querySelector('.node[data-toggle="' + n + '"]');
  const old = select().getBoundingClientRect().top;
  if (closed.has(n)) closed.delete(n);
  else closed.add(n);
  render();
  const node = select();
  node.focus({ preventScroll: true });
  if (old < 0 || old > window.innerHeight) node.scrollIntoView({ block: 'center' });
  else window.scrollBy(0, node.getBoundingClientRect().top - old);
}
// Share a stable event ID, never search terms, progress or a local file path.
function shareButton(key) {
  return '<button type="button" class="save share" data-share="' + key + '">复制考点链接</button>';
}

$('listIntro').addEventListener('click', (event) => {
  const query = event.target.closest('[data-query]')?.dataset.query;
  if (!query) return;
  clearControls();
  $('search').value = query;
  mode = 'read';
  reFilter();
  $('search').focus({ preventScroll: true });
});

$('detail').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-share]');
  if (!button || !idx[button.dataset.share]) return;
  const base =
    location.protocol === 'file:'
      ? 'https://beztbl.github.io/kaoyan-history-timeline/'
      : location.origin + location.pathname;
  const href = base + '#event-' + encodeURIComponent(button.dataset.share);
  try {
    await navigator.clipboard.writeText(href);
    button.textContent = '链接已复制';
    setTimeout(() => {
      button.textContent = '复制考点链接';
    }, 1800);
  } catch {
    window.prompt('请复制考点链接', href);
  }
});

function openEntry(k, move = false) {
  const e = idx[k];
  if (!e) return;
  current = k;
  const g = G[e.g];
  const inList = showing.includes(e);
  if (!dialog.open) {
    originKey = inList ? k : document.activeElement?.closest('.record')?.dataset.id || null;
    restoreEl = document.activeElement;
    restoreY = scrollY;
  }
  if (inList) originKey = k;
  if (inList && closed.has(e.g)) {
    closed.delete(e.g);
    render();
  }
  map.querySelectorAll('.focused').forEach((b) => b.classList.remove('focused'));
  const target = $('event-' + k);
  target?.classList.add('focused');
  if (move && !dialog.open) target?.scrollIntoView({ block: 'center' });
  dialog.dataset.p = e.p;
  $('crumb').textContent =
    (inList ? '' : '延伸阅读 · ') +
    pad(g.g + 1) +
    '  /  ' +
    g.title +
    '　·　' +
    D.src[e.src] +
    '　' +
    e.num +
    ' / ' +
    E.length;
  const sub = e.sub.length
    ? '<section><h3>同一段历史里的时间点</h3><ul class="subpoints">' +
      e.sub.map(([d, t]) => '<li><time>' + d + '</time><span>' + t + '</span></li>').join('') +
      '</ul></section>'
    : '';
  const topics = T.filter((t) => t[2].includes(e.k)).sort(
    (a, b) => Number(T[+$('path').value] === b) - Number(T[+$('path').value] === a),
  );
  const trail = topics
    .map(
      ([name, note, keys], i) =>
        '<details ' +
        (!i ? 'open' : '') +
        '><summary>' +
        name +
        '<small>' +
        keys.length +
        ' 个关联节点</small></summary><p>' +
        note +
        '</p><div class="steps">' +
        keys
          .map(
            (a) =>
              '<button data-jump="' +
              a +
              '" class="' +
              (a === k ? 'here' : '') +
              '"' +
              (a === k ? ' aria-current="step"' : '') +
              '>' +
              idx[a].d.slice(0, 4) +
              ' ' +
              idx[a].title +
              '</button>',
          )
          .join('<span class="arrow">→</span>') +
        '</div></details>',
    )
    .join('');
  const extra = e.further
    ? '<a href="' + D.refs[e.further] + '" target="_blank" rel="noopener">' + e.further + ' ↗</a>'
    : '';
  $('detail').innerHTML =
    '<header class="detail-title"><div class="when">' +
    e.full +
    '　·　' +
    e.tag +
    '</div><h2 id="detailTitle">' +
    e.n +
    '</h2><div class="metaRow">' +
    saveButton(e.k) +
    shareButton(e.k) +
    flag(e) +
    yearsLine(e, true) +
    '</div></header><section><h3>' +
    e.cue +
    '</h3><p>' +
    e.body +
    '</p></section><div class="tip"><h3>考点辨析</h3><p>' +
    e.tip +
    '</p></div>' +
    sub +
    focusHTML(e, true) +
    (e.blocks.length
      ? '<section class="inDialog"><h3>分项考点 · ' +
        e.blocks.length +
        '</h3>' +
        factsHTML(e, false) +
        '</section>'
      : '') +
    (e.exam.length
      ? '<section class="inDialog"><h3>历年考法 · 按题意归纳</h3>' + examHTML(e, true) + '</section>'
      : '') +
    '<div class="threads">' +
    trail +
    '</div><div class="refs"><a href="' +
    esc(e.link) +
    '" target="_blank" rel="noopener">' +
    esc(e.src === 4 ? e.paper : '原站' + D.src[e.src].replace('原站', '')) +
    ' ↗</a>' +
    extra +
    '</div>';
  if (inList && (scopeEl.value === 'exam' || examQuery)) {
    const matched = $('detail').querySelector('.examBox')?.closest('section');
    if (matched) $('detail').querySelector('header').after(matched);
  }
  syncSaved();
  const browse = inList ? showing : E;
  const i = browse.indexOf(e),
    prev = browse[i - 1],
    next = browse[i + 1];
  $('seq').hidden = false;
  $('prev').textContent = prev ? '← ' + prev.title : '已到开头';
  $('next').textContent = next ? next.title + ' →' : '已到末尾';
  $('prev').disabled = !prev;
  $('next').disabled = !next;
  $('prev').onclick = () => prev && openEntry(prev.k, true);
  $('next').onclick = () => next && openEntry(next.k, true);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
function sourceInfo() {
  dialog.dataset.p = 1;
  $('crumb').textContent = '考研政治　/　资料说明';
  $('seq').hidden = true;
  $('detail').innerHTML =
    '<h2 id="detailTitle">这张图收了哪些事件？</h2><div id="sourceBox"><p>本页是个人考研复习笔记，涵盖史纲及相关科目。答题思路供复习参考。星标和阅读位置只保存在当前浏览器内。</p><p>部分事件名称和日期参考「魔盒半开 · 山河纪年」，并结合公开史料核对、增补。实心圆标出原时间轴的 86 项，菱形标出站内其他栏目增列的 13 项，空心圆标出这次依据公开资料增列的 65 项。时间顺序用于串联复习，相邻节点未必有因果关系。</p><ul>' +
    '<li><a href="' +
    D.site +
    '/kaoyan-review" target="_blank" rel="noopener">完整时间轴 ↗</a>　1839 年虎门销烟至 2022 年中共二十大，共 86 项，含讲堂补入的 5 项。</li>' +
    '<li><a href="' +
    D.site +
    '/kaoyan-review#view=meet" target="_blank" rel="noopener">会议与文献速查 ↗</a>　29 条中新增 6 项。1957 年的讲话并入“两类矛盾学说”，可按全名检索。</li>' +
    '<li><a href="' +
    D.site +
    '/meetings" target="_blank" rel="noopener">会议对比 ↗</a>　24 场中新增 3 场，分别通过三份历史决议。</li>' +
    '<li><a href="' +
    D.site +
    '/lecture#node=s66" target="_blank" rel="noopener">地图讲堂 ↗</a>　68 站中，最后 3 站拆为 4 项。2025 年 9 月的纪念活动和 10 月的全会分列。</li></ul>' +
    '<h3>时间与口径</h3><p>1839 年的虎门销烟是序幕，1840 年鸦片战争是中国近代史的开端。2012 年以十八大为界，最后一站为 2026 年 11 月。跨年事件一般从起点排，月份或日期在资料明确时细化。原站把洋务运动放在 1861 年，图上按年代标示。重庆谈判兼列谈判与签约时间。</p>' +
    '<p>保留第一版的 99 个节点，将部分细节提升为独立事件。另有 10 条具体时间点附在相应事件下，未重复计入总数。事件提要、分期和专题连线均为整理笔记。</p>' +
    '<h3>直考与关联</h3><p>按考试年度整理了 2009—2026 年的 251 条题意索引，每题只放在一个节点。120 道直接考查该事件或相关理论，另有 131 道提供材料、背景、比较或跨期联系。只在节点旁标直考年份，同一年有多题时只显示一次。导图的两位年份均在 2000 年后。</p>' +
    '<p>题意和判断依据用自己的话整理。早期题库可能有转录差异，存疑处可按年份、题号回查。没有标注的事件仍有复习价值。以下为部分公开试题对照。</p><ul>' +
    Object.entries(D.qrefs)
      .map(([n, u]) => '<li><a target="_blank" rel="noopener" href="' + u + '">' + n + ' ↗</a></li>')
      .join('') +
    '</ul>' +
    '<h3>怎样做专题自测</h3><p>60 个重点事件拆成 295 条考点。其中 16 个事件配有自拟题和参考思路，6 个用于重点复习，10 个用于跨事件串联。建议先独立作答，再点开核对。</p>' +
    '<h3>使用方法</h3><p>搜“2026”查历史事件，搜“2026真题”查当年考题，搜“2026第10题”找具体题目。用空格组合关键词，按 / 聚焦搜索框，回车打开结果，左右键切换详情。日期旁的星号可建立待复习清单。标记和上次阅读位置保存在当前浏览器中，隐私模式或更换设备可能无法保留。</p>' +
    '<h3>日期与易混点核对</h3><ul>' +
    Object.entries(D.refs)
      .map(([n, u]) => '<li><a target="_blank" rel="noopener" href="' + u + '">' + n + ' ↗</a></li>')
      .join('') +
    '</ul></div>';
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
$('path').addEventListener('change', reFilter);
$('scope').addEventListener('change', () => {
  for (const id of ['qyear', 'qtype', 'qtie', 'tier']) $(id).value = '';
  reFilter();
});
$('search').addEventListener('input', (e) => {
  if (!e.isComposing) reFilter();
});
$('search').addEventListener('compositionend', reFilter);
for (const id of ['qyear', 'qtype', 'qtie', 'tier']) $(id).onchange = reFilter;
$('ftags').onclick = (ev) => {
  if (ev.target.dataset.spot) navRecord(ev.target.dataset.spot, true);
};
document.addEventListener('click', (ev) => {
  const hit = ev.target.closest('[data-hit]');
  if (hit) {
    const root = hit.closest('.record,#detail'),
      y = hit.dataset.hit;
    const matches = [...root.querySelectorAll('.examline')].filter(
      (r) => y === 'all' || (r.dataset.q.startsWith(y + '-') && r.classList.contains('direct')),
    );
    for (const e of matches) {
      for (let t = e.parentElement; t && t !== root; t = t.parentElement)
        if (t.tagName === 'DETAILS') t.open = true;
    }
    root.querySelectorAll('.hitRow').forEach((t) => t.classList.remove('hitRow'));
    if (y !== 'all') matches.forEach((t) => t.classList.add('hitRow'));
    if (matches[0]) {
      const m = matches[0];
      m.tabIndex = -1;
      m.focus({ preventScroll: true });
      m.scrollIntoView({ block: 'center' });
    }
    return;
  }
  const b = ev.target.closest('[data-save],[data-linkto]');
  if (!b) return;
  if (b.dataset.save) {
    toggleSave(b.dataset.save);
    return;
  }
  const k = b.dataset.linkto;
  if (dialog.open) openEntry(k, true);
  else openEntry(k, false);
});
if (resumeKey && idx[resumeKey]) {
  const b = $('resume');
  b.textContent = '继续读 · ' + idx[resumeKey].title;
  b.dataset.spot = resumeKey;
  b.hidden = false;
}
window.addEventListener('scroll', rememberPlace, { passive: true });
$('clear').onclick = resetFilters;
$('sources').onclick = $('about').onclick = sourceInfo;
$('search').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && showing[0] && !e.isComposing) {
    e.preventDefault();
    e.stopPropagation();
    openEntry(
      (
        showing.find((a) => [a.title, a.n, a.d].some((x) => norm(x) === norm($('search').value.trim()))) ||
        showing[0]
      ).k,
      true,
    );
  }
});
$('up').onclick = () => window.scrollTo(0, 0);
$('mclear').onclick = resetFilters;
$('jump').onchange = (ev) => {
  const v = ev.target.value;
  if (v === '') return;
  const item = $('g-' + v);
  (item?.closest('.pair') || item)?.scrollIntoView({ block: 'start' });
  ev.target.value = '';
};
$('modes').onclick = (ev) => {
  const val = ev.target.closest('[data-mode]')?.dataset.mode;
  if (!val || val === mode) return;
  const line = document.querySelector('.toolbg').getBoundingClientRect().bottom;
  const first = [...map.querySelectorAll('.record,.pair')].find(
    (el) => el.getBoundingClientRect().bottom > line + 30,
  );
  const target = first?.dataset.id || first?.querySelector('[data-key]')?.dataset.key;
  const group = target ? idx[target].g : first?.querySelector('[data-toggle]')?.dataset.toggle;
  const nearStart = scrollY < document.querySelector('.mast').offsetHeight + 170;
  mode = val;
  closed = mode === 'story' ? new Set(G.map((g) => g.g)) : new Set();
  render();
  if (!nearStart) {
    const el = mode === 'read' && target ? $('event-' + target)?.closest('.record') : $('g-' + group);
    (el?.closest('.pair') || el)?.scrollIntoView({ block: 'start' });
  }
};
$('spot').onclick = (ev) => {
  if (ev.target.dataset.fast) {
    clearControls();
    $('scope').value = ev.target.dataset.fast;
    mode = 'read';
    reFilter();
    return;
  }
  const k = ev.target.dataset.spot;
  if (!k) return;
  if (closed.has(idx[k].g)) {
    closed.delete(idx[k].g);
    render();
  }
  const b = $('event-' + k);
  (b?.closest('.record') || b)?.scrollIntoView({ block: 'start' });
  b?.focus({ preventScroll: true });
};
$('smaller').onclick = () => resize(zoom === 80 ? 75 : zoom - 10);
$('larger').onclick = () => resize(zoom === 75 ? 80 : zoom + 10);
$('resetZoom').onclick = () => resize(100);
map.addEventListener('click', (ev) => {
  const b = ev.target.closest('button');
  if (!b) return;
  if (b.dataset.toggle !== undefined) toggleBranch(+b.dataset.toggle);
  else if (b.dataset.key) openEntry(b.dataset.key);
});
$('detail').onclick = (ev) => {
  const b = ev.target.closest('[data-jump]');
  if (b) openEntry(b.dataset.jump, true);
};
$('close').onclick = () => dialog.close();
dialog.addEventListener('click', (e) => {
  const b = dialog.getBoundingClientRect();
  if (
    e.target === dialog &&
    (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
  )
    dialog.close();
});
dialog.addEventListener('close', () => {
  if ($('seq').hidden) return;
  if (scopeEl.value === 'saved' && showing.some((e) => !saved.has(e.k))) render();
  const target = $('event-' + current);
  if (target) {
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'nearest' });
  } else if (restoreEl?.isConnected) {
    restoreEl.focus({ preventScroll: true });
    window.scrollTo(0, restoreY);
  } else if (originKey) $('event-' + originKey)?.focus({ preventScroll: true });
});
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  if (dialog.open) {
    if (!$('seq').hidden) {
      if (e.key === 'ArrowLeft') $('prev').click();
      if (e.key === 'ArrowRight') $('next').click();
    }
    return;
  }
  if (e.key === '/' && e.target !== $('search')) {
    e.preventDefault();
    $('search').focus();
  }
});
$('print').onclick = () => window.print();
window.addEventListener('beforeprint', () => {
  printing = true;
  render();
  draw();
});
window.addEventListener('afterprint', () => {
  printing = false;
  render();
});
window.addEventListener('scroll', syncNav, { passive: true });
window.addEventListener('resize', schedule);
new ResizeObserver(schedule).observe(map);
document.fonts.ready.then(schedule);
render();
function openLinkedEvent() {
  if (location.hash.startsWith('#event-') && idx[location.hash.slice(7)])
    openEntry(location.hash.slice(7), true);
}
window.addEventListener('hashchange', openLinkedEvent);
openLinkedEvent();
