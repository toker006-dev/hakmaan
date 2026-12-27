/** Keys of this device. The device key stays; the staff key is gone when the browser closes. */
const DEVICE = 'hakmaan-pos:device';
const SESSION = 'hakmaan-pos:session';
export const DRAFT = 'hakmaan-pos:bill';

export const deviceKey = () => localStorage.getItem(DEVICE) ?? '';
export const sessionKey = () => sessionStorage.getItem(SESSION) ?? '';
export const setDeviceKey = (key: string) => (key ? localStorage.setItem(DEVICE, key) : localStorage.removeItem(DEVICE));
export const setSessionKey = (key: string) => (key ? sessionStorage.setItem(SESSION, key) : sessionStorage.removeItem(SESSION));

let audio: AudioContext | undefined;
/** Browsers allow sound only after a touch, so the first touch prepares it. */
export const allowSound = () => {
  audio ??= new AudioContext();
  if (audio.state === 'suspended') void audio.resume();
};
export function beep() {
  if (audio?.state !== 'running') return;
  [880, 1175].forEach((pitch, i) => {
    const at = audio!.currentTime + i * 0.18;
    const tone = audio!.createOscillator();
    const volume = audio!.createGain();
    tone.frequency.value = pitch;
    volume.gain.setValueAtTime(0.15, at);
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.3);
    tone.connect(volume).connect(audio!.destination);
    tone.start(at);
    tone.stop(at + 0.3);
  });
}

/** A timer that keeps its pace in a background tab, where normal timers slow down to once a minute and the shop would look offline. */
export function steadyTimer(ms: number, tick: () => void) {
  const url = URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${ms})`], { type: 'text/javascript' }));
  const worker = new Worker(url);
  worker.onmessage = tick;
  return () => {
    worker.terminate();
    URL.revokeObjectURL(url);
  };
}
