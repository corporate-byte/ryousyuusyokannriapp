// 動画から領収書のコマを選ぶための計算（画面に依存しない純粋な関数）
//  - シャープさ：ラプラシアンの分散（大きいほどピントが合っている）
//  - 似ている度合い：輪郭（文字の線など）の強さを小さく縮めた画像どうしの相関。
//    明るさそのままだと「白い紙の形」ばかり比べてしまい、違う領収書でもそっくりと出るため、
//    文字の並び方で比べる。手ぶれで少しずれても同じと分かるよう、ずらしながら比べて最大値を使う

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

export const THUMB_W = 40;
export const THUMB_H = 60;
export type Thumb = Float32Array; // THUMB_W x THUMB_H、平均0・標準偏差1に正規化

/** 比較用の小さな画像：輪郭の強さを縮めて、明るさの違いに影響されないよう正規化する */
export function thumbnail(g: Gray): Thumb {
  const { width: w, height: h, data: d } = g;
  const edge = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      edge[i] = Math.abs(d[i + 1] - d[i - 1]) + Math.abs(d[i + w] - d[i - w]);
    }
  }
  const out = new Float32Array(THUMB_W * THUMB_H);
  for (let y = 0; y < THUMB_H; y++) {
    for (let x = 0; x < THUMB_W; x++) {
      const x0 = Math.floor((x * g.width) / THUMB_W), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * g.width) / THUMB_W));
      const y0 = Math.floor((y * g.height) / THUMB_H), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * g.height) / THUMB_H));
      let s = 0, c = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { s += edge[yy * g.width + xx]; c++; }
      out[y * THUMB_W + x] = s / c;
    }
  }
  // 少しぼかして、1マス未満のずれでも値が大きく変わらないようにする
  const sm = new Float32Array(out.length);
  for (let y = 0; y < THUMB_H; y++) {
    for (let x = 0; x < THUMB_W; x++) {
      let s = 0, c = 0;
      for (let yy = Math.max(0, y - 1); yy <= Math.min(THUMB_H - 1, y + 1); yy++)
        for (let xx = Math.max(0, x - 1); xx <= Math.min(THUMB_W - 1, x + 1); xx++) { s += out[yy * THUMB_W + xx]; c++; }
      sm[y * THUMB_W + x] = s / c;
    }
  }
  out.set(sm);
  let mean = 0;
  for (const v of out) mean += v;
  mean /= out.length;
  let sd = 0;
  for (const v of out) sd += (v - mean) ** 2;
  sd = Math.sqrt(sd / out.length) || 1;
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - mean) / sd;
  return out;
}

/** 2つの小さな画像の似ている度合い（-1〜1）。maxShift ピクセルまでずらして最大値を取る */
export function similarity(a: Thumb, b: Thumb, maxShift = 3): number {
  let best = -1;
  for (let dy = -maxShift; dy <= maxShift; dy++) {
    for (let dx = -maxShift; dx <= maxShift; dx++) {
      let ab = 0, aa = 0, bb = 0;
      for (let y = Math.max(0, -dy); y < Math.min(THUMB_H, THUMB_H - dy); y++) {
        for (let x = Math.max(0, -dx); x < Math.min(THUMB_W, THUMB_W - dx); x++) {
          const va = a[y * THUMB_W + x];
          const vb = b[(y + dy) * THUMB_W + (x + dx)];
          ab += va * vb; aa += va * va; bb += vb * vb;
        }
      }
      const r = aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
      if (r > best) best = r;
    }
  }
  return best;
}

export type FrameScore = { time: number; sharpness: number; contrast: number; thumb: Thumb };

export type PickOptions = {
  stillSimilarity?: number;  // 前のコマとこれ以上似ていれば「止めて映している」とみなす（下回ったら動いた＝区切り）
  dupSimilarity?: number;    // 場面の代表どうしがこれ以上似ていれば同じ領収書として1枚にする
  minSceneFrames?: number;   // 場面が短すぎる（映り込んだだけ）ものは除く
  minContrast?: number;      // 何も写っていないコマを除く
  minSharpnessRatio?: number;// 全体の中央値に対してこれ未満のシャープさなら除く
};

/**
 * コマの列から、領収書1枚につき1コマ（いちばんシャープなもの）を選ぶ。
 *  1. 前のコマとほぼ同じ絵が続く間を「止めて映している場面」とする。大きく変わったら区切る
 *  2. 短すぎる場面（動かしている途中・映り込み）とひどくぼけた場面を除く
 *  3. 場面ごとに最もシャープなコマを代表にする
 *  4. 代表どうしがそっくりなら（手ぶれで場面が切れた・同じ領収書を映し直した）1枚にまとめる
 */
export function pickFrames(frames: FrameScore[], opts: PickOptions = {}): FrameScore[] {
  const { stillSimilarity = 0.88, dupSimilarity = 0.95, minSceneFrames = 2, minContrast = 12, minSharpnessRatio = 0.35 } = opts;
  const usable = frames.filter((f) => f.contrast >= minContrast);
  if (usable.length === 0) return [];

  const sorted = usable.map((f) => f.sharpness).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];

  const minSharp = median * minSharpnessRatio;
  const scenes: FrameScore[][] = [];
  let broken = true;
  for (const f of usable) {
    // 動かしている最中のぶれたコマは場面の区切りとして扱う（前後の領収書がつながってしまうのを防ぐ）
    if (f.sharpness < minSharp) { broken = true; continue; }
    const cur = broken ? undefined : scenes.at(-1);
    broken = false;
    // 直前の数コマのどれかと同じ絵なら同じ場面（1コマだけぼけた・揺れたくらいでは区切らない）
    const same = cur && cur.slice(-3).some((p) => similarity(p.thumb, f.thumb, 3) >= stillSimilarity);
    if (same) cur.push(f);
    else scenes.push([f]);
  }

  const picked: FrameScore[] = [];
  for (const scene of scenes) {
    if (scene.length < minSceneFrames) continue;
    const best = scene.reduce((a, b) => (b.sharpness > a.sharpness ? b : a));
    const dup = picked.findIndex((p) => similarity(p.thumb, best.thumb, 4) >= dupSimilarity);
    if (dup >= 0) {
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

export type ScanKey = { date: string | null; total: number | null; vendor: string | null };

/** 読み取った内容が同じか（同じ動画の中で同じ領収書を2回読んだのを見つける） */
export function sameReceipt(a: ScanKey, b: ScanKey, normalizeVendor: (s: string) => string): boolean {
  if (!a.date || !b.date || a.total == null || b.total == null) return false;
  if (a.date !== b.date || a.total !== b.total) return false;
  const va = normalizeVendor(a.vendor ?? "");
  const vb = normalizeVendor(b.vendor ?? "");
  // 支払先が片方読めていない場合は、日付と金額が同じなら同じとみなす
  return !va || !vb || va === vb || va.includes(vb) || vb.includes(va);
}
