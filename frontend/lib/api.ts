import type { Product, ProductKind, SkyReport, Story } from "./types.ts";
import mockProducts from "./mock/products.json" with { type: "json" };
import mockStories from "./mock/stories.json" with { type: "json" };

/** 화면 코드는 fetch 를 직접 부르지 않고 이 파일의 함수만 부른다. */

export type ApiMode = "mock" | "api";

export function apiMode(): ApiMode {
  return process.env.NEXT_PUBLIC_API_MODE === "api" ? "api" : "mock";
}

async function get<T>(path: string, mock: T): Promise<T> {
  if (apiMode() === "mock") return mock;
  const res = await fetch(path, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`${path} 응답이 ${res.status} 입니다`);
  return (await res.json()) as T;
}

export async function getProducts(kind?: ProductKind): Promise<Product[]> {
  const all = await get<Product[]>("/api/products", mockProducts as Product[]);
  return kind ? all.filter((p) => p.kind === kind) : all;
}

export async function getProduct(slug: string): Promise<Product | null> {
  const all = await getProducts();
  return all.find((p) => p.slug === slug) ?? null;
}

export async function getStories(): Promise<Story[]> {
  const all = await get<Story[]>("/api/archive", mockStories as Story[]);
  return [...all].sort((a, b) => b.order - a.order);
}

export async function getStory(slug: string): Promise<Story | null> {
  const all = await getStories();
  return all.find((story) => story.slug === slug) ?? null;
}

const SKY_VALUES = new Set<SkyReport["sky"]>(["clear", "partly", "overcast", "unknown"]);
const PRECIPITATION_VALUES = new Set<SkyReport["precipitation"]>(["none", "rain", "rain_snow", "snow", "unknown"]);
const nullableString = (value: unknown) => value === null || typeof value === "string";

function isSkyReport(value: unknown): value is SkyReport {
  if (value === null || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return SKY_VALUES.has(v.sky as SkyReport["sky"]) && PRECIPITATION_VALUES.has(v.precipitation as SkyReport["precipitation"])
    && nullableString(v.forecastFor) && nullableString(v.issuedAt) && nullableString(v.fetchedAt)
    && typeof v.stale === "boolean" && nullableString(v.message);
}

/**
 * 서울 하늘상태 (#80 계약). 로고 빛 번짐 보정에만 쓴다.
 * 공개 사이트는 상품이 mock 모드여도 이 API는 서버에 있으므로 모드와 상관없이 부른다.
 * 실패·형식 오류·지연은 null — 화면은 태양 고도만으로 그린다. 예외를 던지지 않는다.
 */
export async function getSky(): Promise<SkyReport | null> {
  try {
    const res = await fetch("/api/sky", { headers: { accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    const body: unknown = await res.json();
    return isSkyReport(body) ? body : null;
  } catch {
    return null;
  }
}
