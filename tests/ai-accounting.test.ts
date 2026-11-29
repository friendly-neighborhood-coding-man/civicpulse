import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { ProviderError, type AnalysisProvider } from "@/lib/ai/providers/types";
import type { AnalysisResult } from "@/lib/ai/schema";
import { openDatabase, type Db } from "@/lib/db/connection";
import { run } from "@/lib/db/query";
import { DEMO_USERS } from "@/lib/db/seed";
import { requestAnalysis } from "@/lib/domain/analysis";
import { createDraftReport } from "@/lib/domain/reports";
import { toPublicUser, type PublicUser } from "@/lib/domain/users";
import { generateDraft } from "@/lib/services/assistant";
import { makeTestImage } from "./helpers/images";
import { VALID_RESULT } from "./helpers/analysis";

const dirs: string[] = [];

function tempDb(): { db: Db; file: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "civicpulse-accounting-"));
  dirs.push(dir);
  process.env.CIVICPULSE_DATA_DIR = dir;
  const file = path.join(dir, "test.sqlite");
  return { db: openDatabase(file), file };
}

function actor(index: number): PublicUser {
  const user = DEMO_USERS[index]!;
  return toPublicUser({
    id: user.id,
    handle: user.handle,
    display_name: user.displayName,
    role: user.role,
    created_at: new Date().toISOString(),
  });
}

const INPUT = {
  description: "보도 블록이 들떠 있어서 유모차가 지나가기 위험합니다.",
  category: "sidewalk",
  areaId: "seoul-mapo",
  landmark: "OO초등학교 후문",
};

async function createReport(db: Db, owner: PublicUser) {
  const image = await makeTestImage();
  const draft = generateDraft({
    userDescription: INPUT.description,
    category: "sidewalk",
    areaLabel: "서울 마포구",
    landmark: INPUT.landmark,
  });
  return createDraftReport(db, { actor: owner, input: INPUT, draft, image });
}

function okProvider(content: unknown = VALID_RESULT): {
  provider: AnalysisProvider;
  calls: () => number;
} {
  let count = 0;
  return {
    calls: () => count,
    provider: {
      mode: "live",
      provider: "test-openai",
      model: "test-model",
      external: true,
      async analyze() {
        count += 1;
        return {
          content,
          model: "test-model",
          usage: { inputTokens: 10, outputTokens: 5 },
          simulatedObservations: false,
        };
      },
    },
  };
}

/** A provider that blocks inside `analyze` until the test releases it. */
function gatedProvider(content: unknown = VALID_RESULT) {
  let count = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let markStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  const provider: AnalysisProvider = {
    mode: "live",
    provider: "test-openai",
    model: "test-model",
    external: true,
    async analyze() {
      count += 1;
      markStarted();
      await gate;
      return {
        content,
        model: "test-model",
        usage: { inputTokens: 10, outputTokens: 5 },
        simulatedObservations: false,
      };
    },
  };
  return { provider, calls: () => count, release, started };
}

function failingProvider(code: "timeout" | "provider_error" = "timeout") {
  let count = 0;
  return {
    calls: () => count,
    provider: {
      mode: "live",
      provider: "test-openai",
      model: "test-model",
      external: true,
      async analyze() {
        count += 1;
        throw new ProviderError(code, "stub failure");
      },
    } satisfies AnalysisProvider,
  };
}

const saved: Record<string, string | undefined> = {};
const LIMIT_KEYS = [
  "CIVICPULSE_AI_USER_DAILY_LIMIT",
  "CIVICPULSE_AI_DAILY_LIMIT",
  "CIVICPULSE_AI_PER_REPORT_LIMIT",
] as const;

function saveLimits() {
  for (const key of LIMIT_KEYS) saved[key] = process.env[key];
}

function restoreLimits() {
  for (const key of LIMIT_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
}

afterEach(() => {
  restoreLimits();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("AI call accounting", () => {
  it("invokes the provider once when identical requests overlap", async () => {
    const { db } = tempDb();
    const owner = actor(0);
    const report = await createReport(db, owner);
    const gate = gatedProvider();

    const first = requestAnalysis(db, owner, report.public_id, {
      provider: gate.provider,
      consent: true,
    });
    await gate.started;

    const second = requestAnalysis(db, owner, report.public_id, {
      provider: gate.provider,
      consent: true,
    });
    await expect(second).rejects.toMatchObject({
      status: 409,
      details: { reason: "ANALYSIS_IN_PROGRESS" },
    });

    gate.release();
    const result = await first;
    expect(result.analysis.status).toBe("completed");
    expect(gate.calls()).toBe(1);

    const rows = db
      .prepare("SELECT status, billable, analysis_id FROM ai_call_reservations")
      .all() as Array<{ status: string; billable: number; analysis_id: string }>;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "settled", billable: 1 });
    expect(rows[0]!.analysis_id).toBe(result.analysis.id);
    db.close();
  });

  it("blocks a second different report at a one-call global budget", async () => {
    saveLimits();
    process.env.CIVICPULSE_AI_DAILY_LIMIT = "1";
    const { db } = tempDb();
    const owner = actor(0);
    const firstReport = await createReport(db, owner);
    const secondReport = await createReport(db, owner);
    const gate = gatedProvider();

    const first = requestAnalysis(db, owner, firstReport.public_id, {
      provider: gate.provider,
      consent: true,
    });
    await gate.started;

    await expect(
      requestAnalysis(db, owner, secondReport.public_id, {
        provider: gate.provider,
        consent: true,
      }),
    ).rejects.toMatchObject({ status: 429 });

    gate.release();
    await first;
    expect(gate.calls()).toBe(1);
    const rows = db
      .prepare("SELECT COUNT(*) AS count FROM ai_call_reservations")
      .get() as { count: number };
    expect(rows.count).toBe(1);
    db.close();
  });

  it("counts a timed-out attempt against the live budget", async () => {
    saveLimits();
    process.env.CIVICPULSE_AI_DAILY_LIMIT = "1";
    const { db } = tempDb();
    const owner = actor(0);
    const firstReport = await createReport(db, owner);
    const secondReport = await createReport(db, owner);
    const failing = failingProvider("timeout");

    const first = await requestAnalysis(db, owner, firstReport.public_id, {
      provider: failing.provider,
      consent: true,
    });
    expect(first.analysis.status).toBe("fallback");
    expect(first.analysis.failure?.code).toBe("timeout");

    const second = okProvider();
    await expect(
      requestAnalysis(db, owner, secondReport.public_id, {
        provider: second.provider,
        consent: true,
      }),
    ).rejects.toMatchObject({ status: 429 });
    expect(second.calls()).toBe(0);

    const reservation = db
      .prepare("SELECT status, billable, failure_code FROM ai_call_reservations")
      .get() as { status: string; billable: number; failure_code: string };
    expect(reservation).toEqual({
      status: "failed",
      billable: 1,
      failure_code: "timeout",
    });
    db.close();
  });

  it("counts a malformed response as an attempt and blocks a retry", async () => {
    saveLimits();
    process.env.CIVICPULSE_AI_PER_REPORT_LIMIT = "1";
    const { db } = tempDb();
    const owner = actor(0);
    const report = await createReport(db, owner);
    const malformed = okProvider({ category: "sidewalk", observations: "not an array" });

    const first = await requestAnalysis(db, owner, report.public_id, {
      provider: malformed.provider,
      consent: true,
    });
    expect(first.analysis.failure?.code).toBe("schema_invalid");

    await expect(
      requestAnalysis(db, owner, report.public_id, {
        provider: malformed.provider,
        consent: true,
        refresh: true,
      }),
    ).rejects.toMatchObject({ status: 429 });
    expect(malformed.calls()).toBe(1);

    const reservation = db
      .prepare("SELECT status, billable, failure_code FROM ai_call_reservations")
      .get() as { status: string; billable: number; failure_code: string };
    expect(reservation).toEqual({
      status: "failed",
      billable: 1,
      failure_code: "schema_invalid",
    });
    db.close();
  });

  it("recovers a stale pending reservation after a simulated crash", async () => {
    const { db, file } = tempDb();
    const owner = actor(0);
    const report = await createReport(db, owner);
    const stale = new Date(Date.now() - 10 * 60_000).toISOString();
    run(
      db,
      `INSERT INTO ai_call_reservations (
         id, report_id, owner_id, input_fingerprint, mode, provider, model,
         billable, status, started_at
       ) VALUES (?, ?, ?, ?, 'live', 'test-openai', 'test-model', 1, 'pending', ?)`,
      ["air_stale", report.id, owner.id, "stale-fingerprint", stale],
    );

    // A restart must not erase the reservation or the report.
    db.close();
    const reopened = openDatabase(file);
    const provider = okProvider();
    const result = await requestAnalysis(reopened, owner, report.public_id, {
      provider: provider.provider,
      consent: true,
    });

    expect(result.analysis.status).toBe("completed");
    const rows = reopened
      .prepare("SELECT id, status FROM ai_call_reservations ORDER BY started_at")
      .all() as Array<{ id: string; status: string }>;
    expect(rows.find((row) => row.id === "air_stale")?.status).toBe("abandoned");
    reopened.close();
  });

  it("keeps simulation out of the live budget and accounting text-free", async () => {
    saveLimits();
    process.env.CIVICPULSE_AI_DAILY_LIMIT = "0";
    const { db } = tempDb();
    const owner = actor(0);
    const report = await createReport(db, owner);
    const mock: AnalysisProvider = {
      mode: "mock",
      provider: "simulation",
      model: null,
      external: false,
      async analyze(): Promise<{
        content: unknown;
        model: string | null;
        usage: { inputTokens: number | null; outputTokens: number | null };
        simulatedObservations: boolean;
      }> {
        return {
          content: VALID_RESULT as AnalysisResult,
          model: null,
          usage: { inputTokens: null, outputTokens: null },
          simulatedObservations: true,
        };
      },
    };

    const result = await requestAnalysis(db, owner, report.public_id, { provider: mock });
    expect(result.analysis.status).toBe("completed");

    const reservation = db
      .prepare("SELECT mode, billable, status FROM ai_call_reservations")
      .get() as { mode: string; billable: number; status: string };
    expect(reservation).toEqual({ mode: "mock", billable: 0, status: "settled" });

    // Accounting must never contain the citizen's text, prompt or image.
    const rows = db.prepare("SELECT * FROM ai_call_reservations").all();
    const serialized = JSON.stringify(rows);
    expect(serialized).not.toContain(INPUT.description);
    expect(serialized).not.toContain("유모차");
    expect(serialized).not.toContain("image");
    db.close();
  });
});
