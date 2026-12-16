import { describe, expect, it } from "vitest";
import { contrast, dHash, hamming, pickFrames, sampleTimes, sharpness, type FrameScore, type Gray } from "./video-frames";

// テスト用の画像：縞模様（シャープ）とぼかしたもの
function stripes(w: number, h: number, period: number, phase = 0): Gray {
  const data = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = Math.floor((x + phase) / period) % 2 ? 230 : 20;
  return { width: w, height: h, data };
}
function blur(g: Gray): Gray {
  const { width: w, height: h } = g;
  const out = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, c = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < w && yy < h) { s += g.data[yy * w + xx]; c++; }
    }
    out[y * w + x] = s / c;
  }
  return { width: w, height: h, data: out };
}
function gradient(w: number, h: number, reversed: boolean): Gray {
  const data = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = reversed ? 255 - (x * 255) / w : (x * 255) / w;
  return { width: w, height: h, data };
}

describe("画像の評価", () => {
  it("ぼけた画像はシャープさが下がる", () => {
    const s = stripes(64, 48, 4);
    expect(sharpness(s)).toBeGreaterThan(sharpness(blur(s)) * 3);
  });

  it("真っ平らな画像はコントラスト0", () => {
    const flat: Gray = { width: 10, height: 10, data: new Uint8ClampedArray(100).fill(128) };
    expect(contrast(flat)).toBe(0);
    expect(contrast(stripes(10, 10, 2))).toBeGreaterThan(50);
  });

  it("dHash：同じ絵は距離0、違う絵は遠い", () => {
    const a = gradient(90, 80, false);
    const b = gradient(90, 80, true);
    expect(hamming(dHash(a), dHash(a))).toBe(0);
    expect(hamming(dHash(blur(a)), dHash(a))).toBeLessThanOrEqual(4);
    expect(hamming(dHash(a), dHash(b))).toBeGreaterThan(20);
  });
});

describe("コマ選び", () => {
  const A = 0x0000_0000_0000_0000n;
  const B = 0xffff_ffff_0000_0000n;
  const C = 0x0000_ffff_ffff_0000n;
  const f = (time: number, hash: bigint, sharp: number, con = 50): FrameScore => ({ time, hash, sharpness: sharp, contrast: con });

  it("場面ごとにいちばんシャープなコマを1枚ずつ選ぶ", () => {
    const frames = [f(0, A, 100), f(0.25, A, 300), f(0.5, A ^ 1n, 200), f(0.75, B, 150), f(1, B, 400), f(1.25, B ^ 3n, 100)];
    expect(pickFrames(frames).map((x) => x.time)).toEqual([0.25, 1]);
  });

  it("一瞬だけ映ったもの・何も写っていないものは除く", () => {
    const frames = [f(0, A, 300), f(0.25, A, 300), f(0.5, C, 900), f(0.75, B, 300), f(1, B, 300), f(1.25, A, 300, 2), f(1.5, A, 300, 2)];
    expect(pickFrames(frames).map((x) => x.time)).toEqual([0, 0.75]);
  });

  it("同じ領収書を映し直したら重複として1枚にする（シャープな方を残す）", () => {
    const frames = [f(0, A, 200), f(0.25, A, 200), f(0.5, B, 300), f(0.75, B, 300), f(1, A ^ 1n, 500), f(1.25, A, 100)];
    expect(pickFrames(frames).map((x) => x.time)).toEqual([0.5, 1]);
  });

  it("全体よりひどくぼけた場面は除く", () => {
    const frames = [f(0, A, 1000), f(0.25, A, 1000), f(0.5, B, 50), f(0.75, B, 40), f(1, C, 900), f(1.25, C, 800)];
    expect(pickFrames(frames).map((x) => x.time)).toEqual([0, 1]);
  });

  it("空の入力", () => {
    expect(pickFrames([])).toEqual([]);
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
  it("長さが不明なら空", () => {
    expect(sampleTimes(NaN)).toEqual([]);
  });
});
