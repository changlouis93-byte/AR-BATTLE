// 所有音效都即時合成，不需要音檔
let ac = null, noise = null;

export function wakeAudio() {
  if (!ac) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    try { navigator.audioSession.type = 'playback'; } catch {} // iPhone 靜音鍵開著也有聲音（iOS 16.4 以上）
    ac = new C();
    noise = ac.createBuffer(1, ac.sampleRate * 0.5, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ac.state !== 'running') ac.resume().catch(() => {});
}

function tone(type, from, to, dur, vol, wait = 0) {
  if (ac?.state !== 'running') return;
  const t = ac.currentTime + wait, o = ac.createOscillator(), g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(ac.destination);
  o.start(t); o.stop(t + dur);
}
function hiss(freq, dur, vol) {
  if (ac?.state !== 'running') return;
  const t = ac.currentTime, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noise; f.type = 'lowpass';
  f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(80, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f).connect(g).connect(ac.destination);
  s.start(t); s.stop(t + dur);
}

export const sfx = {
  rifle() { tone('square', 900, 180, 0.09, 0.12); hiss(4000, 0.07, 0.25); },
  cannon() { tone('sawtooth', 320, 45, 0.35, 0.3); hiss(1800, 0.35, 0.5); },
  enemy() { tone('sine', 300, 700, 0.18, 0.15); },
  hit() { tone('triangle', 1500, 1100, 0.06, 0.3); },
  head() { tone('triangle', 1700, 2400, 0.12, 0.35); },
  boom() { hiss(1400, 0.45, 0.6); tone('sine', 160, 35, 0.4, 0.4); },
  hurt() { tone('sawtooth', 220, 70, 0.22, 0.35); },
  block() { tone('sine', 500, 900, 0.15, 0.3); },
  reload() { tone('square', 300, 250, 0.04, 0.12); tone('square', 480, 420, 0.04, 0.12, 0.16); },
  empty() { tone('square', 160, 150, 0.03, 0.1); },
  tick() { tone('sine', 660, 660, 0.1, 0.25); },
  go() { tone('sine', 990, 990, 0.3, 0.3); },
  win() { [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, 0.22, 0.28, i * 0.12)); },
  lose() { [392, 330, 262].forEach((f, i) => tone('triangle', f, f * 0.97, 0.3, 0.28, i * 0.18)); },
};
