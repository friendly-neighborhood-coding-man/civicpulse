import { expect, test, type Page } from "@playwright/test";

const STUB = `http://127.0.0.1:${process.env.AI_STUB_PORT ?? "3451"}`;

async function signIn(page: Page, name: string) {
  await page.goto("/");
  const panel = page.locator("#identity");
  await panel.getByRole("button", { name: new RegExp(name) }).click();
  await expect(panel.getByText(/현재 세션:/)).toContainText(name);
}

async function stubCalls(page: Page): Promise<number> {
  const response = await page.request.get(`${STUB}/count`);
  expect(response.status()).toBe(200);
  return ((await response.json()) as { calls: number }).calls;
}

test.describe("external image transfer consent", () => {
  test("is unchecked by default, blocks the call, and sends once after opt-in", async ({
    page,
    baseURL,
  }) => {
    await signIn(page, "김민지");

    const health = await page.request.get("/api/health");
    const healthBody = (await health.json()) as {
      data: { ai: { mode: string; configured: boolean; externalTransfer: boolean } };
    };
    expect(healthBody.data.ai).toMatchObject({
      mode: "live",
      configured: true,
      externalTransfer: true,
    });
    // The stub lives for the whole run; use its count as a baseline.
    const baseline = await stubCalls(page);

    await page.goto("/reports/new");
    await page.getByRole("button", { name: "보도 파손" }).click();
    await page.getByLabel("구역").selectOption("seoul-mapo");
    await page.getByLabel("제보 유형").selectOption("sidewalk");
    await page.getByLabel("무엇이 문제인가요?").fill("여기 길이 깨져서 위험해요");

    // The disclosure must not imply that resizing anonymises the photo.
    await expect(
      page.getByText(/얼굴·번호판 등 식별 가능한 부분이 자동으로 가려지지는 않습니다/),
    ).toBeVisible();

    const consent = page.getByRole("checkbox");
    await expect(consent).toBeVisible();
    await expect(consent).not.toBeChecked();

    // Without consent the browser must not create a draft or call the provider.
    await page.getByRole("button", { name: "AI로 제보 정리하기" }).click();
    // Next renders its own role="alert" route announcer, so match the message.
    await expect(
      page.getByText("사진과 설명을 외부 AI 서비스로 전송하려면 동의가 필요합니다."),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/reports\/new$/);
    expect(await stubCalls(page)).toBe(baseline);

    // Consent is an explicit, visible action — not a hidden default.
    await consent.check();
    await expect(consent).toBeChecked();

    const navigation = page.waitForURL(/\?ai=done$/);
    await page.getByRole("button", { name: "AI로 제보 정리하기" }).click();
    await expect(
      page.getByRole("button", { name: /AI가 사진을 보고 정리하는 중/ }),
    ).toBeVisible();
    await navigation;

    // The stub was called exactly once and its result is labelled as external.
    expect(await stubCalls(page)).toBe(baseline + 1);
    await expect(page.getByText("실제 AI 분석")).toBeVisible();
    await expect(page.getByText("시뮬레이션 · 모델 미호출")).toHaveCount(0);
    await expect(page.getByText("사진에서 직접 보이는 것")).toBeVisible();
    await expect(
      page.getByText(/openai-compatible:127\.0\.0\.1/),
    ).toBeVisible();
    await expect(page.getByText(/입력 1234 토큰/)).toBeVisible();

    const publicId = page.url().match(/\/reports\/([^?]+)/)?.[1];
    expect(publicId).toBeTruthy();

    // Repeating the HTTP request reuses the stored result: no second call.
    const replay = await page.request.post(`/api/reports/${publicId}/analysis`, {
      data: { consent: true, clarificationAnswer: null },
      headers: { origin: baseURL! },
    });
    expect(replay.ok()).toBe(true);
    expect(await stubCalls(page)).toBe(baseline + 1);
  });

  test("rejects a server-side analysis request without consent", async ({
    page,
    baseURL,
  }) => {
    await signIn(page, "김민지");
    await page.goto("/reports/new");
    await page.getByRole("button", { name: "보도 파손" }).click();
    await page.getByLabel("구역").selectOption("seoul-mapo");
    await page.getByLabel("제보 유형").selectOption("sidewalk");
    await page.getByLabel("무엇이 문제인가요?").fill("여기 길이 깨져서 위험해요");

    // Create the private draft without AI, then call the API directly.
    await page.getByRole("button", { name: "비공개 초안 만들기" }).click();
    // /reports/new also matches a generic segment pattern; wait for a real id.
    await page.waitForURL(/\/reports\/cp_/);
    const publicId = page.url().match(/\/reports\/(cp_[^?]+)/)?.[1];
    const baseline = await stubCalls(page);

    const response = await page.request.post(`/api/reports/${publicId}/analysis`, {
      data: { consent: false, clarificationAnswer: null },
      headers: { origin: baseURL! },
    });
    expect(response.status()).toBe(400);
    expect(await stubCalls(page)).toBe(baseline);
  });
});
