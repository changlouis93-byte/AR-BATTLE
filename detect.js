// 雙人模式的命中判定：用 MoveNet 找出鏡頭裡的人，看準心落在哪個部位
const video = document.getElementById('cam');
const SIZE = 192;
const cv = document.createElement('canvas');
cv.width = cv.height = SIZE;
const ctx = cv.getContext('2d', { willReadFrequently: true });

let model = null, loading = null, running = false, waiting = [];

function script(src) {
  return new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = () => no(new Error('load ' + src));
    document.head.append(s);
  });
}

export function loadDetector() {
  return loading ??= (async () => {
    if (!window.tf) await script('tf.min.js');
    await tf.setBackend('webgl'); await tf.ready();
    const m = await tf.loadGraphModel('movenet-lightning.json');
    const z = tf.zeros([1, SIZE, SIZE, 3], 'int32');          // 先跑一次，避免第一槍卡頓
    const out = m.execute(z); await out.data(); tf.dispose([z, out]);
    model = m;
  })().catch(e => { loading = null; throw e; });
}

async function pose(side) {
  const vw = video.videoWidth, vh = video.videoHeight;
  ctx.drawImage(video, (vw - side) / 2, (vh - side) / 2, side, side, 0, 0, SIZE, SIZE);
  const out = tf.tidy(() => model.execute(tf.browser.fromPixels(cv).toInt().expandDims(0)));
  const d = await out.data();
  out.dispose();
  // 輸出 17 個關節 [y, x, 信心值]，換算成以準心為原點、單位為影片像素
  return Array.from({ length: 17 }, (_, i) => ({
    x: (d[i * 3 + 1] - 0.5) * side, y: (d[i * 3] - 0.5) * side, s: d[i * 3 + 2],
  }));
}

const MIN = 0.3;
const toSeg = (a, b) => { // 原點到線段 ab 的距離
  const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / L));
  return Math.hypot(a.x + t * dx, a.y + t * dy);
};

// 回傳 { person, zone: 'head' | 'body' | 'leg' | null, top: {x,y} }
export function judge(k) {
  const ok = i => k[i].s >= MIN;
  const none = { person: false, zone: null };
  if (!(ok(5) && ok(6)) || k.filter(p => p.s >= MIN).length < 5) return none;
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const sh = mid(k[5], k[6]);
  const hipsSeen = ok(11) && ok(12), hip = hipsSeen ? mid(k[11], k[12]) : null;
  // 側身時肩寬會縮小，所以也參考軀幹長度
  const w = Math.max(Math.hypot(k[5].x - k[6].x, k[5].y - k[6].y), hip ? Math.hypot(sh.x - hip.x, sh.y - hip.y) * 0.5 : 0);
  if (w < 8) return none;
  const face = [0, 1, 2, 3, 4].filter(ok).map(i => k[i]);
  const head = face.length
    ? { x: face.reduce((a, p) => a + p.x, 0) / face.length, y: face.reduce((a, p) => a + p.y, 0) / face.length }
    : { x: sh.x, y: sh.y - w * 0.6 };
  const top = { x: head.x, y: head.y - w * 0.5 };
  const bottom = hip ?? { x: sh.x, y: sh.y + w * 1.3 };
  let zone = null;
  if (Math.hypot(head.x, head.y) < w * 0.38) zone = 'head';
  else if (toSeg(sh, bottom) < w * 0.58) zone = 'body';
  else if ([[11, 13], [13, 15], [12, 14], [14, 16]].some(([a, b]) => ok(a) && ok(b) && toSeg(k[a], k[b]) < w * 0.25)) zone = 'leg';
  else if ([[5, 7], [7, 9], [6, 8], [8, 10]].some(([a, b]) => ok(a) && ok(b) && toSeg(k[a], k[b]) < w * 0.18)) zone = 'body';
  return { person: true, zone, top };
}

async function look() {
  const short = Math.min(video.videoWidth, video.videoHeight);
  if (!short) return { person: false, zone: null };
  const near = judge(await pose(short));
  if (near.person) return near;
  return judge(await pose(short * 0.42)); // 近的找不到，就放大中央再找一次遠的
}

export function startWatching(onSee) {
  if (running) return;
  running = true;
  (async () => {
    while (running) {
      const t = performance.now(), batch = waiting;
      waiting = [];
      let r = { person: false, zone: null };
      try { r = await look(); } catch (e) { console.warn('辨識失敗', e); }
      batch.forEach(f => f(r));
      if (running) onSee(r);
      await new Promise(f => setTimeout(f, Math.max(5, 70 - (performance.now() - t))));
    }
    waiting.splice(0).forEach(f => f({ person: false, zone: null }));
  })();
}
export const stopWatching = () => { running = false; };

// 開火後取下一張畫面判定，避免用到開火前的舊結果
export const checkShot = () => new Promise(f => (running ? waiting.push(f) : f({ person: false, zone: null })));
