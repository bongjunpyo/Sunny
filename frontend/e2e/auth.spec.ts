import { expect, test } from "@playwright/test";

test("로그인 화면은 이메일 인증 안내와 재설정 링크를 보여준다", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByText("가입한 이메일의 인증을 완료한 뒤 로그인해 주세요.")).toBeVisible();
  await expect(page.getByRole("link", { name: "비밀번호 재설정" })).toHaveAttribute("href", "/forgot-password");
});

test("잘못된 입력은 각각 오류를 보여준다", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("이메일").fill("demo@");
  await page.getByLabel("비밀번호").fill("123");
  await page.getByRole("button", { name: "로그인", exact: true }).click();

  await expect(page.getByText("이메일 형태가 아닙니다.")).toBeVisible();
  await expect(page.getByText("비밀번호는 8자 이상이어야 합니다.")).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test("가입은 필수 약관 동의가 있어야 한다", async ({ page }) => {
  await page.goto("/signup");
  await page.getByLabel("이메일").fill("demo@example.com");
  await page.getByLabel(/비밀번호/).fill("sunny2026");
  await page.getByLabel(/별명/).fill("데모");
  await page.getByRole("button", { name: "가입하기" }).click();
  await expect(page.getByText("필수 약관에 동의해야 가입할 수 있습니다.")).toBeVisible();
});

test("인증 API가 성공하면 마이페이지와 주문 내역 링크가 열린다", async ({ page }) => {
  let signedIn = false;
  const display = { user: { id: "00000000-0000-4000-8000-000000000001", nickname: "demo", email: "demo@example.invalid", isAnonymous: false }, session: { expiresAt: "2026-11-10T00:00:00.000Z" } };
  await page.route("**/api/auth/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/sign-in/email")) { signedIn = true; await route.fulfill({json:display}); }
    else if (path.endsWith("/sign-out")) { signedIn = false; await route.fulfill({json:{success:true}}); }
    else await route.fulfill({json:signedIn?display:null});
  });
  await page.goto("/login");
  await page.getByLabel("이메일").fill("demo@example.com");
  await page.getByLabel("비밀번호").fill("sunny2026");
  await page.getByRole("button", { name: "로그인", exact: true }).click();

  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("demo 님");
  await expect(page.getByRole("link", { name: "내 주문 요청 보기" })).toHaveAttribute("href", "/orders");
  await expect(page.getByRole("link", { name: "demo 님" })).toBeVisible();

  await page.getByRole("button", { name: "로그아웃" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("navigation", { name: "회원 메뉴" }).getByRole("link", { name: "로그인" })
  ).toBeVisible();
});

test("로그인하지 않으면 마이페이지가 로그인을 안내한다", async ({ page }) => {
  await page.goto("/account");
  await expect(page.getByText("회원 정보는 로그인 후")).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "로그인하기" })).toHaveAttribute("href", "/login");
});

test("비밀번호 재설정 요청은 계정 존재와 무관하게 같은 안내를 보여준다", async ({ page }) => {
  const bodies: unknown[] = [];
  await page.route("**/api/auth/request-password-reset", async route => {
    bodies.push(route.request().postDataJSON());
    await route.fulfill({ json: { message: "서버 고정 문구" } });
  });
  await page.goto("/login");
  await page.getByRole("link", { name: "비밀번호 재설정" }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
  await page.getByLabel("가입한 이메일").fill("demo@");
  await page.getByRole("button", { name: "재설정 메일 받기" }).click();
  await expect(page.getByText("이메일 형태가 아닙니다.")).toBeVisible();
  await page.getByLabel("가입한 이메일").fill("demo@example.com");
  await page.getByRole("button", { name: "재설정 메일 받기" }).click();
  await expect(page.getByText("비밀번호 재설정이 가능한 계정이면 안내 메일을 보냈습니다.")).toBeVisible();
  await expect(page.getByText("서버 고정 문구")).toHaveCount(0);
  expect(bodies).toEqual([{ email: "demo@example.com" }]);
});

test("메일 링크의 토큰은 주소창에서 사라지고 JSON 본문으로만 전송된다", async ({ page }) => {
  const token = "AbCdEfGhIjKlMnOpQrStUvWx";
  const bodies: unknown[] = []; const urls: string[] = [];
  await page.route("**/api/auth/reset-password", async route => {
    urls.push(route.request().url()); bodies.push(route.request().postDataJSON());
    await route.fulfill({ json: { success: true } });
  });
  await page.goto(`/reset-password#token=${token}`);
  await expect(page.getByLabel("새 비밀번호 확인")).toBeVisible();
  await expect(page).toHaveURL(/\/reset-password$/);
  await page.getByLabel("새 비밀번호 · 8자 이상").fill("sunny2026");
  await page.getByLabel("새 비밀번호 확인").fill("sunny2027");
  await page.getByRole("button", { name: "비밀번호 변경" }).click();
  await expect(page.getByText("두 비밀번호가 같지 않습니다.")).toBeVisible();
  await page.getByLabel("새 비밀번호 확인").fill("sunny2026");
  await page.getByRole("button", { name: "비밀번호 변경" }).click();
  await expect(page).toHaveURL(/\/login\?auth=password-reset$/);
  await expect(page.getByText("새 비밀번호로 로그인해 주세요")).toBeVisible();
  expect(bodies).toEqual([{ token, newPassword: "sunny2026" }]);
  expect(urls.every(url => !url.includes(token))).toBe(true);
});

test("토큰이 없거나 만료된 링크는 새 링크 받기를 안내한다", async ({ page }) => {
  await page.goto("/reset-password");
  await expect(page.getByText("재설정 링크가 올바르지 않습니다")).toBeVisible();
  await expect(page.getByRole("link", { name: "새 링크 받기" })).toHaveAttribute("href", "/forgot-password");

  await page.route("**/api/auth/reset-password", route => route.fulfill({ status: 400, json: { error: { code: "INVALID_TOKEN", message: "private" } } }));
  await page.goto("/login"); // 같은 경로에서 fragment만 바꾸면 새로 열리지 않으므로 다른 화면을 거친다
  await page.goto("/reset-password#token=AbCdEfGhIjKlMnOpQrStUvWx");
  await page.getByLabel("새 비밀번호 · 8자 이상").fill("sunny2026");
  await page.getByLabel("새 비밀번호 확인").fill("sunny2026");
  await page.getByRole("button", { name: "비밀번호 변경" }).click();
  await expect(page.getByText("유효하지 않거나 만료됐습니다")).toBeVisible();
  await expect(page.getByText("private")).toHaveCount(0);
});

test("로그인한 회원은 마이페이지에서 비밀번호 변경 메일을 요청한다", async ({ page }) => {
  const display = { user: { id: "00000000-0000-4000-8000-000000000001", nickname: "demo", email: "demo@example.invalid", isAnonymous: false }, session: { expiresAt: "2026-11-10T00:00:00.000Z" } };
  const requested: unknown[] = [];
  await page.route("**/api/auth/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/request-password-reset")) { requested.push(route.request().postDataJSON()); await route.fulfill({ json: { message: "fixed" } }); }
    else await route.fulfill({ json: display });
  });
  await page.goto("/account");
  await page.getByRole("button", { name: "회원 정보" }).click();
  await page.getByRole("button", { name: "비밀번호 변경 메일 받기" }).click();
  await expect(page.getByText("비밀번호 변경 메일을 보냈습니다")).toBeVisible();
  expect(requested).toEqual([{ email: "demo@example.invalid" }]);
});

test("회원 화면에 가로 스크롤이 없다", async ({ page }) => {
  for (const path of ["/login", "/signup", "/account", "/forgot-password", "/reset-password"]) {
    await page.goto(path);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(overflow).toBe(false);
  }
});
