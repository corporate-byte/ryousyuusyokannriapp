// 動画から領収書のコマを選ぶための計算（画面に依存しない純粋な関数）
//  - シャープさ：ラプラシアンの分散（大きいほどピントが合っている）
//  - 似ている度合い：dHash（64ビット）のハミング距離（小さいほど似ている）

export type Gray = { width: number; height: number; data: Uint8ClampedArray | number[] };

/** RGBA → グレースケール */
export function toGray(rgba: Uint8ClampedArray, width: number, height: number): Gray {
  const data = new Uint8ClampedArray(width * height);
  for (let i = 0, j = 0; j < data.length; i += 4, j++) {
    data[j] = (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114) / 1000;
  }
  return { width, height, data };
}

/** ピントの合い具合（ラプラシアンの分散） */
export function sharpness(g: Gray): number {
  const { width: w, height: h, data: d } = g;
  if (w < 3 || h < 3) return 0;
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = 4 * d[i] - d[i - 1] - d[i + 1] - d[i - w] - d[i + w];
      sum += v;
      sumSq += v * v;
      n++;
    }
  }
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

/** 明るさのばらつき（真っ暗・真っ白など、何も写っていないコマを除くため） */
export function contrast(g: Gray): number {
  let sum = 0;
  let sumSq = 0;
  for (const v of g.data) { sum += v; sumSq += v * v; }
  const n = g.data.length;
  const mean = sum / n;
  return Math.sqrt(Math.max(0, sumSq / n - mean * mean));
}

/** 9x8 に縮めて横方向の明暗差から 64 ビットのハッシュを作る */
export function dHash(g: Gray): bigint {
  const W = 9, H = 8;
  const small: number[] = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // 区画の平均
      const x0 = Math.floor((x * g.width) / W), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * g.width) / W));
      const y0 = Math.floor((y * g.height) / H), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * g.height) / H));
      let s = 0, c = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { s += g.data[yy * g.width + xx]; c++; }
      small.push(s / c);
    }
  }
  let hash = 0n;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W - 1; x++) {
      hash = (hash << 1n) | (small[y * W + x] < small[y * W + x + 1] ? 1n : 0n);
    }
  }
  return hash;
}

export function hamming(a: bigint, b: bigint): number {
  let x = a ^ b;
  let n = 0;
  while (x) { n += Number(x & 1n); x >>= 1n; }
  return n;
}

export type FrameScore = { time: number; sharpness: number; contrast: number; hash: bigint };

export type PickOptions = {
  sceneThreshold?: number;   // これ以上違えば別の場面（別の領収書）とみなす
  dupThreshold?: number;     // 選んだコマ同士がこれ以下なら同じ領収書として重複を除く
  minSceneFrames?: number;   // 場面が短すぎる（映り込んだだけ）ものは除く
  minContrast?: number;      // 何も写っていないコマを除く
  minSharpnessRatio?: number;// 全体の中央値に対してこれ未満のシャープさなら除く
};

/**
 * コマの列から、領収書1枚につき1コマ（いちばんシャープなもの）を選ぶ。
 * 連続して似ているコマを1つの場面にまとめ、場面ごとに最良のコマを取り、
 * 最後に、前に選んだものとそっくりなもの（同じ領収書を映し直した）を除く。
 */
export function pickFrames(frames: FrameScore[], opts: PickOptions = {}): FrameScore[] {
  const { sceneThreshold = 14, dupThreshold = 8, minSceneFrames = 2, minContrast = 12, minSharpnessRatio = 0.35 } = opts;
  const usable = frames.filter((f) => f.contrast >= minContrast);
  if (usable.length === 0) return [];

  const sorted = [...usable].map((f) => f.sharpness).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];

  // 場面に分ける（直前のコマ、または場面の代表と似ていれば同じ場面）
  const scenes: FrameScore[][] = [];
  for (const f of usable) {
    const cur = scenes.at(-1);
    if (cur && (hamming(cur.at(-1)!.hash, f.hash) <= sceneThreshold || hamming(cur[0].hash, f.hash) <= sceneThreshold)) {
      cur.push(f);
    } else {
      scenes.push([f]);
    }
  }

  const picked: FrameScore[] = [];
  for (const scene of scenes) {
    if (scene.length < minSceneFrames) continue;
    const best = scene.reduce((a, b) => (b.sharpness > a.sharpness ? b : a));
    if (best.sharpness < median * minSharpnessRatio) continue;
    const dup = picked.findIndex((p) => hamming(p.hash, best.hash) <= dupThreshold);
    if (dup >= 0) {
      // 同じ領収書：よりシャープな方を残す
      if (best.sharpness > picked[dup].sharpness) picked[dup] = best;
      continue;
    }
    picked.push(best);
  }
  return picked.sort((a, b) => a.time - b.time);
}

/** 動画の長さから、コマを取り出す時刻の一覧を作る（長い動画は間隔を広げる） */
export function sampleTimes(duration: number, interval = 0.25, maxSamples = 360): number[] {
  if (!Number.isFinite(duration) || duration <= 0) return [];
  const step = Math.max(interval, duration / maxSamples);
  const out: number[] = [];
  for (let t = Math.min(0.1, duration / 2); t < duration; t += step) out.push(Math.round(t * 1000) / 1000);
  return out;
}
