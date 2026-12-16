import { describe, expect, it } from "vitest";
import { contrast, createLiveTrigger, groupByContent, looksLikeReceipt, mergeScans, pickFrames, sameReceipt, sampleTimes, sharpness, similarity, thumbnail, type FrameScore, type Gray } from "./video-frames";
import { vendorKey } from "./validate";

// テスト用の「領収書」：乱数で作った横線の模様。seed が違えば別の領収書
function receipt(seed: number, w = 120, h = 160, dx = 0, dy = 0): Gray {
  const data = new Uint8ClampedArray(w * h).fill(60);
  let s = seed * 9301 + 49297;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const x0 = 15 + dx, y0 = 10 + dy;
  for (let y = 0; y < 140; y++) for (let x = 0; x < 90; x++) {
    const xx = x0 + x, yy = y0 + y;
    if (xx >= 0 && yy >= 0 && xx < w && yy < h) data[yy * w + xx] = 240;
  }
  for (let line = 0; line < 14; line++) {
    const len = 20 + Math.floor(rnd() * 60);
    const off = Math.floor(rnd() * 10);
    for (let y = 0; y < 5; y++) for (let x = 0; x < len; x++) {
      const xx = x0 + 5 + off + x, yy = y0 + 6 + line * 9 + y;
      if (xx >= 0 && yy >= 0 && xx < w && yy < h) data[yy * w + xx] = 20;
    }
  }
  return { width: w, height: h, data };
}
function blur(g: Gray, r = 2): Gray {
  const { width: w, height: h } = g;
  const out = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, c = 0;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < w && yy < h) { s += g.data[yy * w + xx]; c++; }
    }
    out[y * w + x] = s / c;
  }
  return { width: w, height: h, data: out };
}
const frame = (time: number, g: Gray): FrameScore => ({ time, sharpness: sharpness(g), contrast: contrast(g), thumb: thumbnail(g) });

describe("画像の評価", () => {
  it("ぼけた画像はシャープさが下がる", () => {
    const s = receipt(1);
    expect(sharpness(s)).toBeGreaterThan(sharpness(blur(s)) * 2);
  });

  it("真っ平らな画像はコントラスト0", () => {
    const flat: Gray = { width: 10, height: 10, data: new Uint8ClampedArray(100).fill(128) };
    expect(contrast(flat)).toBe(0);
  });

  it("手ぶれで少しずれても同じ領収書は似ている、別の領収書は似ていない", () => {
    const a = thumbnail(receipt(1));
    const aShift = thumbnail(receipt(1, 120, 160, 6, -5));
    const b = thumbnail(receipt(2));
    // 場面を区切る基準（0.88）をはさんで分かれる
    expect(similarity(a, aShift, 3)).toBeGreaterThan(0.88);
    expect(similarity(a, b, 3)).toBeLessThan(0.88);
  });
});

describe("コマ選び", () => {
  it("手ぶれしながら映しても、1枚につき1コマ", () => {
    const frames: FrameScore[] = [];
    let t = 0;
    for (const seed of [1, 2, 3]) {
      for (let i = 0; i < 8; i++) frames.push(frame((t += 0.25), receipt(seed, 120, 160, (i % 3) * 3 - 3, (i % 2) * 4 - 2)));
      frames.push(frame((t += 0.25), blur(receipt(seed + 10), 5))); // 移る途中のブレたコマ
    }
    expect(pickFrames(frames)).toHaveLength(3);
  });

  it("同じ領収書を映し直したら1枚にまとめる（シャープな方を残す）", () => {
    const frames = [
      ...[0, 1, 2].map((i) => frame(i * 0.25, blur(receipt(1), 1))),
      ...[3, 4, 5].map((i) => frame(i * 0.25, receipt(2))),
      ...[6, 7, 8].map((i) => frame(i * 0.25, receipt(1, 120, 160, 4, 3))),
    ];
    const picked = pickFrames(frames);
    expect(picked).toHaveLength(2);
    expect(picked.some((p) => p.time >= 1.5)).toBe(true); // 映し直した、くっきりした方
  });

  it("一瞬だけ映ったもの・何も写っていないものは除く", () => {
    const flat: Gray = { width: 120, height: 160, data: new Uint8ClampedArray(120 * 160).fill(200) };
    const frames = [frame(0, receipt(1)), frame(0.25, receipt(1)), frame(0.5, receipt(5)), frame(0.75, flat), frame(1, flat), frame(1.25, receipt(2)), frame(1.5, receipt(2))];
    expect(pickFrames(frames)).toHaveLength(2);
  });

  it("空の入力", () => {
    expect(pickFrames([])).toEqual([]);
  });
});

describe("読み取り結果での重複判定", () => {
  it("日付・金額・支払先が同じなら同じ領収書", () => {
    expect(sameReceipt({ date: "2026-12-01", total: 1100, vendor: "株式会社ローソン" }, { date: "2026-12-01", total: 1100, vendor: "ローソン" }, vendorKey)).toBe(true);
    expect(sameReceipt({ date: "2026-12-01", total: 1100, vendor: null }, { date: "2026-12-01", total: 1100, vendor: "ローソン" }, vendorKey)).toBe(true);
  });
  it("金額か日付か支払先が違えば別", () => {
    expect(sameReceipt({ date: "2026-12-01", total: 1100, vendor: "ローソン" }, { date: "2026-12-01", total: 1200, vendor: "ローソン" }, vendorKey)).toBe(false);
    expect(sameReceipt({ date: "2026-12-01", total: 1100, vendor: "ローソン" }, { date: "2026-12-02", total: 1100, vendor: "ローソン" }, vendorKey)).toBe(false);
    expect(sameReceipt({ date: "2026-12-01", total: 1100, vendor: "ローソン" }, { date: "2026-12-01", total: 1100, vendor: "ファミリーマート" }, vendorKey)).toBe(false);
    expect(sameReceipt({ date: null, total: 1100, vendor: "A" }, { date: null, total: 1100, vendor: "A" }, vendorKey)).toBe(false);
  });
});

describe("取り出す時刻", () => {
  it("短い動画は0.25秒ごと", () => {
    expect(sampleTimes(1)).toEqual([0.1, 0.35, 0.6, 0.85]);
  });
  it("長い動画は枚数の上限に合わせて間隔を広げる", () => {
    const t = sampleTimes(600);
    expect(t.length).toBeLessThanOrEqual(361);
    expect(t[1] - t[0]).toBeCloseTo(600 / 360, 2);
  });
});

describe("読み取った内容でまとめる", () => {
  const f = (date: string | null, total: number | null, vendor: string | null, sharpness = 100, lowCount = 0, notReceipt = false) =>
    ({ sharpness, lowCount, notReceipt, key: date || total ? { date, total, vendor } : null });
  it("同じ内容のコマは1つにまとめ、よく読めているものを代表にする", () => {
    const g = groupByContent([
      f("2026-12-01", 1100, "ローソン", 100, 2),
      f("2026-12-01", 2500, "スタバ"),
      f("2026-12-01", 1100, "株式会社ローソン", 50, 0),
      f("2026-12-01", 1100, "ローソン", 200, 1),
    ], vendorKey);
    expect(g).toHaveLength(2);
    expect(g[0].members).toEqual([0, 2, 3]);
    expect(g[0].best).toBe(2);
  });
  it("金額が読めていないもの、領収書でないものはまとめない", () => {
    const g = groupByContent([f(null, null, "A"), f(null, null, "A"), f("2026-12-01", 1100, "A", 1, 0, true), f("2026-12-01", 1100, "A", 1, 0, true)], vendorKey);
    expect(g).toHaveLength(4);
  });
  it("実際の読み取りのゆらぎ：日付が読めない・表記ゆれ・年の読み違いでもまとめる", () => {
    const g = groupByContent([
      f(null, 220, "ダイソー"), f(null, 220, "DAISO（ダイソー）"), f(null, 220, "ダイソー"),
      f(null, 1150, "セブン-イレブン"), f("2025-12-16", 1150, "セブン-イレブン"),
      f("2026-12-04", 1196, "セブン-イレブン 伏見大手筋店"), f("2026-12-04", 1196, "セブン-イレブン"),
    ], vendorKey);
    expect(g.map((x) => x.members)).toEqual([[0, 1, 2], [3, 4], [5, 6]]);
  });
  it("日付が両方読めていて違えば別の領収書", () => {
    expect(groupByContent([f("2026-12-01", 500, "A"), f("2026-12-02", 500, "A")], vendorKey)).toHaveLength(2);
  });
});

describe("複数コマの読み取り結果をまとめる", () => {
  const scan = (o: Partial<Record<string, unknown>>, low: string[] = []) => ({
    date: null, vendor: null, total: null, amount_10: null, amount_8: null, invoice_number: null,
    payment_method: "unknown", category: "雑費", ...o, low_confidence: low,
  });
  it("自信ありで読めた値を多数決で採用し、読めなかった項目だけ要確認に残す", () => {
    const m = mergeScans([
      scan({ date: "2025-12-16", total: 1150, vendor: "セブン-イレブン" }, ["date"]),
      scan({ date: "2026-12-04", total: 1150, vendor: "セブン-イレブン", invoice_number: "T1234567890123" }),
      scan({ date: null, total: 1150, vendor: "セブン" }, ["date", "vendor"]),
    ], 0);
    expect(m.date).toBe("2026-12-04");
    expect(m.vendor).toBe("セブン-イレブン");
    expect(m.invoice_number).toBe("T1234567890123");
    expect(m.low_confidence).not.toContain("date");
  });
  it("どのコマも読めなかった項目は空のまま要確認", () => {
    const m = mergeScans([scan({ total: 220 }, ["date"]), scan({ total: 220 }, ["date"])], 1);
    expect(m.date).toBeNull();
    expect(m.low_confidence).toContain("date");
  });
});

describe("カメラで連続撮影：撮るタイミング", () => {
  const live = (seed: number, dx = 0, dy = 0) => frame(0, receipt(seed, 120, 160, dx, dy));
  it("止めて映したら1回だけ撮り、替えるまで撮らない。替えたらまた撮る", () => {
    const t = createLiveTrigger();
    const out: (string | null)[] = [];
    for (let i = 0; i < 10; i++) out.push(t.feed(live(1, i % 2, 0)));
    expect(out.filter((x) => x === "capture")).toHaveLength(1);
    out.length = 0;
    out.push(t.feed(frame(0, blur(receipt(2), 6))));
    for (let i = 0; i < 8; i++) out.push(t.feed(live(2, 0, i % 2)));
    expect(out.filter((x) => x === "capture")).toHaveLength(1);
  });
  it("同じ領収書を映し直しても2回目は撮らない", () => {
    const t = createLiveTrigger();
    let n = 0;
    for (const seed of [1, 2, 1]) {
      t.feed(frame(0, blur(receipt(seed + 20), 6)));
      for (let i = 0; i < 6; i++) if (t.feed(live(seed)) === "capture") n++;
    }
    expect(n).toBe(2);
  });
  it("ぶれている間は撮らない", () => {
    const t = createLiveTrigger();
    let n = 0;
    for (let i = 0; i < 10; i++) if (t.feed(frame(0, blur(receipt(1), 6))) === "capture") n++;
    expect(n).toBe(0);
  });
});

describe("領収書らしいものが写っているか", () => {
  const noise = (seed: number, w = 120, h = 160): Gray => {
    let s = seed;
    const data = new Uint8ClampedArray(w * h).map(() => ((s = (s * 9301 + 49297) % 233280) / 233280) * 255);
    return { width: w, height: h, data };
  };
  const wood = (w = 120, h = 160): Gray => {
    const data = new Uint8ClampedArray(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = 110 + 25 * Math.sin(x / 3 + Math.sin(y / 20) * 2);
    return { width: w, height: h, data };
  };
  it("レシートは true", () => {
    expect(looksLikeReceipt(receipt(1))).toBe(true);
    expect(looksLikeReceipt(receipt(2, 120, 160, 5, -4))).toBe(true);
  });
  it("真っ白・机の木目・ざらざらした模様・何もない白い紙は false", () => {
    expect(looksLikeReceipt({ width: 120, height: 160, data: new Uint8ClampedArray(120 * 160).fill(230) })).toBe(false);
    expect(looksLikeReceipt(wood())).toBe(false);
    expect(looksLikeReceipt(noise(3))).toBe(false);
    const blank = receipt(1);
    const d = new Uint8ClampedArray(blank.data);
    for (let i = 0; i < d.length; i++) if (d[i] < 30) d[i] = 240;
    expect(looksLikeReceipt({ ...blank, data: d })).toBe(false);
  });
});
