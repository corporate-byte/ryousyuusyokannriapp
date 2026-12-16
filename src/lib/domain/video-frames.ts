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

export type Box = { x0: number; y0: number; x1: number; y1: number };

/**
 * 領収書（明るい紙）が写っている範囲を大まかに求める。
 * 近づけたり離したりしても同じ領収書を同じと分かるよう、比べる前にこの範囲だけ切り出す。
 * 紙が見つからない（画面いっぱい・背景も明るい等）ときは画像全体を返す。
 */
export function paperBox(g: Gray): Box {
  const { width: w, height: h, data: d } = g;
  const all: Box = { x0: 0, y0: 0, x1: w, y1: h };
  // 大津の方法で「明るい」の基準を決める
  const hist = new Array(256).fill(0);
  for (const v of d) hist[v | 0]++;
  const n = d.length;
  let sumAll = 0;
  for (let i = 0; i < 256; i++) sumAll += i * hist[i];
  let wB = 0, sumB = 0, best = 0, th = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (wB === 0 || wB === n) continue;
    sumB += i * hist[i];
    const mB = sumB / wB, mF = (sumAll - sumB) / (n - wB);
    const between = wB * (n - wB) * (mB - mF) ** 2;
    if (between > best) { best = between; th = i; }
  }
  const rows = new Array(h).fill(0), cols = new Array(w).fill(0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[y * w + x] > th) { rows[y]++; cols[x]++; }
  // 明るい画素が一定以上ある行・列のうち、いちばん長く続く範囲
  // （文字の行で一瞬途切れても、短い途切れは埋めてつなげる）
  const longestRun = (arr: number[], len: number, minCount: number): [number, number] => {
    const on0 = arr.map((c) => c >= minCount);
    const gap = Math.max(2, Math.round(arr.length * 0.08));
    const filled = on0.map((v, i) => v || (on0.slice(Math.max(0, i - gap), i).some(Boolean) && on0.slice(i + 1, i + 1 + gap).some(Boolean)));
    let bs = 0, be = 0, s0 = -1;
    for (let i = 0; i <= arr.length; i++) {
      const on = i < arr.length && filled[i];
      if (on && s0 < 0) s0 = i;
      if (!on && s0 >= 0) { if (i - s0 > be - bs) { bs = s0; be = i; } s0 = -1; }
    }
    return be - bs >= len ? [bs, be] : [-1, -1];
  };
  const [y0, y1] = longestRun(rows, h * 0.2, w * 0.15);
  const [x0, x1] = longestRun(cols, w * 0.15, h * 0.15);
  if (y0 < 0 || x0 < 0) return all;
  const area = (x1 - x0) * (y1 - y0);
  if (area < w * h * 0.08 || area > w * h * 0.97) return all;
  return { x0, y0, x1, y1 };
}

/** 比較用の小さな画像：紙の範囲の輪郭の強さを縮めて、明るさの違いに影響されないよう正規化する */
export function thumbnail(full: Gray): Thumb {
  const b = paperBox(full);
  const g = crop(full, b);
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

function crop(g: Gray, b: Box): Gray {
  if (b.x0 === 0 && b.y0 === 0 && b.x1 === g.width && b.y1 === g.height) return g;
  const w = b.x1 - b.x0, h = b.y1 - b.y0;
  const data = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = g.data[(y + b.y0) * g.width + x + b.x0];
  return { width: w, height: h, data };
}

export type FrameScore = { time: number; sharpness: number; contrast: number; thumb: Thumb };

export type PickOptions = {
  cutSimilarity?: number;    // 前のコマとの似ている度合いがこれ未満なら「別の物に変わった」とみなして区切る
  cutAfterBlurSimilarity?: number; // ぶれたコマをはさんだ前後がこれ未満なら区切る（さっと差し替えた）
  minBlurRun?: number;       // ぶれたコマがこれだけ続いたら「動かした」とみなして区切る
  dupSimilarity?: number;    // 場面どうしがこれ以上似ていれば同じ領収書として1枚にする
  minSceneFrames?: number;   // 場面が短すぎる（映り込んだだけ）ものは除く
  minContrast?: number;      // 何も写っていないコマを除く
  minSharpnessRatio?: number;// 全体の中央値に対してこれ未満のシャープさは「ぶれたコマ」
};

/**
 * コマの列から、領収書1枚につき1コマ（いちばんシャープなもの）を選ぶ。
 *  1. 「動かした」ところで区切る：ぶれたコマが続いた、または前のコマと全く違う絵になった
 *     （1コマだけのピント迷い・手ぶれでは区切らない）
 *  2. 短すぎる場面（映り込んだだけ）を除く
 *  3. 場面ごとに最もシャープなコマを代表にする
 *  4. 場面どうしがよく似ていれば（ぶれで区切れた・同じ領収書を映し直した）1枚にまとめる
 *     比べるときは各場面のシャープな上位数コマ同士で最も似ている組み合わせを使う
 */
export type Picked = FrameScore & { alternates: number[] }; // alternates：同じ領収書の、次点のくっきりしたコマの時刻

export function pickFrames(frames: FrameScore[], opts: PickOptions = {}): Picked[] {
  const { cutSimilarity = 0.8, cutAfterBlurSimilarity = 0.8, minBlurRun = 2, dupSimilarity = 0.9, minSceneFrames = 2, minContrast = 12, minSharpnessRatio = 0.35 } = opts;
  const usable = frames.filter((f) => f.contrast >= minContrast);
  if (usable.length === 0) return [];

  const sorted = usable.map((f) => f.sharpness).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const minSharp = median * minSharpnessRatio;

  const scenes: FrameScore[][] = [];
  let blurRun = 0;
  let cut = true;
  for (const f of usable) {
    if (f.sharpness < minSharp) {
      if (++blurRun >= minBlurRun) cut = true;
      continue;
    }
    const cur = scenes.at(-1);
    const th = blurRun > 0 ? cutAfterBlurSimilarity : cutSimilarity;
    blurRun = 0;
    if (!cut && cur && !cur.slice(-3).some((p) => similarity(p.thumb, f.thumb, 3) >= th)) cut = true;
    if (cut || !cur) scenes.push([f]);
    else cur.push(f);
    cut = false;
  }

  type Group = { best: FrameScore; top: FrameScore[] };
  const topOf = (fs: FrameScore[]) => [...fs].sort((a, b) => b.sharpness - a.sharpness).slice(0, 4);
  const groupSim = (a: FrameScore[], b: FrameScore[]) => {
    let m = -1;
    for (const x of a) for (const y of b) m = Math.max(m, similarity(x.thumb, y.thumb, 4));
    return m;
  };
  const groups: Group[] = [];
  for (const scene of scenes) {
    if (scene.length < minSceneFrames) continue;
    const top = topOf(scene);
    const dup = groups.find((g) => groupSim(g.top, top) >= dupSimilarity);
    if (dup) {
      dup.top = topOf([...dup.top, ...top]);
      if (top[0].sharpness > dup.best.sharpness) dup.best = top[0];
      continue;
    }
    groups.push({ best: top[0], top });
  }
  return groups
    .map((g) => ({ ...g.best, alternates: g.top.filter((t) => t !== g.best).map((t) => t.time) }))
    .sort((a, b) => a.time - b.time);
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

export type ReadFrame = {
  sharpness: number;
  key: ScanKey | null;   // 読み取れなかったコマは null
  lowCount: number;      // 自信のない項目の数（少ないほど良く読めている）
  notReceipt: boolean;
};

/**
 * 同じ動画の中のコマどうしが同じ領収書か（読み取りのゆらぎを許す版）。
 * 動画のコマは文字がつぶれやすく、日付だけ読めないことが多いので
 *  - 金額が同じ（必須）
 *  - 支払先が同じ・片方を含む・片方が読めていない
 *  - 日付が同じ・片方が読めていない
 * ならば同じとみなす。日付が両方読めていて違えば別の領収書。
 */
export function sameReceiptInVideo(a: ScanKey, b: ScanKey, normalizeVendor: (s: string) => string): boolean {
  if (a.total == null || b.total == null || a.total !== b.total) return false;
  if (a.date && b.date && a.date !== b.date) return false;
  const va = normalizeVendor(a.vendor ?? "").replace(/[()（）・\-ー－]/g, "");
  const vb = normalizeVendor(b.vendor ?? "").replace(/[()（）・\-ー－]/g, "");
  return !va || !vb || va === vb || va.includes(vb) || vb.includes(va);
}

/**
 * 読み取った内容が同じコマを1つにまとめる。
 * 代表は、よく読めている（自信のない項目が少ない）→ シャープ の順で選ぶ。
 * 金額が読めていないコマは、勝手にまとめず1枚として残す（読み漏れを防ぐ）。
 */
export function groupByContent(frames: ReadFrame[], normalizeVendor: (s: string) => string): { best: number; members: number[] }[] {
  const groups: { best: number; members: number[] }[] = [];
  const better = (a: number, b: number) =>
    frames[a].lowCount !== frames[b].lowCount ? frames[a].lowCount < frames[b].lowCount : frames[a].sharpness > frames[b].sharpness;
  frames.forEach((f, i) => {
    const g = f.key && !f.notReceipt
      ? groups.find((g) => g.members.some((m) => { const o = frames[m]; return o.key && !o.notReceipt && sameReceiptInVideo(o.key, f.key!, normalizeVendor); }))
      : undefined;
    if (!g) { groups.push({ best: i, members: [i] }); return; }
    g.members.push(i);
    if (better(i, g.best)) g.best = i;
  });
  return groups;
}

/** まとめる対象の項目（読み取り結果のうち、コマごとに多数決で決めるもの） */
export const MERGE_FIELDS = ["date", "vendor", "total", "amount_10", "amount_8", "invoice_number", "payment_method", "category"] as const;
type MergeField = (typeof MERGE_FIELDS)[number];
type Mergeable = { [K in MergeField]: unknown } & { low_confidence: string[] };

/**
 * 同じ領収書を写した複数コマの読み取り結果を1つにまとめる。
 * 項目ごとに「自信あり」で読めたコマの値を多数決で採用し（同数なら代表コマ優先）、
 * 自信ありの値が1つもなければ「読めた値」の多数決、それもなければ代表コマの値にする。
 * どのコマでも自信ありで読めなかった項目は low_confidence に残す。
 */
export function mergeScans<T extends Mergeable>(scans: T[], bestIdx: number): T {
  const best = scans[bestIdx];
  const out = { ...best, low_confidence: [] as string[] } as T;
  const vote = (vals: { v: unknown; i: number }[]) => {
    const count = new Map<string, { v: unknown; n: number; hasBest: boolean }>();
    for (const { v, i } of vals) {
      const k = JSON.stringify(v);
      const c = count.get(k) ?? { v, n: 0, hasBest: false };
      c.n++;
      if (i === bestIdx) c.hasBest = true;
      count.set(k, c);
    }
    return [...count.values()].sort((a, b) => b.n - a.n || Number(b.hasBest) - Number(a.hasBest))[0]?.v;
  };
  for (const f of MERGE_FIELDS) {
    const present = scans.map((s, i) => ({ v: s[f], i, low: s.low_confidence.includes(f) }))
      .filter((x) => x.v != null && x.v !== "" && x.v !== "unknown");
    const sure = present.filter((x) => !x.low);
    if (sure.length) { (out as Record<string, unknown>)[f] = vote(sure); continue; }
    // 自信ありで読めたコマがない項目は要確認
    if (present.length) (out as Record<string, unknown>)[f] = vote(present);
    out.low_confidence.push(f);
  }
  return out;
}

export type LiveOptions = {
  stableFrames?: number;  // これだけ続けて止まっていたら撮る
  stillSimilarity?: number;
  changeSimilarity?: number; // 撮った後、これ未満まで絵が変わったら次を撮れる状態に戻す
  dupSimilarity?: number;    // すでに撮った領収書とこれ以上似ていれば撮らない
  minSharpness?: number;
  minContrast?: number;
};

/**
 * カメラ映像を見ながら「領収書を止めて映したら1回だけ撮る」判断をする。
 * 撮った後は、絵が大きく変わる（次の領収書に替える）までは撮らない。
 */
export function createLiveTrigger(opts: LiveOptions = {}) {
  const { stableFrames = 4, stillSimilarity = 0.9, changeSimilarity = 0.75, dupSimilarity = 0.95, minSharpness = 80, minContrast = 12 } = opts;
  let prev: Thumb | null = null;
  let stable = 0;
  let armed = true;
  let last: Thumb | null = null;
  const taken: Thumb[] = [];
  return {
    /** 1コマ渡す。撮るべきなら "capture" */
    feed(f: { sharpness: number; contrast: number; thumb: Thumb; receipt?: boolean }): "capture" | null {
      const sim = prev ? similarity(prev, f.thumb, 2) : 0;
      prev = f.thumb;
      if (!armed) {
        if (last && similarity(last, f.thumb, 3) < changeSimilarity) { armed = true; stable = 0; }
        return null;
      }
      stable = sim >= stillSimilarity && f.sharpness >= minSharpness && f.contrast >= minContrast && f.receipt !== false ? stable + 1 : 0;
      if (stable < stableFrames) return null;
      armed = false;
      last = f.thumb;
      if (taken.some((t) => similarity(t, f.thumb, 4) >= dupSimilarity)) return null; // 同じ領収書をもう一度映しただけ
      taken.push(f.thumb);
      return "capture";
    },
    /** 手動で撮ったとき */
    markTaken(thumb: Thumb) { armed = false; last = thumb; taken.push(thumb); stable = 0; },
    /** 0〜1：撮るまでの進み具合（画面表示用） */
    progress() { return armed ? Math.min(1, stable / stableFrames) : 0; },
    isArmed() { return armed; },
  };
}

/**
 * 領収書らしいものが写っているか（連続撮影で、机や手などを撮らないため）。
 *  - 白い紙が画面の一定以上を占めている（紙の範囲の大半が明るい）
 *  - 紙の上に文字がある（暗い点がほどよい量あり、文字の行のように行ごとに濃淡がある）
 */
export function looksLikeReceipt(g: Gray): boolean {
  const b = paperBox(g);
  const w = b.x1 - b.x0, h = b.y1 - b.y0;
  if (w * h < g.width * g.height * 0.15) return false;
  // 紙の範囲の明るさの分布
  const vals: number[] = [];
  for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) vals.push(g.data[y * g.width + x]);
  vals.sort((p, q) => p - q);
  const paper = vals[Math.floor(vals.length * 0.8)]; // 紙の明るさ（明るい方から2割の位置）
  if (paper < 130) return false;
  const darkTh = paper - 70;
  let dark = 0;
  const rows: number[] = [];
  for (let y = b.y0; y < b.y1; y++) {
    let r = 0;
    for (let x = b.x0; x < b.x1; x++) if (g.data[y * g.width + x] < darkTh) r++;
    rows.push(r);
    dark += r;
  }
  const darkRatio = dark / vals.length;
  if (darkRatio < 0.015 || darkRatio > 0.4) return false;
  // 行ごとの濃淡のばらつき（文字の行と行間が交互にある）
  const mean = dark / rows.length;
  const sd = Math.sqrt(rows.reduce((a, r) => a + (r - mean) ** 2, 0) / rows.length);
  return sd / (mean || 1) >= 0.35;
}
