import type { SkyReport } from "./types.ts";

/** 머리말 로고 빛 번짐 — 서울의 지금 햇빛을 분위기로만 옮긴다 (#135). 밝기·자외선 수치로 쓰지 않는다. */

export const SEOUL = { lat: 37.5665, lon: 126.978 } as const;

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;
/** 예보 시각이 지금과 이보다 멀면 하늘상태를 쓰지 않는다 — 기상청 장애가 길 때 오래된 값 무시 */
const SKY_MAX_AGE_MS = 90 * 60_000;

const SKY_FACTOR: Record<SkyReport["sky"], number> = { clear: 1, partly: 0.9, overcast: 0.8, unknown: 1 };
const PRECIPITATION_FACTOR = 0.75;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** 저정밀 태양 위치식(J2000 기준 평균 경도·근점이각 → 적위·시간각). 대기 굴절은 넣지 않는다. 반환은 도 단위 고도. */
export function solarAltitude(date: Date, lat: number = SEOUL.lat, lon: number = SEOUL.lon): number {
  const n = date.getTime() / DAY_MS + 2440587.5 - 2451545.0;
  const meanLongitude = 280.46 + 0.9856474 * n;
  const meanAnomaly = (357.528 + 0.9856003 * n) * RAD;
  const eclipticLongitude = (meanLongitude + 1.915 * Math.sin(meanAnomaly) + 0.02 * Math.sin(2 * meanAnomaly)) * RAD;
  const obliquity = (23.439 - 0.0000004 * n) * RAD;
  const rightAscension = Math.atan2(Math.cos(obliquity) * Math.sin(eclipticLongitude), Math.cos(eclipticLongitude));
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(eclipticLongitude));
  const siderealTime = (280.46061837 + 360.98564736629 * n + lon) * RAD;
  const hourAngle = siderealTime - rightAscension;
  const latitude = lat * RAD;
  const sinAltitude =
    Math.sin(latitude) * Math.sin(declination) + Math.cos(latitude) * Math.cos(declination) * Math.cos(hourAngle);
  return Math.asin(Math.min(1, Math.max(-1, sinAltitude))) / RAD;
}

/** 밤(−6° 이하) 0 · 여명·황혼(−6°~0°) 0→0.1 · 해가 뜬 뒤 0.1 + 0.9 × sin(고도) */
export function sunGlow(altitude: number): number {
  if (!Number.isFinite(altitude) || altitude <= -6) return 0;
  if (altitude < 0) return ((altitude + 6) / 6) * 0.1;
  return clamp01(0.1 + 0.9 * Math.sin(Math.min(altitude, 90) * RAD));
}

/** 낮은 해일수록 따뜻한 색 — 0° 이하 1, 30° 이상 0 */
export function sunWarmth(altitude: number): number {
  if (!Number.isFinite(altitude)) return 1;
  return clamp01(1 - altitude / 30);
}

/** 하늘상태 보정 — 계약(#80) 값. 모르거나 오래된 값은 1(태양 고도만 사용). */
export function skyFactor(sky: SkyReport | null, now: Date): number {
  if (!sky || !sky.forecastFor) return 1;
  const forecastAt = Date.parse(sky.forecastFor);
  if (!Number.isFinite(forecastAt) || Math.abs(forecastAt - now.getTime()) > SKY_MAX_AGE_MS) return 1;
  const bySky = SKY_FACTOR[sky.sky] ?? 1;
  const raining = sky.precipitation === "rain" || sky.precipitation === "rain_snow" || sky.precipitation === "snow";
  return raining ? Math.min(bySky, PRECIPITATION_FACTOR) : bySky;
}

/** 화면에 칠할 세기 — 눈은 약한 빛에 더 민감하므로 제곱근으로 펴서 여명·흐린 날도 보이게 한다 */
export function glowPaint(glow: number): number {
  return Number.isFinite(glow) ? Math.sqrt(clamp01(glow)) : 0;
}

/** 구름·강수의 희뿌연 정도 — 보정 1이면 0, 0.75(강수)면 1 */
export function skyMist(factor: number): number {
  return Number.isFinite(factor) ? clamp01((1 - factor) / (1 - PRECIPITATION_FACTOR)) : 0;
}

export interface LogoLight {
  altitude: number;
  glow: number;
  warmth: number;
  skyFactor: number;
  /** CSS --sun-glow (glowPaint) */
  paint: number;
  /** CSS --sun-mist (skyMist) */
  mist: number;
}

/** 화면이 쓰는 값은 이것 하나다. glow = 태양 고도 곡선 × 하늘 보정 */
export function logoLight(now: Date, sky: SkyReport | null): LogoLight {
  const altitude = solarAltitude(now);
  const factor = skyFactor(sky, now);
  const glow = sunGlow(altitude) * factor;
  return { altitude, glow, warmth: sunWarmth(altitude), skyFactor: factor, paint: glowPaint(glow), mist: skyMist(factor) };
}
