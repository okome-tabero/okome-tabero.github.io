'use strict';
/* =====================================================
   疲労度記録アプリ（第1段階）
   - 記録画面：長押しで疲労度を記録・睡眠・メモ・吹き出し
   - 履歴画面：月カレンダー・編集・削除・JSON書き出し/読み込み
   データは端末の localStorage に保存されます。
   ===================================================== */

// ---------- 便利な小道具 ----------
const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const fmt = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// 「1日」は 7:00〜翌6:59。7時間引いてから日付を取ると、深夜0〜6時台が前日扱いになる
function dayKey(d = new Date()) {
  return fmt(new Date(d.getTime() - 7 * 3600 * 1000));
}

// ---------- 保存まわり ----------
const KEY = 'fatigue.v1';
let db = load();

function load() {
  try {
    const j = JSON.parse(localStorage.getItem(KEY));
    if (j && j.records) {
      // 旧データ：寝坊 false だけで睡眠時間もない日は「未回答」に直す
      Object.values(j.records).forEach(r => { if (r.overslept === false && !r.sleep_time) r.overslept = null; });
      if (!Array.isArray(j.tasks)) j.tasks = [];          // タスク（古いデータには無いので空で用意）
      return j;
    }
  } catch (e) {}
  return { records: {}, tasks: [] };
}
function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch (e) { alert('保存できませんでした。端末の空き容量を確認してください。'); }
}
// 空のレコードの雛形
const blank = k => ({ day_key: k, level: null, kind: null, sleep_time: null, wake_time: null, overslept: null, memo: null });
const getRec = k => db.records[k] || blank(k);

// 睡眠時間：寝た時間 → 起きた時間（日をまたいでもOK。例：23:30→07:00 は 7時間30分）
const toMin = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
function sleepMinutes(bed, wake) { return (bed && wake) ? (toMin(wake) - toMin(bed) + 1440) % 1440 : null; }
function durText(min) { const h = Math.floor(min / 60), m = min % 60; return h ? `${h}時間${m ? m + '分' : ''}` : `${m}分`; }
// ボタンや吹き出しに出す言葉：両方あれば睡眠時間、片方だけならその時刻
function sleepLabel(r) {
  const mins = sleepMinutes(r.sleep_time, r.wake_time);
  return mins != null ? durText(mins) : (r.sleep_time || r.wake_time || null);
}

// レコードを部分更新。すべて空になったらレコード自体を消す
// （疲労度・睡眠・メモは独立に保存できるので、level が null のレコードもあり得る）
function setRec(k, patch) {
  const r = { ...getRec(k), ...patch, day_key: k };
  const empty = r.level == null && !r.kind && !r.sleep_time && !r.wake_time && r.overslept == null && !r.memo;
  if (empty) delete db.records[k]; else db.records[k] = r;
  persist();
}

// ---------- 疲労度の段階と台詞（褒める・労う系のみ） ----------
// 段階は本家スペース版と同じ4段階：〜25 / 〜60 / 〜85 / 86〜
const tier = lv => lv <= 25 ? 'light' : lv <= 60 ? 'mid' : lv <= 85 ? 'heavy' : 'max';
const TIER_NAME = { light: 'ちょっとつかれた', mid: 'まあまあつかれた', heavy: 'かなりつかれた', max: 'へとへと' };
const KIND_NAME = { body: '体', mind: '頭', heart: '気持ち' };
const LINES = {
  light: ['ちょっと疲れたくらいなんだね。ちゃんと気づけてえらいよ。', '記録できたね。今日もここまでおつかれさま。', '軽めでよかった。のんびり過ごせますように。', '教えてくれてありがとう。ゆっくりしてね。'],
  mid:   ['そこそこ疲れたね。ここまでよくやってきたよ。', '記録してくれてありがとう。少し休めるといいな。', 'おつかれさま。今日の分はもう預けて大丈夫。', 'ちゃんと自分の疲れを見られてえらいよ。'],
  heavy: ['とても疲れたんだね。ここまで本当によくやったよ。', '話してくれてありがとう。あとはゆっくりしてね。', '今日はもう十分。そばにいるから、ひと息ついてね。', '記録できただけで十分えらいよ。ゆっくり休んでね。'],
  max:   ['へとへとなんだね。今日はもう何もしないで、ゆっくり休んでね。', 'ここまで本当にがんばったよ。あとは全部おいといて大丈夫。', '話してくれてありがとう。そばにいるから、安心して休んでね。', '記録できただけで十分すぎるくらいえらいよ。']
};
// 種類（体・頭・気持ち）を選んだあとの、記録への感想。疲労度の段階ごと
const KIND_LINES = {
  body:  { light: 'ちょっと体が重いくらいかな。早めに気づけてえらいよ。', mid: '体がそこそこ疲れてるんだね。今日は無理せずいこうね。', heavy: '体がかなり疲れてるんだね。しっかり休ませてあげてね。', max: '体がへとへとなんだね。今日はもう横になって大丈夫だよ。' },
  mind:  { light: '頭が少し疲れたんだね。ひと息つけるといいな。', mid: '頭が疲れてるんだね。考えごとは少しお休みしようね。', heavy: '頭がかなり疲れてるんだね。もう何も考えなくて大丈夫だよ。', max: '頭がへとへとなんだね。今日は考えるのをやめて休もうね。' },
  heart: { light: '気持ちが少し疲れたんだね。好きなことを思い出してみてね。', mid: '気持ちが疲れてるんだね。ここで話せてえらいよ。', heavy: '気持ちがかなり疲れてるんだね。ひとりで抱えなくて大丈夫だよ。', max: '気持ちがへとへとなんだね。そばにいるから、ゆっくり休んでね。' }
};
const pick = lv => { const a = LINES[tier(lv)]; return a[Math.floor(Math.random() * a.length)]; };

// ---------- ステージを画面に合わせて拡大縮小 ----------
// 画面は 402×874 の「設計用ステージ」に座標で置いてあり、端末の大きさに合わせて比率を保ったまま拡大縮小する
function fit() {
  const s = Math.min(window.innerWidth / 402, window.innerHeight / 874);
  $('#stage').style.transform =
    `translate(${(window.innerWidth - 402 * s) / 2}px, ${(window.innerHeight - 874 * s) / 2}px) scale(${s})`;
}
window.addEventListener('resize', fit);
window.addEventListener('orientationchange', fit);
fit();

// ---------- キャラ（動画3本を切り替える） ----------
// talk=しゃべる（ふだんはこれを繰り返す）／ blink=まばたき（ときどき1回）／ glasses=メガネを上げる（記録したあと、10秒に1回くらい）
const BLINK_MIN_MS = 5000, BLINK_MAX_MS = 9000;   // まばたきを挟む間隔（この範囲でランダム）。長くするとまばたきが減る
const GLASSES_EVERY_MS = 10000;                   // 記録したあと、メガネを上げる間隔（±1.5秒ほどゆらす）
const CLIP_MS = 1300;                             // まばたき・メガネの動画1本の長さ（この間は次の動きを入れない）
const V = { blink: $('#vBlink'), talk: $('#vTalk'), glasses: $('#vGlasses') };
let catState = null;
let nextBlinkAt = 0, nextGlassesAt = Infinity;     // 次のまばたき／メガネの時刻（Infinity＝まだ記録していないので出さない）

// 切り替え：新しい動画が実際に動き出してから表示を入れ替える（途中で一瞬白くならないように）
function switchTo(name) {
  catState = name;
  const v = V[name];
  try { v.currentTime = 0; } catch (_) {}
  const p = v.play();
  const show = () => {
    if (catState !== name) return;
    Object.entries(V).forEach(([k, x]) => {
      x.classList.toggle('show', k === name);
      if (k !== name) setTimeout(() => { if (catState !== k) x.pause(); }, 120);
    });
    $('#catStill').style.opacity = 0;    // 動画が動いたら、予備の静止画は消す
  };
  if (p && p.then) p.then(show).catch(() => {}); else show();
}
// まばたき・メガネは1回だけ流して、終わったらしゃべる動画に戻る
V.blink.addEventListener('ended', () => switchTo('talk'));
V.glasses.addEventListener('ended', () => switchTo('talk'));

const rand = (a, b) => a + Math.random() * (b - a);
const nextBlinkIn = () => rand(BLINK_MIN_MS, BLINK_MAX_MS);
const nextGlassesIn = () => GLASSES_EVERY_MS + rand(-1500, 1500);
// 記録した（または記録を取り消した）ときに、メガネを上げ始める／止める
function setGlassesActive(on) {
  if (on && nextGlassesAt === Infinity) nextGlassesAt = Date.now() + nextGlassesIn();
  if (!on) nextGlassesAt = Infinity;
}
// 0.2秒ごとに「そろそろ？」を見る。まばたきとメガネが同じ頃になったら、まばたきを先に入れてメガネは少し後ろにずらす
function catTick() {
  const t = Date.now();
  if (document.hidden || $('#view-record').hidden || catState !== 'talk') return;
  if (t >= nextBlinkAt) {
    switchTo('blink');
    nextBlinkAt = t + nextBlinkIn();
    if (nextGlassesAt - t < CLIP_MS) nextGlassesAt = t + CLIP_MS + 500;
  } else if (t >= nextGlassesAt) {
    switchTo('glasses');                               // メガネの動画は目を閉じる動きも入っているので、まばたきも仕切り直す
    nextGlassesAt = t + nextGlassesIn();
    nextBlinkAt = Math.max(nextBlinkAt, t + CLIP_MS + 1500);
  }
}
nextBlinkAt = Date.now() + nextBlinkIn();
setInterval(catTick, 200);

// 画面が隠れたら止める／iPhone で自動再生が止められていたら、最初のタッチで動かす
document.addEventListener('visibilitychange', () => {
  if (document.hidden) Object.values(V).forEach(x => x.pause());
  else if (catState) switchTo(catState);
});
window.addEventListener('pointerdown', () => { if (catState && V[catState].paused) switchTo(catState); }, { passive: true });

// ---------- 吹き出し（タイプライター風） ----------
let typeTimer = null;
function say(text, onDone) {
  const el = $('#bubbleText');
  clearInterval(typeTimer);
  el.textContent = '';
  let i = 0;
  const STEP = 45;
  typeTimer = setInterval(() => {
    el.textContent = text.slice(0, ++i);
    if (i >= text.length) { clearInterval(typeTimer); if (onDone) onDone(); }
  }, STEP);
}

// ---------- 記録画面 ----------
let shownKey = null;
let pendingAsk = false, askTimer = null;   // 「どのタイプの疲れかな」を聞く前は true（チップを出さない）

// 星のSVG（index.html の #star を使い回す）。kind: grad=ぷっくりグラデ / white=白 / outline=白＋ふち
function starSvg(kind) {
  const paint = {
    grad:    'fill="url(#gStar)" stroke="url(#gStar)" stroke-width="14"',
    white:   'fill="#fff" stroke="#fff" stroke-width="10"',
    outline: 'fill="#fff" stroke="#e7a1ab" stroke-width="12"'
  }[kind];
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><use href="#star" ${paint}/></svg>`;
}
// メーター：assets/meter/m00〜m54.webp（0%〜100%の連番絵・背景は透明）を、溜まった量(0〜100)に合わせて切り替える
const METER_N = 55;
const meterImgs = Array.from({ length: METER_N }, (_, i) => {
  const im = new Image(); im.src = `assets/meter/m${String(i).padStart(2, '0')}.webp`;
  im.onload = () => { if (i === meterFrame) paintMeter(); };
  return im;
});
let meterFrame = 0;
function paintMeter() {
  const cv = $('#meter'), ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, cv.width, cv.height);
  // まだ読めていない絵のときは、いちばん近い読み込み済みの絵を出す
  for (let d = 0; d < METER_N; d++) {
    for (const i of [meterFrame - d, meterFrame + d]) {
      const im = meterImgs[i];
      if (im && im.complete && im.naturalWidth) { ctx.drawImage(im, 0, 0, cv.width, cv.height); return; }
    }
  }
}
function drawBar(n) {
  meterFrame = n > 0 ? Math.max(1, Math.round(n * (METER_N - 1) / 100)) : 0;
  paintMeter();
  // 記録画面には数字を出さず、段階の言葉だけ出す（押す前は何も書かない）
  $('#levelText').textContent = n > 0 ? TIER_NAME[tier(n)] : '';
}

// 長押し中、ボタンからバーへ星が飛んでいく演出（星の絵は assets/star-big / star-small / star-blur）
const STAR_KINDS = [['star-big', 74], ['star-small', 50], ['star-blur', 64]];   // [ファイル名, 表示サイズ]
function spawnFly() {
  const [file, base] = STAR_KINDS[Math.floor(Math.random() * STAR_KINDS.length)];
  const size = base * (0.85 + Math.random() * 0.35);
  const s = document.createElement('span');
  s.className = 'fly';
  s.innerHTML = `<img src="assets/${file}.png" alt="">`;
  s.style.width = s.style.height = size + 'px';
  // 出発：押すボタン（中心 311,724）の少し上。到着：バーの色が溜まっている先端
  const sx = 311 + (Math.random() * 50 - 25) - size / 2, sy = 700 - size / 2;
  const ex = 42 + (443 + 10.4 * Math.max(cur, 6) - 377) * 0.2973 - 4, ey = 266;   // メーターの色の先端（連番絵の長さから計算）
  s.style.left = sx + 'px'; s.style.top = sy + 'px';
  $('#content').appendChild(s);
  const dx = ex - (sx + size / 2), dy = ey - (sy + size / 2);
  const rot = Math.random() * 50 - 25;
  const anim = s.animate([
    { transform: 'translate(0,0) rotate(0deg) scale(.5)', opacity: 0 },
    { opacity: 1, offset: .25 },
    { transform: `translate(${dx}px, ${dy}px) rotate(${rot}deg) scale(.7)`, opacity: .85 }
  ], { duration: 900, easing: 'ease-out' });
  anim.onfinish = () => s.remove();
  setTimeout(() => s.remove(), 1200);   // 念のための後片付け
}

function renderRecord() {
  const k = dayKey(); shownKey = k;
  const r = getRec(k);
  $('#dateText').textContent = k.replace(/-/g, '.');
  const has = r.level != null;
  setGlassesActive(has);
  drawBar(has ? r.level : 0);
  $('#chips').classList.toggle('show', has && !r.kind && !pendingAsk);   // 質問を言い終わるまで／種類を選んだあとは出さない
  $('#undo').classList.toggle('show', has);
  $('#hold').disabled = has;
  const sl = sleepLabel(r);
  $('#timeLbl').textContent = sl || '時間';                              // 睡眠時間（片方だけなら、その時刻）をボタンの文字にする
  $('#timeLbl').style.fontSize = sl && sl.length > 4 ? '14px' : '';      // 「7時間30分」のように長いときは少し小さく
  $('#btnTime').setAttribute('aria-pressed', !!sl);                    // 入れたらクリーム色に
  $('#overYes').setAttribute('aria-pressed', r.overslept === true);
  $('#overNo').setAttribute('aria-pressed', r.overslept === false);
  if (document.activeElement !== $('#memo')) $('#memo').value = r.memo || '';
}

// --- 長押しで溜める ---
const holdBtn = $('#hold');
let timer = null, cur = 0, active = false, holdKey = null;

holdBtn.addEventListener('pointerdown', e => {
  if (holdBtn.disabled || active) return;
  active = true; cur = 0; holdKey = dayKey();
  try { holdBtn.setPointerCapture(e.pointerId); } catch (_) {}
  holdBtn.classList.add('down');
  clearInterval(timer);
  let tick = 0;
  // 22ミリ秒ごとに1ずつ増える（0→100まで約2.2秒。本家スペース版の溜まり具合に合わせた）
  timer = setInterval(() => {
    cur = Math.min(100, cur + 1); drawBar(cur);
    if (++tick % 9 === 0) spawnFly();   // 星をボタンからバーへ飛ばす
  }, 22);
});
function endHold() {
  if (!active) return;
  active = false; clearInterval(timer);
  holdBtn.classList.remove('down');
  if (cur < 2) { drawBar(0); return; }          // 触っただけは記録しない
  setRec(holdKey, { level: cur, kind: null });  // 指を離した量がその日の疲労度
  pendingAsk = true; clearTimeout(askTimer);
  renderRecord();
  // まず声かけ → 少し長めに（約3秒）見せてから「どのタイプの疲れかな？」と聞いてから、体/頭/気持ちを出す
  say(pick(cur), () => { askTimer = setTimeout(() => {
    pendingAsk = false; renderRecord();
    if (!getRec(dayKey()).kind && getRec(dayKey()).level != null) say('どのタイプの疲れかな？');
  }, 2900); });
  if (navigator.vibrate) navigator.vibrate(30);
}
// ※ lostpointercapture は環境によって押した直後に誤発火して記録が消えることがあるので使わない
['pointerup', 'pointercancel'].forEach(ev => holdBtn.addEventListener(ev, endHold));
holdBtn.addEventListener('contextmenu', e => e.preventDefault());

// --- 体/頭/気持ち ---
document.querySelectorAll('.chips [data-kind]').forEach(b =>
  b.addEventListener('click', () => { setRec(dayKey(), { kind: b.dataset.kind }); renderRecord();
    const r = getRec(dayKey());
    say('教えてくれてありがとう。' + KIND_LINES[b.dataset.kind][tier(r.level)]);   // お礼＋記録（種類×疲労度）への感想
  }));

// --- なおす（睡眠・メモは残す） ---
$('#undo').addEventListener('click', () => {
  clearTimeout(askTimer); pendingAsk = false;
  setRec(dayKey(), { level: null, kind: null });
  renderRecord();
  say('もう一度、長押しでどうぞ。');
});

// --- 睡眠 ---
// 「時間」ボタンを押すと、寝た時間・起きた時間のポップアップ
$('#btnTime').addEventListener('click', () => openSleep());
function openSleep() {
  const r = getRec(dayKey());
  const box = $('#sleepCard');
  box.innerHTML = `
    <h2>睡眠時間</h2>
    <label>寝た時間 <input id="sBed" class="pf" type="time"></label>
    <label>起きた時間 <input id="sWake" class="pf" type="time"></label>
    <div id="sResult" class="sres"></div>
    <div class="btns"><button id="sSave" class="main">保存</button><button id="sClear">消す</button></div>
    <div class="btns"><button id="sClose">閉じる</button></div>`;
  $('#sBed').value = r.sleep_time || '';
  $('#sWake').value = r.wake_time || '';
  const show = () => {
    const m = sleepMinutes($('#sBed').value, $('#sWake').value);
    $('#sResult').innerHTML = m != null ? `睡眠時間　<b>${durText(m)}</b>` : '寝た時間と起きた時間を入れると、<br>睡眠時間が出るよ';
  };
  show();
  $('#sBed').addEventListener('input', show); $('#sWake').addEventListener('input', show);
  $('#sBed').addEventListener('change', show); $('#sWake').addEventListener('change', show);
  $('#sSave').addEventListener('click', () => { setRec(dayKey(), { sleep_time: $('#sBed').value || null, wake_time: $('#sWake').value || null }); closeSheet(); renderRecord(); });
  $('#sClear').addEventListener('click', () => { setRec(dayKey(), { sleep_time: null, wake_time: null }); closeSheet(); renderRecord(); });
  $('#sClose').addEventListener('click', closeSheet);
  openSheet('sleep');
}
// 寝坊した／してない：もう一度押すと未回答に戻る。押すとぷるんと動いて、選んだときは小さな星が散る
function popBtn(btn, selected) {
  btn.classList.remove('pop'); void btn.offsetWidth; btn.classList.add('pop');   // アニメを最初からやり直す
  setTimeout(() => btn.classList.remove('pop'), 480);
  if (selected) sparkle(btn);
}
function sparkle(btn) {
  const cx = btn.offsetLeft + btn.offsetWidth / 2, cy = btn.offsetTop + btn.offsetHeight / 2;   // ステージ内の座標
  for (let i = 0; i < 6; i++) {
    const size = 12 + Math.random() * 8;
    const s = document.createElement('span');
    s.className = 'fly';
    s.innerHTML = starSvg(i % 2 ? 'grad' : 'white');
    s.style.width = s.style.height = size + 'px';
    s.style.left = (cx - size / 2) + 'px'; s.style.top = (cy - size / 2) + 'px';
    $('#content').appendChild(s);
    const ang = (Math.PI * 2 * i) / 6 + Math.random() * 0.6 - 0.3;     // 6方向にぱっと散る
    const dist = 34 + Math.random() * 22;
    const a = s.animate([
      { transform: 'translate(0,0) scale(.3) rotate(0deg)', opacity: 1 },
      { transform: `translate(${Math.cos(ang) * dist}px, ${Math.sin(ang) * dist}px) scale(1) rotate(${Math.random() * 120 - 60}deg)`, opacity: 0 }
    ], { duration: 600, easing: 'cubic-bezier(.2,.8,.3,1)' });
    a.onfinish = () => s.remove();
    setTimeout(() => s.remove(), 800);
  }
}
$('#overYes').addEventListener('click', () => {
  const on = getRec(dayKey()).overslept !== true;
  setRec(dayKey(), { overslept: on ? true : null }); renderRecord(); popBtn($('#overYes'), on);
});
$('#overNo').addEventListener('click', () => {
  const on = getRec(dayKey()).overslept !== false;
  setRec(dayKey(), { overslept: on ? false : null }); renderRecord(); popBtn($('#overNo'), on);
});

// --- メモ（入力するたびに保存） ---
$('#memo').addEventListener('input', e => { setRec(dayKey(), { memo: e.target.value.trim() ? e.target.value : null }); });

// ---------- 履歴画面（カレンダー） ----------
let vy, vm, selected = null;

function initMonth() { const [y, m] = dayKey().split('-'); vy = +y; vm = +m; }

// ---------- タスク（課題）----------
// db.tasks = [{ id, title, due_date:'YYYY-MM-DD', note, done }]
const parseK = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d, 12); };   // 正午で作ると夏時間などでズレない
const daysBetween = (a, b) => Math.round((parseK(b) - parseK(a)) / 86400000);                          // a から b まで何日あるか
const mdw = k => `${+k.slice(5, 7)}/${+k.slice(8, 10)}（${'日月火水木金土'[parseK(k).getDay()]}）`;
function dueLabel(due) {
  const n = daysBetween(dayKey(), due);
  return n === 0 ? '今日' : n > 0 ? `あと${n}日` : `${-n}日すぎた`;
}
// その日に関係するタスク：締切当日(due)／3日前〜前日(warn・あとN日)／締切の翌日(rest・自動の休息日)
function dayTaskItems(k) {
  const today = dayKey(), items = [];
  db.tasks.forEach(t => {
    const diff = daysBetween(k, t.due_date);
    if (diff === 0) items.push({ t, kind: 'due', n: 0 });
    else if (diff >= 1 && diff <= 3 && !t.done && k >= today) items.push({ t, kind: 'warn', n: diff });   // 完了ずみ・過ぎた日は警告しない
    else if (diff === -1) items.push({ t, kind: 'rest', n: 0 });
  });
  const pri = { due: 0, warn: 1, rest: 2 };
  return items.sort((a, b) => pri[a.kind] - pri[b.kind] || a.n - b.n);
}
const WARN_ALPHA = { 3: 0.3, 2: 0.5, 1: 0.7 };        // 締切が近いほど濃く

// ---------- 履歴（カレンダー） ----------
function renderHistory() {
  const today = dayKey();
  const [ty, tm] = today.split('-').map(Number);
  $('#calYear').textContent = vy;
  $('#calMonth').textContent = vm;                   // 大きな月の数字（「12」など）
  $('#nextM').disabled = ((vy * 12 + vm) - (ty * 12 + tm) >= 12);   // 月送りは1年先まで（タスクは先の日にもあるので）

  const first = new Date(vy, vm - 1, 1).getDay();
  const days = new Date(vy, vm, 0).getDate();
  const rows = Math.ceil((first + days) / 7);        // 4〜6段。枠の高さは同じで、段の数に合わせてマスが伸び縮みする
  const g = $('#grid'); g.innerHTML = '';
  g.style.setProperty('--rows', rows);
  for (let i = 0; i < rows * 7; i++) {
    const d = i - first + 1;
    const lastRow = i >= (rows - 1) * 7 ? ' last' : '';
    if (d < 1 || d > days) {                         // 月の前後の空きマス（薄く出す）
      const e = document.createElement('div'); e.className = 'cell pad' + lastRow; g.appendChild(e); continue;
    }
    const k = `${vy}-${pad(vm)}-${pad(d)}`;
    const r = db.records[k];
    const c = document.createElement('button');
    c.style.setProperty('--lv', (r && r.level != null ? r.level : 0) + '%');
    const marks = (r && (r.sleep_time || r.wake_time) ? '☾' : '') + (r && r.memo ? '✎' : '');

    // タスクの印
    const items = dayTaskItems(k);
    const due = items.some(x => x.kind === 'due' && !x.t.done);
    const warn = items.filter(x => x.kind === 'warn').reduce((m, x) => Math.min(m, x.n), 99);
    const rest = items.some(x => x.kind === 'rest');
    let cls = 'cell' + lastRow + (k === today ? ' today' : '') + (k === selected ? ' sel' : '');
    let chip = '';
    if (due) { c.style.setProperty('--tk', 'rgba(229,143,163,.95)'); cls += ' due'; chip = '締切'; }
    else if (warn < 99) c.style.setProperty('--tk', `rgba(229,143,163,${WARN_ALPHA[warn]})`);   // 「あとN日」はマスには書かず、押したときに吹き出しで見られる
    else if (rest) c.style.setProperty('--tk', 'rgba(203,48,224,.14)');                  // 休息日だけの日は、うすいむらさき
    if (rest) cls += ' rest';                          // 休息日は枠をむらさきに（ピンクと重なっても両方残る）
    if (chip) cls += ' hasChip';
    c.className = cls;
    c.innerHTML = `<span class="d">${d}</span>${rest ? '<span class="rmk">☾</span>' : ''}${chip ? `<span class="chip">${chip}</span>` : ''}<span class="mk">${marks}</span>`;
    c.addEventListener('click', () => { selected = k; renderHistory(); });
    g.appendChild(c);
  }
  renderBubble();
}

// 選んだ日の記録を、キャラの吹き出しに出す（「◯.◯ の記録だよ」＋疲労度／寝坊／メモの3段）
const H_TIER = { light: 'ちょっと疲れた', mid: 'まあまあ疲れた', heavy: 'かなり疲れた', max: 'へとへと' };
const H_KIND = { body: '体が疲れていたよ', mind: '頭が疲れていたよ', heart: '気持ちが疲れていたよ' };
const PEN = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M3 21 L4.4 15.6 L16.6 3.4 a2 2 0 0 1 2.8 0 l1.2 1.2 a2 2 0 0 1 0 2.8 L8.4 19.6 Z" fill="#4a2424"/></svg>';
function renderBubble() {
  const t = $('#hText');
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const btn = txt => `<button id="hEdit">${txt}</button>`;
  const bind = () => {
    const e = $('#hEdit'); if (e) e.addEventListener('click', () => { if (selected) openEditor(selected); });
    t.querySelectorAll('.taskRow').forEach(x => x.addEventListener('click', () => openTasks()));   // タスクの行を押すとタスクのポップアップ
  };
  t.classList.remove('dense');
  if (!selected) { t.innerHTML = '<div class="plain">日付をタップしてね。その日の記録が見られるよ。</div>'; return; }
  const [, m, d] = selected.split('-').map(Number);
  const md = `${m}.${d}`;
  const r = db.records[selected];
  const future = selected > dayKey();
  const items = dayTaskItems(selected);

  // タスクの行（先頭の1件＋「ほかN件」）
  const taskRow = () => {
    if (!items.length) return '';
    const x = items[0], more = items.length > 1 ? `<span class="sub">ほか${items.length - 1}件</span>` : '';
    const tag = x.kind === 'due' ? `<span class="tk">${x.t.done ? '完了' : '締切'}</span>`
      : x.kind === 'warn' ? `<span class="tk warn">あと${x.n}日</span>`
      : '<span class="tk rest">休息日</span>';
    const label = x.kind === 'rest' ? `「${esc(x.t.title)}」の翌日` : esc(x.t.title);
    return `<div class="row taskRow">${tag}<span class="memo">${label}</span>${more}</div>`;
  };

  if (future) {                                       // まだ先の日：記録はまだ無いので、タスクだけ出す
    t.innerHTML = `<div class="ttl"><span>${md} の予定だよ</span></div>` +
      (items.length ? `<div class="box">${taskRow()}</div>` : '<div class="plain">まだ先の日だよ。タスクはないよ。</div>');
    bind(); return;
  }
  if (!r) {
    t.innerHTML = `<div class="ttl"><span>${md} はまだ記録がないよ</span>${btn('記録する')}</div>` + (items.length ? `<div class="box">${taskRow()}</div>` : '');
    bind(); return;
  }
  const lv = r.level != null
    ? `疲労度：&nbsp;${H_TIER[tier(r.level)]} (${r.level})${r.kind ? '&nbsp;&nbsp;' + H_KIND[r.kind] : ''}`
    : '疲労度：&nbsp;まだ記録なし';
  const yes = r.overslept === true, no = r.overslept === false;
  const sl = sleepLabel(r), sleep = sl ? `<span class="sub">　☾ ${esc(sl)}</span>` : '';
  if (items.length) t.classList.add('dense');         // 行が4つになるときは、少しつめて吹き出しに収める
  t.innerHTML = `
    <div class="ttl"><span>${md} の記録だよ</span>${btn('記録を直す')}</div>
    <div class="box">
      <div class="row lv">${lv}</div>
      <div class="row"><span class="${yes ? 'pill' : ''}">寝坊した</span><span>・</span><span class="${no ? 'pill' : ''}">寝坊していない</span>${sleep}</div>
      <div class="row memoRow">${PEN}<span class="memo">${r.memo ? esc(r.memo.replace(/\s+/g, ' ')) : 'メモなし'}</span></div>
      ${taskRow()}
    </div>`;
  bind();
}

// ---------- 編集・データのポップアップ ----------
function openSheet(which) {
  $('#editCard').hidden = which !== 'edit';
  $('#toolsCard').hidden = which !== 'tools';
  $('#taskCard').hidden = which !== 'task';
  $('#sleepCard').hidden = which !== 'sleep';
  $('#sheet').hidden = false;
}
function closeSheet() { $('#sheet').hidden = true; }
$('#sheet').addEventListener('click', e => { if (e.target === $('#sheet')) closeSheet(); });   // 外側を押したら閉じる
$('#toolsBtn').addEventListener('click', () => openSheet('tools'));
$('#toolsClose').addEventListener('click', closeSheet);

function openEditor(k) {
  const r = getRec(k);
  const box = $('#editCard');
  box.innerHTML = `
    <h2>${k.replace(/-/g, '.')}</h2>
    <label>疲労度(0〜100) <input id="dLevel" class="pf" type="number" min="0" max="100" inputmode="numeric" style="width:90px"></label>
    <label>種類 <select id="dKind" class="pf"><option value="">なし</option><option value="body">体</option><option value="mind">頭</option><option value="heart">気持ち</option></select></label>
    <label>寝た時間 <input id="dSleep" class="pf" type="time"></label>
    <label>起きた時間 <input id="dWake" class="pf" type="time"></label>
    <div id="dRes" class="sres"></div>
    <label>寝坊 <select id="dOver" class="pf"><option value="">未回答</option><option value="y">寝坊した</option><option value="n">してない</option></select></label>
    <textarea id="dMemo" class="pf" rows="3" placeholder="メモ"></textarea>
    <div class="btns"><button id="dSave" class="main">保存</button><button id="dDel">この日の記録を削除</button></div>
    <div class="btns"><button id="dClose">閉じる</button></div>`;
  $('#dLevel').value = r.level ?? '';
  $('#dKind').value = r.kind || '';
  $('#dSleep').value = r.sleep_time || '';
  $('#dWake').value = r.wake_time || '';
  const dShow = () => { const m = sleepMinutes($('#dSleep').value, $('#dWake').value); $('#dRes').innerHTML = m != null ? `睡眠時間　<b>${durText(m)}</b>` : '寝た時間と起きた時間を入れると、睡眠時間が出るよ'; };
  dShow(); ['input', 'change'].forEach(ev => { $('#dSleep').addEventListener(ev, dShow); $('#dWake').addEventListener(ev, dShow); });
  $('#dOver').value = r.overslept === true ? 'y' : r.overslept === false ? 'n' : '';
  $('#dMemo').value = r.memo || '';

  $('#dSave').addEventListener('click', () => {
    let lv = $('#dLevel').value === '' ? null : Math.max(0, Math.min(100, Math.round(+$('#dLevel').value)));
    setRec(k, {
      level: lv, kind: lv == null ? null : ($('#dKind').value || null),
      sleep_time: $('#dSleep').value || null, wake_time: $('#dWake').value || null, overslept: ({ y: true, n: false })[$('#dOver').value] ?? null,
      memo: $('#dMemo').value.trim() ? $('#dMemo').value : null
    });
    closeSheet(); renderHistory();
  });
  $('#dDel').addEventListener('click', () => {
    if (!confirm('この日の記録を削除しますか？')) return;
    delete db.records[k]; persist(); closeSheet(); renderHistory();
  });
  $('#dClose').addEventListener('click', closeSheet);
  openSheet('edit');
}

// ---------- タスクのポップアップ（追加・直す・完了・削除）----------
$('#taskBtn').addEventListener('click', () => openTasks());
function openTasks(editId = null) {
  const box = $('#taskCard');
  const t0 = editId ? db.tasks.find(t => t.id === editId) : null;
  const today = dayKey();
  box.innerHTML = `
    <h2>${t0 ? 'タスクを直す' : 'タスクを追加'}</h2>
    <label>タスク名 <input id="tTitle" class="pf" type="text" maxlength="40" placeholder="例：レポート" style="flex:1;min-width:0"></label>
    <label>締切日 <input id="tDue" class="pf" type="date"></label>
    <label>メモ <input id="tNote" class="pf" type="text" maxlength="60" placeholder="なくてもOK" style="flex:1;min-width:0"></label>
    <div class="btns"><button id="tSave" class="main">${t0 ? '保存' : '追加'}</button>${t0 ? '<button id="tCancel">やめる</button>' : ''}</div>
    <h3>タスク一覧</h3>
    <div id="tList"></div>
    <div class="btns"><button id="tClose">閉じる</button></div>`;
  $('#tTitle').value = t0 ? t0.title : '';
  $('#tDue').value = t0 ? t0.due_date : (selected && selected >= today ? selected : today);   // 選んでいる日（先の日なら）を初期値に
  $('#tNote').value = t0 ? (t0.note || '') : '';

  const list = () => {
    const L = $('#tList');
    const ts = [...db.tasks].sort((a, b) => (a.done - b.done) || (a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 : 0));
    if (!ts.length) { L.innerHTML = '<div class="tempty">まだタスクはないよ。</div>'; return; }
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    L.innerHTML = ts.map(t => `
      <div class="titem${t.done ? ' done' : ''}" data-id="${t.id}">
        <button class="tchk" aria-label="完了">${t.done ? '✓' : ''}</button>
        <div class="tmain"><b>${esc(t.title)}</b><small>${mdw(t.due_date)}　${t.done ? '完了' : dueLabel(t.due_date)}${t.note ? '　' + esc(t.note) : ''}</small></div>
        <button class="ted" aria-label="直す">✎</button><button class="tdel" aria-label="削除">✕</button>
      </div>`).join('');
  };
  list();

  $('#tList').addEventListener('click', e => {
    const row = e.target.closest('.titem'); if (!row) return;
    const t = db.tasks.find(x => x.id === row.dataset.id); if (!t) return;
    if (e.target.closest('.tchk')) { t.done = !t.done; persist(); list(); renderHistory(); }
    else if (e.target.closest('.ted')) openTasks(t.id);
    else if (e.target.closest('.tdel')) {
      if (!confirm(`「${t.title}」を削除しますか？`)) return;
      db.tasks = db.tasks.filter(x => x.id !== t.id); persist();
      if (editId === t.id) openTasks(); else { list(); }
      renderHistory();
    }
  });
  $('#tSave').addEventListener('click', () => {
    const title = $('#tTitle').value.trim(), due = $('#tDue').value, note = $('#tNote').value.trim();
    if (!title) { alert('タスク名を入れてね'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) { alert('締切日を入れてね'); return; }
    if (t0) Object.assign(t0, { title, due_date: due, note });
    else db.tasks.push({ id: 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), title, due_date: due, note, done: false });
    persist();
    const [y, m] = due.split('-').map(Number); vy = y; vm = m; selected = due;     // 締切の月に移って、その日を選ぶ
    renderHistory();
    openTasks();                                                                    // 入力欄を空にして、一覧を更新
  });
  if ($('#tCancel')) $('#tCancel').addEventListener('click', () => openTasks());
  $('#tClose').addEventListener('click', closeSheet);
  openSheet('task');
}

$('#prevM').addEventListener('click', () => { vm--; if (vm < 1) { vm = 12; vy--; } renderHistory(); });
$('#nextM').addEventListener('click', () => { vm++; if (vm > 12) { vm = 1; vy++; } renderHistory(); });

// カレンダーを左右になぞっても月が変わる（右へなぞる＝前の月 / 左へなぞる＝次の月）
(() => {
  const el = $('#view-history'); let sx = null, sy = 0;
  el.addEventListener('pointerdown', e => { sx = e.clientX; sy = e.clientY; });
  el.addEventListener('pointerup', e => {
    if (sx == null) return;
    const dx = e.clientX - sx, dy = e.clientY - sy; sx = null;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    (dx > 0 ? $('#prevM') : $('#nextM')).click();
  });
})();

// ---------- JSON 書き出し / 読み込み ----------
$('#export').addEventListener('click', () => {
  const data = { version: 2, records: Object.values(db.records).sort((a, b) => a.day_key < b.day_key ? -1 : 1), tasks: db.tasks };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `fatigue-${dayKey().replace(/-/g, '')}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('#importBtn').addEventListener('click', () => $('#importFile').click());
$('#importFile').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    const list = Array.isArray(j) ? j : (j.records || []);
    const ok = list.filter(r => r && /^\d{4}-\d{2}-\d{2}$/.test(r.day_key));
    const tasks = (Array.isArray(j.tasks) ? j.tasks : []).filter(t => t && t.id && t.title && /^\d{4}-\d{2}-\d{2}$/.test(t.due_date));
    if (!ok.length && !tasks.length) throw new Error('empty');
    if (!confirm(`${ok.length}日分の記録と、${tasks.length}件のタスクを読み込みます。同じ日の記録・同じタスクは上書きされます。`)) return;
    ok.forEach(r => { db.records[r.day_key] = { ...blank(r.day_key), ...r }; });
    tasks.forEach(t => {
      const n = { id: String(t.id), title: String(t.title), due_date: t.due_date, note: t.note || '', done: !!t.done };
      const i = db.tasks.findIndex(x => x.id === n.id);
      if (i >= 0) db.tasks[i] = n; else db.tasks.push(n);
    });
    persist(); renderHistory(); renderRecord();
    alert('読み込みました');
  } catch (err) { alert('読み込めませんでした。書き出したJSONファイルを選んでください。'); }
  e.target.value = '';
});

// ---------- 動作確認用サンプル（仕様書の既存データ） ----------
$('#sample').addEventListener('click', () => {
  const S = [
    { day_key: '2026-11-10', level: 83, kind: 'mind', sleep_time: '01:30', overslept: true, memo: null },
    { day_key: '2026-11-11', level: 77, kind: 'mind', sleep_time: '01:29', overslept: false, memo: 'なんか気持ち悪い、腹が。寝た時間より遅くなりそう' },
    { day_key: '2026-11-12', level: 65, kind: 'body', sleep_time: '19:46', overslept: false, memo: '←生理やないかーい！' }
  ];
  S.forEach(r => { if (!db.records[r.day_key]) db.records[r.day_key] = r; });
  persist(); renderHistory();
});

// ---------- 画面切り替え（上のピル：左=記録 / 右=カレンダー）＋ページをめくる演出 ----------
// ノートのページの中身（右の端をとじ目にして、紙が1枚めくれる）
const PAGE = { l: 38, t: 132, r: 402, b: 782 };       // めくる紙の範囲（ステージ内のピクセル）
const FLIP_MS = 800;                                    // めくる時間(ms)。長くするとゆっくりになる
const FLIP_DEG = 112;                                   // どこまで起こすか。90度を過ぎると紙は画面の外へ出ていく
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let flipping = false;

const currentView = () => $('#view-record').hidden ? 'history' : 'record';

// 画面を切り替える（演出なし）
function applyView(v) {
  $('#navImg').src = v === 'record' ? 'assets/nav-record.png' : 'assets/nav-calendar.png';
  $('#view-record').hidden = v !== 'record';
  $('#view-history').hidden = v !== 'history';
  closeSheet();
  if (v === 'history') { Object.values(V).forEach(x => x.pause()); initMonth(); selected = dayKey(); renderHistory(); }
  else { renderRecord(); if (catState) switchTo(catState); }
}

// めくる紙を作る：ページの中身をそっくりコピーして、表（絵）と裏（白い紙）をつける
function makeLeaf(viewEl) {
  const leaf = document.createElement('div');
  leaf.className = 'leaf';
  Object.assign(leaf.style, { left: PAGE.l + 'px', top: PAGE.t + 'px', width: (PAGE.r - PAGE.l) + 'px', height: (PAGE.b - PAGE.t) + 'px' });

  const front = document.createElement('div'); front.className = 'face front';
  front.style.backgroundPosition = `${-PAGE.l}px ${-PAGE.t}px`;           // ノート絵（リボン・罫線）の同じ場所を切り出す
  const holder = document.createElement('div'); holder.className = 'holder';
  holder.style.left = -PAGE.l + 'px'; holder.style.top = -PAGE.t + 'px';

  const copy = viewEl.cloneNode(true);
  copy.removeAttribute('id'); copy.hidden = false;
  // 入力欄の中身・動画・キャラは、そのままではコピーされないので整える（カレンダーのページには無いものは何もしない）
  const srcMemo = viewEl.querySelector('textarea'), cpMemo = copy.querySelector('textarea');
  if (srcMemo && cpMemo) cpMemo.value = srcMemo.value;
  copy.querySelectorAll('video').forEach(v => v.remove());
  copy.querySelectorAll('#catStill').forEach(i => { i.style.opacity = 1; });
  holder.appendChild(copy);

  const shade = document.createElement('div'); shade.className = 'shade';
  front.append(holder, shade);
  const back = document.createElement('div'); back.className = 'face back';
  leaf.append(front, back);
  leaf._shade = shade;
  return leaf;
}

// とじ目（右端）を軸に、from度 → to度 まわす。90度のあたりで紙が立って、影がいちばん濃くなる
function turn(leaf, from, to) {
  const rot = d => `rotateY(${d}deg)`;
  const lift = to > from;                       // true=めくって離れていく / false=戻ってくる
  leaf._shade.animate(lift ? [{ opacity: 0 }, { opacity: .5, offset: .7 }, { opacity: .6 }]
                           : [{ opacity: .6 }, { opacity: .5, offset: .3 }, { opacity: 0 }],
    { duration: FLIP_MS, easing: 'linear', fill: 'forwards' });
  return leaf.animate([{ transform: rot(from) }, { transform: rot(to) }],
    { duration: FLIP_MS, easing: lift ? 'cubic-bezier(.45,.02,.65,1)' : 'cubic-bezier(.35,0,.55,.98)', fill: 'forwards' }).finished;
}

// ページめくり：カレンダーは「右から左へ重なってくる側」のページ
//   記録 → カレンダー：カレンダーのページが右から起き上がって、記録のページにかぶさる
//   カレンダー → 記録：カレンダーのページが、とじ目を軸に右へめくれて、下から記録のページが出てくる
async function switchView(v) {
  if (flipping || v === currentView()) return;
  if (reduceMotion.matches) { applyView(v); return; }
  flipping = true;
  const layer = $('#flipLayer');
  let leaf;
  try {
    if (v === 'history') {
      initMonth(); selected = dayKey(); renderHistory();   // カレンダーのページを先に整える（まだ表には出さない）
      leaf = makeLeaf($('#view-history'));
      leaf.style.transform = `rotateY(${FLIP_DEG}deg)`;    // 最初は右の外に開いた状態
      layer.appendChild(leaf);
      $('#navImg').src = 'assets/nav-calendar.png';
      await turn(leaf, FLIP_DEG, 0);
      applyView('history');                                // かぶさり終わったら、本物のカレンダーページに入れ替え
    } else {
      leaf = makeLeaf($('#view-history'));                 // いまのカレンダーページをコピー
      layer.appendChild(leaf);
      applyView('record');                                 // 下では、もう記録ページに入れ替わっている
      await turn(leaf, 0, FLIP_DEG);
    }
  } catch (_) { applyView(v); }
  if (leaf) leaf.remove();
  flipping = false;
}
document.querySelectorAll('#nav button').forEach(b => b.addEventListener('click', () => switchView(b.dataset.view)));

// 7時をまたいだら日付を更新
document.addEventListener('visibilitychange', () => { if (!document.hidden && shownKey !== dayKey()) renderRecord(); });

// ---------- 起動 ----------
renderRecord();
switchTo('talk');                  // ふだんはしゃべる動画。まばたきは ときどき挟む
say('今日もおつかれさま。');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
