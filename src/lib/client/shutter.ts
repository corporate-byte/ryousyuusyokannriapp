"use client";
// シャッター音。
// iPhone では、Web Audio の音はマナーモード（消音スイッチ）で消え、また「タップした瞬間」に一度鳴らした音しか
// 後から鳴らせない。そのため
//  ・音はその場で作った WAV を <audio> で鳴らす（<audio> は再生扱いになり、消音スイッチの影響を受けにくい）
//  ・撮影を始めるボタンを押したときに unlockShutter() で一度無音で再生しておく
//  ・対応している Safari では音の種類を「再生」にして、マナーモードでも鳴るようにする
let audio: HTMLAudioElement | null = null;

function shutterWav(): string {
  const rate = 22050;
  const parts: [number, number, number][] = [[0, 0.05, 0.7], [0.07, 0.07, 0.5]]; // 「カシャ」：短いノイズを2回
  const total = Math.ceil(rate * 0.16);
  const pcm = new Int16Array(total);
  let hp = 0, prev = 0;
  for (const [start, len, vol] of parts) {
    const s0 = Math.floor(start * rate), n = Math.floor(len * rate);
    for (let i = 0; i < n && s0 + i < total; i++) {
      const x = (Math.random() * 2 - 1) * (1 - i / n) ** 3 * vol;
      hp = 0.85 * (hp + x - prev); // 低い音を削って「カシャ」らしく
      prev = x;
      pcm[s0 + i] = Math.max(-32767, Math.min(32767, hp * 32767));
    }
  }
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); v.setUint32(4, 36 + pcm.length * 2, true); str(8, "WAVE");
  str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, pcm.length * 2, true);
  pcm.forEach((s, i) => v.setInt16(44 + i * 2, s, true));
  return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
}

/** 撮影を始めるボタンのタップの中で呼ぶ */
export function unlockShutter() {
  try {
    const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
    if (session) session.type = "playback";
    audio ??= new Audio(shutterWav());
    audio.preload = "auto";
    audio.muted = true;
    void audio.play().then(() => { audio!.pause(); audio!.currentTime = 0; audio!.muted = false; }).catch(() => {});
  } catch { /* 音が出せなくても撮影はできる */ }
}

export function playShutter() {
  if (!audio) return;
  try {
    audio.muted = false;
    audio.currentTime = 0;
    void audio.play().catch(() => {});
  } catch { /* 無視 */ }
}
