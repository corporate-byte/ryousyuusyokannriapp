"use client";
// シャッター音（音声ファイルを使わず、その場で作る）。
// iPhone はタップした瞬間にしか音を鳴らす準備ができないため、撮影を始めるボタンで unlockShutter() を呼ぶ。
let ctx: AudioContext | null = null;

export function unlockShutter() {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx ??= new AC();
    void ctx.resume();
    // 無音を一瞬鳴らして、以後鳴らせるようにする
    const b = ctx.createBuffer(1, 1, 22050);
    const s = ctx.createBufferSource();
    s.buffer = b;
    s.connect(ctx.destination);
    s.start();
  } catch { /* 音が出せなくても撮影はできる */ }
}

export function playShutter() {
  if (!ctx) return;
  try {
    const t = ctx.currentTime;
    // 「カシャ」：短いノイズを2回
    for (const [start, len, vol] of [[0, 0.05, 0.6], [0.07, 0.07, 0.45]] as const) {
      const n = Math.floor(ctx.sampleRate * len);
      const buf = ctx.createBuffer(1, n, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const f = ctx.createBiquadFilter();
      f.type = "highpass";
      f.frequency.value = 1500;
      const g = ctx.createGain();
      g.gain.value = vol;
      src.connect(f).connect(g).connect(ctx.destination);
      src.start(t + start);
    }
  } catch { /* 無視 */ }
}
