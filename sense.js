// 鏡頭畫面 + 手機轉向
import * as THREE from './three.module.min.js';

const video = document.getElementById('cam');
let stream = null;

export const cameraOn = () => !!stream && video.videoWidth > 0;

export async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: 'Insecure' });
  stream?.getTracks().forEach(t => t.stop());
  stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  video.srcObject = stream;
  await video.play();
}

export function closeCamera() {
  stream?.getTracks().forEach(t => t.stop());
  stream = null;
  video.srcObject = null;
}

// 切到別的 App 再回來時，iOS 可能會停掉鏡頭
export async function reviveCamera() {
  if (!stream) return;
  const t = stream.getVideoTracks()[0];
  if (t.readyState === 'ended') await openCamera();
  else if (video.paused) await video.play();
}

// iPhone 主鏡頭錄影時，長邊視角約 65 度。據此讓 3D 物件的大小與實景一致
const LONG_FOV = 65;
export function verticalFov(w, h) {
  const vw = video.videoWidth || w, vh = video.videoHeight || h;
  const f = Math.max(vw, vh) / 2 / Math.tan(THREE.MathUtils.degToRad(LONG_FOV / 2));
  const scale = Math.max(w / vw, h / vh);
  return THREE.MathUtils.radToDeg(2 * Math.atan(h / 2 / (f * scale)));
}

// ---- 轉向 ----
const look = new THREE.Quaternion();
const euler = new THREE.Euler(), zAxis = new THREE.Vector3(0, 0, 1), tmp = new THREE.Quaternion();
const tilt = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2); // 鏡頭在手機背面
let gyro = false, yaw = 0, pitch = 0;

// 必須在點擊事件裡最先呼叫，否則 iOS 會拒絕
export async function askMotion() {
  const D = window.DeviceOrientationEvent;
  if (D?.requestPermission) {
    try { if (await D.requestPermission() !== 'granted') return false; } catch { return false; }
  }
  window.removeEventListener('deviceorientation', onTurn);
  window.addEventListener('deviceorientation', onTurn);
  return true;
}

function onTurn(e) {
  if (!Number.isFinite(e.beta) || !Number.isFinite(e.gamma)) return; // 沒有感測器時會收到空值
  gyro = true;
  const r = THREE.MathUtils.degToRad;
  const screenAngle = r(screen.orientation?.angle ?? window.orientation ?? 0);
  euler.set(r(e.beta), r(e.alpha || 0), -r(e.gamma), 'YXZ');
  look.setFromEuler(euler).multiply(tilt).multiply(tmp.setFromAxisAngle(zAxis, -screenAngle));
}

// 沒有動作感測器時（例如在電腦上試玩），用拖曳轉向
let last = null;
const stage = document.getElementById('stage');
stage.addEventListener('pointerdown', e => { last = [e.clientX, e.clientY]; });
window.addEventListener('pointermove', e => {
  if (!last || gyro) return;
  yaw += (e.clientX - last[0]) * 0.005;
  pitch = THREE.MathUtils.clamp(pitch + (e.clientY - last[1]) * 0.005, -1.2, 1.2);
  last = [e.clientX, e.clientY];
});
for (const n of ['pointerup', 'pointercancel']) window.addEventListener(n, () => { last = null; });

export function applyLook(camera) {
  if (gyro) camera.quaternion.slerp(look, 0.7);
  else camera.quaternion.setFromEuler(euler.set(pitch, yaw, 0, 'YXZ'));
}
export const hasGyro = () => gyro;
