import test from "node:test";
import assert from "node:assert/strict";
import { glowPaint, logoLight, skyFactor, skyMist, solarAltitude, sunGlow, sunWarmth } from "../lib/sun-light.ts";
import type { SkyReport } from "../lib/types.ts";

const kst = (iso: string) => new Date(`${iso}+09:00`);
function dayMax(date: string): number {
  let max = -90;
  for (let minute = 11 * 60; minute <= 14 * 60; minute += 1) {
    const hh = String(Math.floor(minute / 60)).padStart(2, "0"), mm = String(minute % 60).padStart(2, "0");
    max = Math.max(max, solarAltitude(kst(`${date}T${hh}:${mm}:00`)));
  }
  return max;
}

test("서울 남중 고도 — 동지 약 29.0°, 하지 약 75.9°", () => {
  assert.ok(Math.abs(dayMax("2026-12-21") - 29.0) < 0.5, String(dayMax("2026-12-21")));
  assert.ok(Math.abs(dayMax("2026-06-21") - 75.9) < 0.5, String(dayMax("2026-06-21")));
});

test("서울 자정은 해가 지평선 아래 깊이 있고, 동지 일출 07:43 무렵은 지평선 근처다", () => {
  assert.ok(solarAltitude(kst("2026-12-21T00:00:00")) < -60);
  const sunrise = solarAltitude(kst("2026-12-21T07:43:00"));
  assert.ok(sunrise > -2 && sunrise < 1, String(sunrise));
});

test("번짐 곡선 — 밤 0, 여명 0→0.1, 해가 높을수록 커지고 1을 넘지 않는다", () => {
  assert.equal(sunGlow(-12), 0);
  assert.equal(sunGlow(-6), 0);
  assert.ok(Math.abs(sunGlow(-3) - 0.05) < 1e-9);
  assert.ok(Math.abs(sunGlow(0) - 0.1) < 1e-9);
  assert.equal(sunGlow(90), 1);
  assert.equal(sunGlow(Number.NaN), 0);
  let previous = -1;
  for (let altitude = -10; altitude <= 90; altitude += 1) {
    const glow = sunGlow(altitude);
    assert.ok(glow >= previous && glow <= 1);
    previous = glow;
  }
});

test("따뜻함 — 낮은 해 1, 30° 이상 0", () => {
  assert.equal(sunWarmth(-5), 1);
  assert.equal(sunWarmth(0), 1);
  assert.equal(sunWarmth(15), 0.5);
  assert.equal(sunWarmth(45), 0);
});

const NOW = kst("2026-12-05T12:10:00");
const report = (sky: SkyReport["sky"], precipitation: SkyReport["precipitation"], forecastFor: string | null = "2026-12-05T12:00:00+09:00"): SkyReport => ({
  region: "서울", sky, precipitation, forecastFor, issuedAt: "2026-12-05T11:30:00+09:00",
  fetchedAt: "2026-12-05T11:51:00+09:00", stale: false, message: null,
});

test("하늘 보정 — 계약(#80) 값, 강수는 0.75, 모르면 1", () => {
  assert.equal(skyFactor(null, NOW), 1);
  assert.equal(skyFactor(report("clear", "none"), NOW), 1);
  assert.equal(skyFactor(report("partly", "none"), NOW), 0.9);
  assert.equal(skyFactor(report("overcast", "none"), NOW), 0.8);
  assert.equal(skyFactor(report("clear", "rain"), NOW), 0.75);
  assert.equal(skyFactor(report("overcast", "snow"), NOW), 0.75);
  assert.equal(skyFactor(report("partly", "rain_snow"), NOW), 0.75);
  assert.equal(skyFactor(report("unknown", "unknown"), NOW), 1);
  assert.equal(skyFactor(report("overcast", "unknown"), NOW), 0.8);
});

test("하늘 보정 — 예보 시각이 90분 넘게 떨어졌거나 없으면 쓰지 않는다 (stale이어도 가까우면 쓴다)", () => {
  assert.equal(skyFactor(report("overcast", "rain", null), NOW), 1);
  assert.equal(skyFactor(report("overcast", "rain", "2026-12-05T10:00:00+09:00"), NOW), 1);
  assert.equal(skyFactor(report("overcast", "rain", "2026-12-05T13:00:00+09:00"), NOW), 0.75);
  assert.equal(skyFactor({ ...report("overcast", "none"), stale: true, message: "기상청 하늘상태를 받아오지 못해 11:51 기준으로 보여줍니다." }, NOW), 0.8);
  assert.equal(skyFactor(report("overcast", "none", "잘못된 시각"), NOW), 1);
});

test("logoLight — 번짐은 태양 곡선 × 하늘 보정, 밤에는 하늘과 상관없이 0", () => {
  const noon = logoLight(NOW, report("overcast", "none"));
  assert.equal(noon.skyFactor, 0.8);
  assert.ok(Math.abs(noon.glow - sunGlow(noon.altitude) * 0.8) < 1e-12);
  assert.ok(noon.glow > 0.3 && noon.glow < 0.6, String(noon.glow));
  const night = logoLight(kst("2026-12-05T23:00:00"), report("clear", "none", "2026-12-05T23:00:00+09:00"));
  assert.equal(night.glow, 0);
  assert.equal(night.warmth, 1);
});

test("칠할 세기와 희뿌연 정도 — 0~1, 밤 0, 맑음 안개 0, 강수 안개 1", () => {
  assert.equal(glowPaint(0), 0);
  assert.equal(glowPaint(0.25), 0.5);
  assert.equal(glowPaint(1), 1);
  assert.equal(glowPaint(2), 1);
  assert.equal(glowPaint(Number.NaN), 0);
  assert.equal(skyMist(1), 0);
  assert.ok(Math.abs(skyMist(0.9) - 0.4) < 1e-9);
  assert.ok(Math.abs(skyMist(0.8) - 0.8) < 1e-9);
  assert.equal(skyMist(0.75), 1);
});
