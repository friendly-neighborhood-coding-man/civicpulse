import fs from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

/**
 * One continuous product journey on a production build, run on a phone-sized
 * Chromium viewport and on desktop. Synthetic photo and demo identities only.
 *
 * Steps: sign in → photo + area + description → labelled simulation analysis →
 * apply/edit → mask and publish → anonymous read → support → moderated evidence
 * → follow-up draft and review → withdrawal and closed public routes.
 */

const SAMPLE = path.join(process.cwd(), "public", "samples", "sidewalk.jpg");

async function switchUser(page: Page, userId: string) {
  await page.goto("/");
  await page.locator("#demo-identity").selectOption(userId);
  await expect(page.locator("#demo-identity")).toHaveValue(userId);
}

test.describe("full product journey", () => {
  test("synthetic photo to withdrawal, including AI, publication and follow-up", async ({
    page,
    browser,
    baseURL,
  }) => {
    const suffix = test.info().project.name;
    const title = `E2E 보도블록 점검 ${suffix}`;

    // 1-2. A citizen starts from a synthetic photo, a district and a sentence.
    await switchUser(page, "demo-minji");
    await page.goto("/reports/new");
    await page.getByRole("button", { name: "보도 파손" }).click();
    await page.getByLabel("구역").selectOption("seoul-mapo");
    await page.getByLabel("주변 지형지물 (선택)").fill("OO초등학교 후문");
    await page.getByLabel("무엇이 문제인가요?").fill("여기 길이 깨져서 위험해요");
    await expect(
      page.getByText(/시뮬레이션 모드이며 사진은 외부로 전송되지 않습니다/),
    ).toBeVisible();

    // 3. The analysis is explicitly labelled as a simulation.
    await page.getByRole("button", { name: "AI로 제보 정리하기" }).click();
    await page.waitForURL(/\?ai=done$/);
    await expect(page.getByText("시뮬레이션 · 모델 미호출")).toBeVisible();
    await expect(page.getByText("사진에서 직접 보이는 것")).toBeVisible();
    await expect(page.getByText("확인되지 않은 것")).toBeVisible();
    await expect(page.getByText(/파손된 보도블록을 보수/)).toBeVisible();

    const publicId = page.url().match(/\/reports\/(cp_[^?]+)/)?.[1];
    expect(publicId).toBeTruthy();

    // 4-5. Apply the draft, then edit and save it as the citizen's own text.
    await page.getByRole("button", { name: "이 초안을 편집기에 적용" }).click();
    await expect(page.getByText("적용되었습니다. 아래에서 확인하세요.")).toBeVisible();
    // Applying triggers a server refresh that remounts the editor; wait for the
    // applied title before editing, so the fill and save hit the new fields.
    const titleInput = page.getByLabel("제목", { exact: true });
    await expect(titleInput).toHaveValue("보도블록 파손 의심 구간 점검 요청");
    await titleInput.fill(title);
    await expect(titleInput).toHaveValue(title);
    await page.getByRole("button", { name: "변경 저장" }).click();
    await expect(page.getByRole("button", { name: "저장됨" })).toBeVisible();

    // 6-7. Redaction preview and voluntary publication.
    const surface = page.getByRole("group", {
      name: "사진 위에 가림 영역을 그리는 영역",
    });
    await surface.scrollIntoViewIfNeeded();
    const box = await surface.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width * 0.2, box!.y + box!.height * 0.25);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width * 0.5, box!.y + box!.height * 0.6, {
      steps: 8,
    });
    await page.mouse.up();
    await expect(page.getByText(/가림 영역 1곳/)).toBeVisible();

    await page.getByRole("button", { name: "서버 미리보기 만들기" }).click();
    await expect(page.getByAltText("공개될 가림 처리된 사진 미리보기")).toBeVisible();
    await page.getByLabel(/사진에서 얼굴·번호판 등 개인정보를 직접 확인/).check();
    await page.getByLabel(/이 제보를 공개하는 데 동의합니다/).check();
    await page.getByLabel(/공개될 제목과 본문을 직접 읽었습니다/).check();
    const publish = page.getByRole("button", { name: "가림 처리 후 공개" });
    await expect(publish).toBeEnabled();
    await publish.click();
    await expect(page.getByText("공개됨", { exact: true })).toBeVisible();

    // 8. A signed-out visitor can read it.
    const anon = await browser.newContext();
    const anonPage = await anon.newPage();
    await anonPage.goto(`${baseURL}/issues/${publicId}`);
    await expect(anonPage.getByRole("heading", { level: 1 })).toContainText(title);
    await expect(anonPage.getByText(/시민 제보 · 공식 확인 아님/)).toBeVisible();
    await expect(anonPage.getByAltText("가림 처리된 제보 사진")).toBeVisible();

    // 9. Another demo citizen supports it; the count is participation, not proof.
    await switchUser(page, "demo-jun");
    await page.goto(`/issues/${publicId}`);
    await page.getByRole("button", { name: /지지하기/ }).click();
    await expect(page.getByRole("button", { name: /지지함/ })).toBeDisabled();
    // The tally is server-rendered; reload before asserting it.
    await page.reload();
    await expect(page.getByText(/지지 1명/)).toBeVisible();

    // 10. A neighbour adds evidence; a moderator reviews it with the photo.
    await switchUser(page, "demo-hana");
    const uploaded = await page.request.post(
      `/api/public/reports/${publicId}/evidence`,
      {
        headers: { origin: baseURL! },
        multipart: {
          photo: {
            name: "evidence.jpg",
            mimeType: "image/jpeg",
            buffer: fs.readFileSync(SAMPLE),
          },
          note: "보수 공사가 시작되지 않았고 임시 덮개만 놓여 있습니다.",
          ackNoSensitive: "true",
        },
      },
    );
    expect(uploaded.status()).toBe(202);
    const evidenceId = (await uploaded.json()).data.evidence.id as string;

    await switchUser(page, "demo-ops");
    await page.goto("/moderation");
    await expect(page.getByText("추가 근거 검토")).toBeVisible();
    await page.getByRole("button", { name: "승인" }).click();
    await expect(page.getByText(/검토를 기다리는 근거가 없습니다/)).toBeVisible();
    await anonPage.reload();
    await expect(
      anonPage.getByText(/보수 공사가 시작되지 않았고 임시 덮개만/),
    ).toBeVisible();

    // 11. The owner creates a follow-up draft and marks the human review done.
    await switchUser(page, "demo-minji");
    await page.goto(`/reports/${publicId}`);
    await expect(page.getByRole("heading", { name: "후속 요청 준비" })).toBeVisible();
    await page.getByRole("button", { name: "후속 요청 초안 만들기" }).click();
    await expect(page.getByText("검토 대기")).toBeVisible();
    await page.getByRole("button", { name: "검토 완료로 표시" }).click();
    await expect(page.getByText("검토 완료", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("link", { name: /안전신문고에서 직접 제출/ }),
    ).toHaveAttribute("href", "https://www.safetyreport.go.kr/");

    // 12. Withdrawal closes the public page, report photo and evidence photo.
    await page.getByRole("button", { name: "공개 중단", exact: true }).click();
    await page.getByRole("button", { name: "정말 공개 중단" }).click();
    await expect(page.getByText("공개 중단됨")).toBeVisible();

    await anonPage.goto(`${baseURL}/issues/${publicId}`);
    await expect(
      anonPage.getByRole("heading", { name: "찾을 수 없는 페이지입니다" }),
    ).toBeVisible();
    const reportPhoto = await anonPage.request.get(
      `/api/public/reports/${publicId}/photo`,
    );
    expect(reportPhoto.status()).toBe(404);
    const evidencePhoto = await anonPage.request.get(
      `/api/public/evidence/${evidenceId}/photo`,
    );
    expect(evidencePhoto.status()).toBe(404);

    await anon.close();
  });
});
