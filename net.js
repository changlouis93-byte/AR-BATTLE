// 兩支手機的直接連線（WebRTC）。PeerJS 的公用伺服器只負責讓雙方找到彼此
const PREFIX = 'cambattle-tw-';
const OPTS = window.PEER_OPTS || {}; // 想改用自己的 PeerServer 時，在這裡填 host / port / path

let peer = null, conn = null, beat = 0, heard = 0;

export const net = {
  isHost: false,
  onOpen() {}, onData() {}, onLost() {}, onError() {},
  send(m) { if (conn?.open) conn.send(m); },
};

const WORDS = {
  'peer-unavailable': '找不到這個房間，請確認房號，並請對手停在等待畫面。',
  network: '連不上配對伺服器，請檢查網路。',
  'server-error': '配對伺服器暫時沒有回應，請稍後再試。',
  'browser-incompatible': '這個瀏覽器不支援手機互連，請用 Safari 開啟。',
};

function wire(c) {
  conn = c;
  const slow = setTimeout(() => {
    if (conn === c && !c.open) { net.onError('兩支手機連不起來。學校或公共 Wi-Fi 常會擋，請改用其中一支的個人熱點。'); leave(); }
  }, 15000);
  c.on('open', () => {
    clearTimeout(slow);
    heard = performance.now();
    let tick = heard;
    beat = setInterval(() => {
      const now = performance.now();
      if (now - tick > 3000) heard = now; // 是自己卡住（例如剛載入模型），不算對手斷線
      tick = now;
      net.send({ t: 'ping' });
      if (performance.now() - heard > 8000) lost();
    }, 1000);
    net.onOpen();
  });
  c.on('data', m => {
    heard = performance.now();
    if (m && typeof m === 'object' && m.t !== 'ping') net.onData(m);
  });
  c.on('close', () => { clearTimeout(slow); if (conn === c) lost(); });
}

function lost() {
  if (!conn) return;
  leave();
  net.onLost();
}

function fail(e) {
  if (conn?.open) return; // 已經互連，配對伺服器斷線不影響
  const msg = WORDS[e.type] || '連線失敗，請再試一次。';
  leave();
  net.onError(msg);
}

export function host(onCode, tries = 0) {
  leave();
  net.isHost = true;
  const code = String(Math.floor(10000 + Math.random() * 90000));
  const p = peer = new Peer(PREFIX + code, OPTS);
  p.on('open', () => onCode(code));
  p.on('connection', c => { if (conn) c.on('open', () => c.close()); else wire(c); });
  p.on('error', e => {
    if (p !== peer) return;
    if (e.type === 'unavailable-id' && tries < 4) host(onCode, tries + 1); else fail(e);
  });
}

export function join(code) {
  leave();
  net.isHost = false;
  const p = peer = new Peer(OPTS);
  p.on('open', () => { if (p === peer) wire(p.connect(PREFIX + code, { reliable: true })); });
  p.on('error', e => { if (p === peer) fail(e); });
}

export function leave() {
  clearInterval(beat);
  const c = conn, p = peer;
  conn = peer = null;
  c?.close();
  p?.destroy();
}
