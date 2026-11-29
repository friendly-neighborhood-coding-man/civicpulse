/**
 * Local OpenAI-compatible stub for the consent browser suite.
 *
 * It is NOT a model and must never be presented as one. It exists so the
 * browser suite can exercise the real client → server → external-provider path
 * (consent, request shape, provenance) without a key or a paid call.
 *
 * - POST /v1/responses: counts the call, requires an image part and a json_schema
 *   format, then returns a canned, schema-valid analysis after a short delay.
 * - GET /count: how many provider requests were made.
 */
import http from "node:http";

const port = Number.parseInt(process.env.AI_STUB_PORT ?? "3451", 10);

const RESULT = {
  category: "sidewalk",
  categoryConfidence: "medium",
  imageQuality: { clarity: "clear", note: "보도 표면이 밝게 보입니다." },
  imageMatchesDescription: "consistent",
  observations: ["격자 모양 줄눈이 있는 보도 포장면이 보입니다."],
  interpretations: ["보도블록이 깨지거나 들떠 있을 가능성이 있습니다."],
  safetyConcerns: ["보행자가 걸려 넘어질 우려가 있습니다."],
  uncertainties: ["실제 사고 발생 여부는 확인되지 않았습니다."],
  missingEvidence: ["파손 부위를 가까이에서 찍은 사진"],
  privacyWarnings: [],
  nextSteps: ["공개 전에 사진의 개인정보를 확인합니다."],
  clarificationQuestion: null,
  draft: {
    title: "보도블록 파손 점검 요청",
    summary: "보도 포장면에 갈라진 부분이 보입니다.",
    concern: "보행자가 걸려 넘어질 우려가 있습니다.",
    requestedAction: "관할 기관에서 현장을 확인해 주시기 바랍니다.",
  },
};

let calls = 0;

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

const server = http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/count") {
    json(res, 200, { calls });
    return;
  }
  if (req.method !== "POST" || req.url !== "/v1/responses") {
    json(res, 404, { error: "not found" });
    return;
  }

  calls += 1;
  let raw = "";
  req.on("data", (chunk) => {
    raw += chunk;
  });
  req.on("end", () => {
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      json(res, 400, { error: "body not json" });
      return;
    }
    const input = JSON.stringify(body.input ?? []);
    const format = body.text?.format;
    // The adapter must send one image and a strict json_schema request.
    if (!input.includes('"input_image"') || format?.type !== "json_schema") {
      json(res, 400, { error: "missing image or schema" });
      return;
    }

    setTimeout(() => {
      json(res, 200, {
        status: "completed",
        model: "stub-multimodal",
        output: [
          {
            type: "message",
            content: [{ type: "output_text", text: JSON.stringify(RESULT) }],
          },
        ],
        usage: { input_tokens: 1234, output_tokens: 567 },
      });
    }, 400);
  });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`ai-stub listening on http://127.0.0.1:${port}`);
});
