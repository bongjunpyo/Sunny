import "server-only";
import type { SkyReport } from "../types.ts";

const SEOUL_GRID = { nx: "60", ny: "127" };
const FORECAST_URL = "https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getUltraSrtFcst";
const HOUR = 60 * 60 * 1000;
const REVALIDATE_MS = HOUR / 2;
const RETRY_MS = 60 * 1000;

function kstISO(timestamp: number): string {
  return new Date(timestamp + 9 * HOUR).toISOString().slice(0, 19) + "+09:00";
}

export function ultraShortBase(now: Date) {
  const latest = now.getUTCMinutes() < 30 ? now.getTime() - HOUR : now.getTime();
  const kst = kstISO(latest);
  return { baseDate: kst.slice(0, 10).replaceAll("-", ""), baseTime: kst.slice(11, 13) + "30" };
}

function forecastISO(date: unknown, time: unknown): string | null {
  if (typeof date !== "string" || !/^\d{8}$/.test(date) || typeof time !== "string" || !/^\d{4}$/.test(time)) {
    return null;
  }
  const iso = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}T${time.slice(0, 2)}:${time.slice(2)}:00+09:00`;
  const timestamp = Date.parse(iso);
  return Number.isFinite(timestamp) && kstISO(timestamp) === iso ? iso : null;
}

export function toSky(code: string): SkyReport["sky"] {
  switch (code) {
    case "1": return "clear";
    case "3": return "partly";
    case "4": return "overcast";
    default: return "unknown";
  }
}

export function toPrecipitation(code: string): SkyReport["precipitation"] {
  switch (code) {
    case "0": return "none";
    case "1": case "5": return "rain";
    case "2": case "6": return "rain_snow";
    case "3": case "7": return "snow";
    default: return "unknown";
  }
}

type Base = ReturnType<typeof ultraShortBase>;
type Forecast = { forecastFor: string; sky: SkyReport["sky"]; precipitation: SkyReport["precipitation"] };

async function fetchForecast(base: Base, key: string, now: Date): Promise<Forecast | null> {
  const url = new URL(FORECAST_URL);
  url.search = new URLSearchParams({
    serviceKey: key, pageNo: "1", numOfRows: "100", dataType: "JSON",
    base_date: base.baseDate, base_time: base.baseTime, ...SEOUL_GRID,
  }).toString();
  const response = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error("KMA forecast request failed");
  const payload = await response.json() as {
    response?: { header?: { resultCode?: string }; body?: { items?: { item?: unknown } } };
  } | null;
  const result = payload?.response?.header?.resultCode;
  if (result === "03") return null;
  if (result !== "00") throw new Error("KMA forecast unavailable");
  const items = payload?.response?.body?.items?.item;
  if (!Array.isArray(items)) return null;

  const forecasts = new Map<string, Partial<Record<"SKY" | "PTY", string>>>();
  for (const item of items as unknown[]) {
    if (item === null || typeof item !== "object") continue;
    const { category, fcstDate, fcstTime, fcstValue } = item as Record<string, unknown>;
    if (category !== "SKY" && category !== "PTY") continue;
    if (typeof fcstValue !== "string" && typeof fcstValue !== "number") continue;
    const forecastFor = forecastISO(fcstDate, fcstTime);
    if (!forecastFor) continue;
    const pair = forecasts.get(forecastFor) ?? {};
    pair[category] = String(fcstValue).trim();
    forecasts.set(forecastFor, pair);
  }

  let nearest: Forecast | null = null;
  let shortest = Infinity;
  for (const [forecastFor, { SKY, PTY }] of forecasts) {
    if (!SKY || !PTY) continue;
    const distance = Math.abs(Date.parse(forecastFor) - now.getTime());
    if (!nearest || distance < shortest || (distance === shortest && forecastFor > nearest.forecastFor)) {
      nearest = { forecastFor, sky: toSky(SKY), precipitation: toPrecipitation(PTY) };
      shortest = distance;
    }
  }
  return nearest;
}

export async function fetchSeoulSky(now: Date): Promise<SkyReport> {
  const key = process.env.KMA_SERVICE_KEY?.trim();
  if (!key) throw new Error("KMA forecast key is not configured");
  for (const base of [ultraShortBase(now), ultraShortBase(new Date(now.getTime() - HOUR))]) {
    const forecast = await fetchForecast(base, key, now);
    if (forecast) {
      return {
        region: "서울", ...forecast, issuedAt: forecastISO(base.baseDate, base.baseTime),
        fetchedAt: kstISO(Date.now()), stale: false, message: null,
      };
    }
  }
  throw new Error("KMA forecast has no matching items");
}

let lastGood: SkyReport | undefined;
let cached: SkyReport | undefined;
let refreshAt = 0;
let refresh: Promise<SkyReport> | undefined;

export function getSeoulSky(): Promise<SkyReport> {
  const now = new Date();
  if (cached && now.getTime() < refreshAt) return Promise.resolve(cached);
  refresh ??= fetchSeoulSky(now)
    .then(report => {
      lastGood = cached = report;
      refreshAt = Date.now() + REVALIDATE_MS;
      return report;
    })
    .catch(() => {
      cached = lastGood?.fetchedAt ? {
        ...lastGood, stale: true,
        message: `기상청 하늘상태를 받아오지 못해 ${lastGood.fetchedAt.slice(11, 16)} 기준으로 보여줍니다.`,
      } : {
        region: "서울", sky: "unknown", precipitation: "unknown",
        forecastFor: null, issuedAt: null, fetchedAt: null, stale: true,
        message: "하늘상태를 아직 받아오지 못했습니다.",
      };
      refreshAt = Date.now() + RETRY_MS;
      return cached;
    })
    .finally(() => { refresh = undefined; });
  return refresh;
}
