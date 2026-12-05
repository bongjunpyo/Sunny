import { expect, test, type Page, type Route } from "@playwright/test";

/** 머리말 로고 빛 번짐 (#135) — 시각을 고정하고 /api/sky는 가짜 응답으로 바꾼다. 기상청은 부르지 않는다. */

const NOON = "2026-12-05T12:30:00+09:00";
const NIGHT = "2026-12-05T02:00:00+09:00";

function sky(sky: string, precipitation: string, forecastFor = "2026-12-05T12:00:00+09:00") {
  return { region: "서울", sky, precipitation, forecastFor, issuedAt: "2026-12-05T11:30:00+09:00",
    fetchedAt: "2026-12-05T11:51:00+09:00", stale: false, message: null };
}

const logo = (page: Page) => page.locator("header a[aria-label='SUNNY 홈']");
const glowOf = (page: Page, name: "--sun-glow" | "--sun-warm" | "--sun-mist") =>
  logo(page).evaluate((el, prop) => Number((el as HTMLElement).style.getPropertyValue(prop)), name);

async function openAt(page: Page, at: string, handler: (route: Route) => unknown) {
  await page.clock.setFixedTime(new Date(at));
  await page.route("**/api/sky", handler);
  await page.goto("/about");
}

test("겨울 낮 흐림 — 하늘 보정 0.8과 희뿌연 색이 로고에 들어간다", async ({ page }) => {
  await openAt(page, NOON, route => route.fulfill({ json: sky("overcast", "none") }));
  await expect(logo(page)).toHaveAttribute("data-sky-factor", "0.8");
  expect(await glowOf(page, "--sun-glow")).toBeGreaterThan(0.5);
  expect(await glowOf(page, "--sun-mist")).toBeCloseTo(0.8, 3);
  expect(await glowOf(page, "--sun-warm")).toBe(0);
  await expect(logo(page)).not.toHaveCSS("text-shadow", "none");
  await expect(logo(page)).toHaveText("sunny✳");
});

test("밤에는 하늘이 맑아도 번짐이 없다", async ({ page }) => {
  await openAt(page, NIGHT, route => route.fulfill({ json: sky("clear", "none", "2026-12-05T02:00:00+09:00") }));
  await expect(logo(page)).toHaveAttribute("data-sky-factor", "1");
  expect(await glowOf(page, "--sun-glow")).toBe(0);
  expect(Number(await logo(page).getAttribute("data-sun-altitude"))).toBeLessThan(-6);
});

test("/api/sky가 실패하면 태양 고도만으로 그린다", async ({ page }) => {
  await openAt(page, NOON, route => route.fulfill({ status: 500, body: "fail" }));
  await expect(logo(page)).toHaveAttribute("data-sky-factor", "1");
  expect(await glowOf(page, "--sun-glow")).toBeGreaterThan(0.7);
  expect(await glowOf(page, "--sun-mist")).toBe(0);
});

test("하늘상태 응답을 기다리지 않고 먼저 그린 뒤, 도착하면 보정한다", async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await openAt(page, NOON, async route => { await held; await route.fulfill({ json: sky("overcast", "rain") }); });
  await expect(logo(page)).toHaveAttribute("data-sky-factor", "1");
  expect(await glowOf(page, "--sun-glow")).toBeGreaterThan(0.7);
  release();
  await expect(logo(page)).toHaveAttribute("data-sky-factor", "0.75");
  expect(await glowOf(page, "--sun-mist")).toBe(1);
});

test("브라우저는 우리 서버의 /api/sky만 부른다", async ({ page, baseURL }) => {
  const requests: string[] = [];
  page.on("request", request => requests.push(request.url()));
  await openAt(page, NOON, route => route.fulfill({ json: sky("clear", "none") }));
  await expect(logo(page)).toHaveAttribute("data-sky-factor", "1");
  expect(requests).toContain(`${baseURL}/api/sky`);
  expect(requests.filter(url => /data\.go\.kr|kma\.go\.kr|serviceKey/i.test(url))).toEqual([]);
});

test("움직임 줄이기 설정이면 번짐 전환 애니메이션이 없다", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openAt(page, NOON, route => route.fulfill({ json: sky("clear", "none") }));
  await expect(logo(page)).toHaveCSS("transition-duration", "0s");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(logo(page)).toHaveCSS("transition-duration", "2.4s");
});
