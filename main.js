// 遊戲流程：畫面切換、武器、單人波次、雙人回合
import { openCamera, closeCamera, reviveCamera, cameraOn, askMotion } from './sense.js';
import * as world from './world.js';
import { sfx, wakeAudio } from './sound.js';
import { loadDetector, startWatching, stopWatching, checkShot } from './detect.js';
import { net, host, join, leave } from './net.js';

const $ = id => document.getElementById(id);

// ==== 想調整手感，改這裡 ====
const GUNS = {
  rifle: { name: '連發槍', mag: 24, gap: 0.16, reload: 1.3, dmg: 14, duo: { head: 16, body: 10, leg: 6 } },
  cannon: { name: '重砲', mag: 5, gap: 0.85, reload: 1.9, dmg: 60, duo: { head: 45, body: 32, leg: 18 } },
};
const SHIELD = { time: 3, refill: 0.3 }; // 可舉盾秒數、每秒回充比例
const ROUNDS_TO_WIN = 3;

let mode = 'solo', live = false, pausedSolo = false;
const me = {};
const show = s => {
  document.body.dataset.screen = s;
  const menuLike = ['menu'].includes(s);
  world.showDemo(menuLike);
  world.showGun(me.gun, s === 'hud');
};

function resetPlayer() {
  Object.assign(me, { hp: 100, gun: me.gun || 'rifle', ammo: { rifle: GUNS.rifle.mag, cannon: GUNS.cannon.mag }, cool: 0, reload: 0, energy: 1, firing: false, shield: false, worn: false, hurt: 0 });
  world.showGun(me.gun); world.dipGun(false);
}
resetPlayer();

// ---- 武器 ----
function tryFire() {
  const g = GUNS[me.gun];
  if (!live || me.cool > 0 || me.reload > 0 || me.shield) return;
  if (me.ammo[me.gun] <= 0) { startReload(); return; }
  me.ammo[me.gun]--; me.cool = g.gap;
  sfx[me.gun]();
  spread = me.gun === 'cannon' ? 18 : 9;
  if (mode === 'solo') {
    const r = world.shoot(g.dmg);
    world.shootFx(me.gun, r?.dist ?? 14);
    if (r) soloHit(r);
  } else {
    world.shootFx(me.gun);
    net.send({ t: 'shot', g: me.gun });
    const round = duo.round, gun = me.gun;
    checkShot().then(r => {
      if (!r.zone || round !== duo.round) return;
      net.send({ t: 'hit', z: r.zone, g: gun, r: round });
    });
  }
  if (me.ammo[me.gun] === 0) startReload();
}
function startReload() {
  const g = GUNS[me.gun];
  if (!live || me.reload > 0 || me.ammo[me.gun] === g.mag) return;
  me.reload = g.reload; world.dipGun(true); sfx.reload();
}
function swap() {
  if (!live) return;
  me.gun = me.gun === 'rifle' ? 'cannon' : 'rifle';
  me.reload = 0; me.cool = 0.25; world.dipGun(false); world.showGun(me.gun); sfx.empty();
  if (me.ammo[me.gun] === 0) startReload();
}
function takeHit(dmg) { // 回傳是否擋下
  if (!live) return true;
  if (me.shield) { me.energy = Math.max(0, me.energy - 0.08); sfx.block(); return true; }
  me.hp = Math.max(0, me.hp - dmg); me.hurt = 1; sfx.hurt();
  return false;
}

// ---- 單人 ----
const solo = {};
const bestScore = () => { try { return +localStorage.getItem('cambattle-best') || 0; } catch { return 0; } };
function startSolo() {
  mode = 'solo'; world.clearWorld(); resetPlayer(); closeMenuTimers();
  Object.assign(solo, { score: 0, wave: 0, kills: 0, queue: [], spawnT: 0, combo: 0, comboT: 0, rest: 0 });
  pausedSolo = false; live = true;
  show('hud'); nextWave();
}
function nextWave() {
  const n = ++solo.wave;
  solo.queue = Array.from({ length: 2 + n }, (_, i) => (n >= 2 && i % 3 === 2 ? 'gunner' : 'scout'));
  if (n % 4 === 0) for (let i = 0; i < n / 4; i++) solo.queue.push('tank');
  solo.spawnT = 1.4; solo.rest = 0;
  banner(`第 ${n} 波`, n % 4 === 0 ? '重裝機出現' : n === 1 ? '轉身瞄準，按住開火' : '', 1.8); sfx.go();
}
function soloHit(r) {
  if (r.bolt) { pop('擋下'); sfx.hit(); solo.score += 20; return; }
  if (!r.kill) { pop(r.dmg); sfx.hit(); return; }
  solo.kills++; solo.combo = solo.comboT > 0 ? solo.combo + 1 : 1; solo.comboT = 3;
  const pts = r.pts * Math.min(5, solo.combo);
  solo.score += pts; pop(solo.combo > 1 ? `${pts}（連擊 ${solo.combo}）` : pts, true);
}
world.setHurtHandler(d => { if (!takeHit(d) && me.hp <= 0) endSolo(); });
function stepSolo(dt) {
  solo.comboT -= dt; solo.spawnT -= dt;
  const alive = world.enemies().length;
  if (solo.queue.length && solo.spawnT <= 0 && alive < Math.min(6, 2 + solo.wave)) {
    world.spawn(solo.queue.shift(), solo.wave); solo.spawnT = 0.9;
  }
  if (!solo.queue.length && !alive) {
    if (!solo.rest) { solo.rest = 2; me.hp = Math.min(100, me.hp + 25); banner('清空', '生命 +25', 1.6); }
    solo.rest -= dt;
    if (solo.rest <= 0) nextWave();
  }
}
function endSolo() {
  live = false; me.firing = me.shield = false;
  const old = bestScore(), best = solo.score > old;
  if (best) try { localStorage.setItem('cambattle-best', solo.score); } catch {}
  sfx.lose(); $('overT').textContent = `${solo.score} 分`;
  $('overS').textContent = `撐到第 ${solo.wave} 波，擊落 ${solo.kills} 架。${best ? '新紀錄！' : `最佳紀錄 ${old} 分。`}`;
  later(() => show('over'), 700);
}

// ---- 雙人 ----
const duo = { round: 0 };
const say = s => { $('roomMsg').textContent = s; };
function openRoom() {
  mode = 'duo'; show('room');
  $('roomPick').hidden = false; $('roomWait').hidden = true; say('');
  loadDetector().catch(() => {}); // 先在背景載入辨識模型
  const code = new URLSearchParams(location.search).get('room');
  if (/^\d{5}$/.test(code || '')) $('code').value = code;
}
net.onOpen = async () => {
  Object.assign(duo, { mine: 0, theirs: 0, round: 0, meReady: false, youReady: false, foeHp: 100, matchOver: false });
  say('已連上對手，正在載入人體辨識…');
  try { await loadDetector(); } catch { leave(); return roomFail('辨識模型載入失敗，請檢查網路後再試。'); }
  ready();
};
function ready() {
  duo.meReady = true; net.send({ t: 'ready' });
  say(duo.youReady ? '準備開始' : '等待對手準備好…');
  bothReady();
}
function bothReady() {
  if (!net.isHost || !duo.meReady || !duo.youReady) return;
  duo.meReady = duo.youReady = false;
  duo.mine = duo.theirs = 0;
  beginRound(duo.round + 1);
}
function beginRound(n) { // 只有房主呼叫
  net.send({ t: 'round', n, a: duo.theirs, b: duo.mine });
  runRound(n);
}
function runRound(n) {
  closeMenuTimers(); world.clearWorld(); resetPlayer();
  Object.assign(duo, { round: n, foeHp: 100, iDied: false, foeDied: false, deciding: false, matchOver: false });
  live = false; show('hud');
  startWatching(seen);
  let c = 3;
  const count = () => {
    if (c) { banner(String(c), c === 3 ? '拉開距離，找好掩護' : '', 1); sfx.tick(); c--; later(count, 1000); }
    else { live = true; banner('開戰', '', 0.8); sfx.go(); }
  };
  count();
}
function roundOver() {
  live = false; me.firing = me.shield = false;
  const both = duo.iDied && duo.foeDied;
  banner(both ? '同時倒下' : duo.iDied ? '你被擊倒' : '擊倒對手', `${duo.mine} 比 ${duo.theirs}`, 4);
  if (net.isHost && !duo.deciding) {
    duo.deciding = true;
    later(() => {
      if (Math.max(duo.mine, duo.theirs) >= ROUNDS_TO_WIN) { net.send({ t: 'end', a: duo.theirs, b: duo.mine }); endDuo(); }
      else beginRound(duo.round + 1);
    }, 3500);
  }
}
function endDuo() {
  stopWatching(); live = false; duo.matchOver = true;
  const d = duo.mine - duo.theirs;
  $('overT').textContent = d > 0 ? '你贏了' : d < 0 ? '對手獲勝' : '平手';
  $('overS').textContent = `${duo.mine} 比 ${duo.theirs}`;
  $('again').disabled = false; d >= 0 ? sfx.win() : sfx.lose();
  show('over');
}
net.onData = m => {
  if (m.t === 'ready') {
    duo.youReady = true;
    if (duo.matchOver && !duo.meReady) $('overS').textContent = '對手想再來一場';
    bothReady();
  } else if (m.t === 'round' && !net.isHost) { duo.mine = +m.a || 0; duo.theirs = +m.b || 0; duo.meReady = duo.youReady = false; runRound(+m.n); }
  else if (m.t === 'end' && !net.isHost) { duo.mine = +m.a || 0; duo.theirs = +m.b || 0; endDuo(); }
  else if (m.t === 'shot') { if (live) sfx.enemy(); }
  else if (m.t === 'hit') {
    const dmg = GUNS[m.g]?.duo[m.z];
    if (!dmg || m.r !== duo.round || !live) return;
    const blocked = takeHit(dmg);
    net.send({ t: 'res', hp: me.hp, z: m.z, dmg, blocked });
    if (me.hp <= 0 && !duo.iDied) { duo.iDied = true; duo.theirs++; net.send({ t: 'dead', r: duo.round }); roundOver(); }
  } else if (m.t === 'res') {
    duo.foeHp = +m.hp || 0;
    if (m.blocked) { pop('被擋下'); sfx.block(); }
    else { pop(m.z === 'head' ? `爆頭 ${+m.dmg}` : +m.dmg, m.z === 'head'); sfx[m.z === 'head' ? 'head' : 'hit'](); }
  } else if (m.t === 'dead' && m.r === duo.round && !duo.foeDied) { duo.foeDied = true; duo.foeHp = 0; duo.mine++; roundOver(); }
};
function roomFail(msg) {
  stopWatching(); live = false; closeMenuTimers();
  openRoom(); say(msg);
}
net.onLost = () => roomFail('和對手的連線中斷了，請重新開房。');
net.onError = roomFail;

// 看到對手時，在頭上顯示血量
function seen(r) {
  const tag = $('tag');
  $('cross').classList.toggle('on', !!r.zone);
  if (!r.person || !live) { tag.style.opacity = 0; return; }
  const v = $('cam'), k = Math.max(innerWidth / v.videoWidth, innerHeight / v.videoHeight);
  const y = Math.max(70, innerHeight / 2 + r.top.y * k - 44);
  tag.style.transform = `translate(${innerWidth / 2 + r.top.x * k}px,${y}px)`;
  tag.style.opacity = 1;
  tag.querySelector('b').textContent = `對手 ${duo.foeHp}`;
  tag.querySelector('i').style.width = duo.foeHp + '%';
}

// ---- 介面 ----
let spread = 0, bannerT = 0, timers = [];
const later = (f, ms) => timers.push(setTimeout(f, ms));
const closeMenuTimers = () => { timers.forEach(clearTimeout); timers = []; };
function banner(a, b, sec) {
  const el = $('banner'); el.textContent = a;
  if (b) { const s = document.createElement('small'); s.textContent = b; el.append(s); }
  bannerT = sec;
}
function pop(text, big) {
  const p = document.createElement('div');
  p.className = 'pop' + (big ? ' head' : ''); p.textContent = text;
  p.onanimationend = () => p.remove();
  $('pops').append(p);
}
const set = (el, k, v) => { if (el[k] !== v) el[k] = v; };
const rctx = $('radar').getContext('2d');
function drawRadar() {
  const c = rctx, R = 84, yaw = world.yawNow();
  c.clearRect(0, 0, 168, 168);
  c.fillStyle = '#16181dcc'; c.beginPath(); c.arc(R, R, 82, 0, 7); c.fill();
  c.fillStyle = '#ffffff30'; c.beginPath(); c.moveTo(R, R); c.arc(R, R, 82, -Math.PI / 2 - 0.35, -Math.PI / 2 + 0.35); c.fill();
  for (const e of world.enemies()) {
    const a = e.az - yaw - Math.PI / 2, d = e.dist * 11;
    c.fillStyle = e.fireT < 0.6 ? '#fff' : e.kind === 'tank' ? '#5b98ff' : '#ffd21f';
    c.beginPath(); c.arc(R + Math.cos(a) * d, R + Math.sin(a) * d, e.kind === 'tank' ? 11 : 8, 0, 7); c.fill();
  }
  c.fillStyle = '#fff'; c.beginPath(); c.arc(R, R, 6, 0, 7); c.fill();
  // 畫面外飛來的光彈，用左右箭頭提醒
  let L = 0, Rt = 0;
  for (const a of world.incoming()) {
    const d = Math.atan2(Math.sin(a - yaw), Math.cos(a - yaw));
    if (d < -0.35) L = 1; else if (d > 0.35) Rt = 1;
  }
  $('arrowL').style.opacity = L; $('arrowR').style.opacity = Rt;
}
function drawHud() {
  const hp = Math.round(me.hp), e = Math.round(me.energy * 100) + '%';
  $('hp').style.width = hp + '%'; $('hp').classList.toggle('low', hp <= 30); set($('hpn'), 'textContent', String(hp));
  set($('ammo'), 'textContent', me.reload > 0 ? '…' : String(me.ammo[me.gun])); set($('wname'), 'textContent', GUNS[me.gun].name);
  set($('mid'), 'textContent', mode === 'solo' ? `${solo.score} 分\n第 ${solo.wave} 波` : `${duo.mine} : ${duo.theirs}`);
  $('shield').style.setProperty('--e', e);
  $('shieldfx').style.opacity = me.shield ? 1 : 0; $('hurt').style.opacity = me.hurt;
  $('cross').style.setProperty('--s', spread + 'px');
  $('radar').hidden = mode !== 'solo';
  $('pause').hidden = false;
  if (mode === 'solo') drawRadar(); else { $('arrowL').style.opacity = $('arrowR').style.opacity = 0; }
  if (mode === 'solo') { $('tag').style.opacity = 0; $('cross').classList.remove('on'); }
}

// ---- 主迴圈 ----
let prev = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
  const inHud = document.body.dataset.screen === 'hud';
  if (live && !pausedSolo) {
    me.cool -= dt;
    if (me.reload > 0 && (me.reload -= dt) <= 0) { me.ammo[me.gun] = GUNS[me.gun].mag; world.dipGun(false); }
    me.shield = me.wantShield && !me.worn && me.energy > 0;
    if (me.shield) { me.energy = Math.max(0, me.energy - dt / SHIELD.time); if (me.energy === 0) me.worn = true; }
    else { me.energy = Math.min(1, me.energy + dt * SHIELD.refill); if (me.energy > 0.3) me.worn = false; }
    if (me.firing) tryFire();
    if (mode === 'solo') stepSolo(dt);
  }
  me.hurt = Math.max(0, me.hurt - dt * 2.2); spread = Math.max(0, spread - dt * 60);
  if (bannerT > 0 && (bannerT -= dt) <= 0) $('banner').textContent = '';
  if (inHud) drawHud();
  world.step(dt, now / 1000, live && !pausedSolo && mode === 'solo');
}

// ---- 按鈕 ----
const hold = (id, on, off) => {
  const b = $(id);
  b.addEventListener('pointerdown', e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch {} b.classList.add('held'); on(); });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, () => { b.classList.remove('held'); off?.(); });
};
hold('fire', () => { me.firing = true; tryFire(); }, () => { me.firing = false; });
hold('shield', () => { me.wantShield = true; }, () => { me.wantShield = false; });
hold('reload', startReload);
hold('swap', swap);

let want = 'solo';
async function enter(kind) {
  want = kind; wakeAudio();
  if (cameraOn()) return kind === 'solo' ? startSolo() : openRoom();
  $('permErr').textContent = ''; $('skipCam').hidden = true; show('perm');
}
$('goSolo').onclick = () => enter('solo');
$('goDuo').onclick = () => enter('duo');
$('goHow').onclick = () => show('how');
$('grant').onclick = async () => {
  wakeAudio();
  const moving = await askMotion(); // 要在鏡頭之前問
  try {
    await openCamera();
  } catch (e) {
    $('permErr').textContent = {
      Insecure: '鏡頭只能在 https 網址使用，請用上架後的網址開啟。',
      NotAllowedError: '鏡頭權限被拒絕了。請點網址列旁的選單，進「網站設定」把相機改成允許，再重新整理。',
      NotFoundError: '找不到鏡頭。',
      NotReadableError: '鏡頭正被其他 App 使用，請關掉後再試。',
    }[e.name] || '鏡頭開啟失敗，請重新整理再試。';
    $('skipCam').hidden = want !== 'solo';
    return;
  }
  world.resize(); keepAwake();
  if (want === 'solo') startSolo(); else openRoom();
  if (!moving) { if (want === 'solo') banner('沒有動作感測權限', '可以用手指拖曳畫面轉向', 4); }
};
$('skipCam').onclick = startSolo;
$('pause').onclick = () => {
  if (mode === 'solo') { if (!live) return; pausedSolo = true; me.firing = me.wantShield = false; }
  show('paused'); // 雙人模式不會暫停對戰
};
$('resume').onclick = () => { pausedSolo = false; show('hud'); };
$('again').onclick = () => {
  if (mode === 'solo') return startSolo();
  $('again').disabled = true; $('overS').textContent = '等待對手同意…'; ready();
};
document.querySelectorAll('[data-back]').forEach(b => {
  b.onclick = () => {
    closeMenuTimers(); stopWatching(); leave(); closeCamera(); world.clearWorld();
    live = false; pausedSolo = false; me.firing = me.wantShield = false; duo.matchOver = false; $('again').disabled = false;
    $('best').textContent = bestScore() ? `最佳紀錄 ${bestScore()} 分` : '';
    show('menu');
  };
});
$('host').onclick = () => {
  $('roomPick').hidden = true; say('正在開房…');
  host(code => { $('myCode').textContent = code; $('roomWait').hidden = false; say('等待對手加入，請停在這個畫面。'); });
};
$('joinForm').onsubmit = e => {
  e.preventDefault();
  const code = $('code').value.trim();
  if (!/^\d{5}$/.test(code)) return say('房號是 5 位數字。');
  $('code').blur(); say('正在連線…'); join(code);
};
$('share').onclick = async () => {
  const url = `${location.origin}${location.pathname}?room=${$('myCode').textContent}`;
  try {
    if (navigator.share) await navigator.share({ title: '鏡頭開戰', text: '來對戰', url });
    else { await navigator.clipboard.writeText(url); say('連結已複製，等待對手加入。'); }
  } catch {}
};

// ---- iPhone 相關 ----
async function keepAwake() { try { await navigator.wakeLock?.request('screen'); } catch {} }
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    me.firing = me.wantShield = false;
    if (mode === 'solo' && live && document.body.dataset.screen === 'hud') { pausedSolo = true; show('paused'); }
  } else { reviveCamera().catch(() => {}); if (cameraOn()) keepAwake(); wakeAudio(); }
});
$('cam').addEventListener('resize', world.resize); // 手機轉成橫向時，影片尺寸會改變
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('contextmenu', e => e.preventDefault());

$('best').textContent = bestScore() ? `最佳紀錄 ${bestScore()} 分` : '';
show('menu');
if (/[?&]room=\d{5}/.test(location.search)) enter('duo');
requestAnimationFrame(frame);

window.__game = { me, solo, duo, world }; // 除錯用
