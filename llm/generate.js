// llm/generate.js
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 변경 사항 (v2.1):
// - persona.js(BFI) import 완전 제거
// - 새 prompts.js 시그니처에 맞춤 (personaText 인자 제거)
// - 🔧 stage 계산 수정: messages.length/2 → user 메시지 개수 기반
//   (봇 말풍선 분할('|||')로 인한 stage 점핑 버그 해결)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

require("dotenv").config();
const { 
  buildC2Prompt, 
  buildC3System, 
  buildChoiceContextPrompt 
} = require("./prompts");

let _client = null;
async function getClient() {
  if (_client) return _client;
  try {
    const { default: OpenAI } = await import("openai");
    _client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    return _client;
  } catch (e) {
    console.error("❌ [Module Error] openai 라이브러리가 없습니다.");
    throw e;
  }
}

async function generateCore({ condition, payload, scenarioId, branch, messages }) {
  console.log(`\n--- [AI 요청] Condition: ${condition}, Branch: ${branch} ---`);
  
  try {
    const client = await getClient();
    const model = process.env.OPENAI_MODEL || "gpt-4o-mini"; 

    const rootData = (payload && payload.data) ? payload.data : payload;

    let apiMessages = [];
    let isJsonMode = false;

    // 참고: C1(사고사례 보고서)은 server.js의 라우트에서 직접 처리됨.
    //       (실제 KOSHA 사례 매칭 + 페르소나 안전수칙) → 여기서는 C2/C3만 처리.
    if (condition === "C2") {
      const prompt = buildC2Prompt(rootData, scenarioId, branch || "Stop");
      apiMessages = [{ role: "user", content: prompt }];
    } 
    else if (condition === "C3") {
      // 🔧 stage 계산: 사용자(user) 메시지 개수 기반
      // 봇이 말풍선을 '|||'로 나눠 여러 메시지로 저장돼도 정확하게 계산됨
      const userTurnCount = (messages || []).filter(m => m.role === "user").length;
      const stage = Math.min(6, 1 + userTurnCount);
      
      console.log(`   [Stage 계산] user 메시지 ${userTurnCount}개 → Stage ${stage}`);
      
      const sysInstruction = buildC3System(rootData, scenarioId, branch || "Stop", stage);
      
      apiMessages = [
        { role: "system", content: sysInstruction },
        ...(messages || []).map(m => ({ role: m.role, content: m.content || m.text || "" }))
      ];
      
      isJsonMode = true;
    }

    const apiOptions = {
      model: model,
      messages: apiMessages,
      temperature: 0.7,
    };

    if (isJsonMode) {
      apiOptions.response_format = { type: "json_object" };
    }

    const r = await client.chat.completions.create(apiOptions);
    const output = r.choices?.[0]?.message?.content || "";
    
    return { text: output, model };

  } catch (e) {
    console.error("❌ [AI 생성 에러]", e);
    if (condition === "C3") {
      return { text: JSON.stringify({ botMessage: "죄송합니다. 서버 통신에 문제가 발생했습니다.", quickReplies: ["다시 시도", "종료"] }) };
    }
    return { text: "죄송합니다. 서버 에러가 발생했습니다." };
  }
}

async function generateScenarioContext(payload) {
  try {
    const client = await getClient();
    const rootData = (payload && payload.data) ? payload.data : payload;
    const prompt = buildChoiceContextPrompt(rootData);

    const completion = await client.chat.completions.create({
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      messages: [{ role: "system", content: prompt }],
      temperature: 0.7,
      max_tokens: 250
    });

    return completion.choices[0].message.content;
  } catch (e) {
    console.error("Context Gen Error:", e);
    return "위험 상황을 발견했습니다. 진행할지 멈출지 선택해야 합니다.";
  }
}

async function generateOnce({ condition, branch, payload, scenarioId }) {
  const { text } = await generateCore({ condition, branch, payload, scenarioId });
  return text;
}

async function chatOnce({ payload, scenarioId, branch, messages }) {
  // stage를 응답에 포함시켜 프론트가 정확히 입력 모드를 결정하게 함
  const userTurnCount = (messages || []).filter(m => m.role === "user").length;
  const stage = Math.min(6, 1 + userTurnCount);
  const { text } = await generateCore({ condition: "C3", branch, payload, scenarioId, messages });
  return { text, stage };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🆕 안전성향 맞춤 시나리오 재작성
// 풀에서 가져온 시나리오를, 사용자 안전성향의 약점이
// "사고 원인"이 되도록 재작성. 사고분류(추락/끼임 등)는 KOSHA 원본 유지.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const path = require("path");
const fs = require("fs");

let _PERSONA_LIB_FOR_SCENARIO = {};
try {
  const libPath = path.join(__dirname, "safety_persona_lib.json");
  _PERSONA_LIB_FOR_SCENARIO = JSON.parse(fs.readFileSync(libPath, "utf8"));
} catch (e) {
  console.warn("⚠️ [generate.js] 페르소나 라이브러리 로드 실패:", e.message);
}

async function rewriteScenariosByPersona({ scenarios, profileCode }) {
  const persona = _PERSONA_LIB_FOR_SCENARIO[profileCode];
  if (!persona || !Array.isArray(scenarios) || scenarios.length === 0) {
    return scenarios;
  }

  try {
    const client = await getClient();
    const model = process.env.OPENAI_MODEL || "gpt-4o-mini";

    // 약점 2축 — 카드마다 다른 축을 건드려 동일 패턴 반복 방지
    const axes = persona.riskAxes || {};
    const axisNames = Object.keys(axes);
    let axesText = "";
    if (axisNames.length >= 2) {
      axesText = axisNames.map((name, i) => {
        const label = name.replace(/_/g, " ");
        const examples = (axes[name] || []).slice(0, 3).join("\n  - ");
        return `[\uc57d\uc810 \ucd95 ${String.fromCharCode(65 + i)}: ${label}]\n  - ${examples}`;
      }).join("\n\n");
    } else {
      // riskAxes 없으면 기존 riskBehaviorHints 폴백
      axesText = "- " + (persona.riskBehaviorHints || []).slice(0, 5).join("\n- ");
    }
    const scenarioList = scenarios.map((s, idx) =>
      `${idx + 1}. [사고분류: ${s.primaryAccident || "기타"}] ${s.scenario}`
    ).join("\n");

    const prompt = `
너는 건설안전 시나리오 작가다.
아래 시나리오들을 "${persona.name}" 성향 작업자의 약점이 '사고의 직접 원인'이 되도록 재작성하라.

[${persona.name}의 핵심 약점]
${persona.coreWeakness}

[이 성향의 약점은 아래 2개 축으로 나뉜다 (참고용, 직접 인용 금지)]
${axesText}

[재작성할 시나리오 ${scenarios.length}개]
${scenarioList}

[재작성 규칙]
1. 각 시나리오의 [사고분류]는 절대 바꾸지 마라. (추락이면 추락, 끌임이면 끌임 유지)
2. 사고가 일어나는 '공정·작업 내용'도 유지하라.
3. 단, 사고로 이어지는 '원인'을 위 성향의 약점이 작동한 결과로 다시 써라.
4. 3인칭("작업자가")으로 작성하되 2~3문장으로 간결하게.
5. 성향 코드(${profileCode})나 "약점", "성향" 같은 메타 표현은 시나리오에 쓰지 마라.
6. 각 시나리오는 [상황]→[성향 약점 작동]→[사고 발생] 흐름으로.

[출력 형식: JSON만, 다른 텍스트 없이]
{ "scenarios": ["재작성된 시나리오 1", "재작성된 시나리오 2"] }
`.trim();

    const r = await client.chat.completions.create({
      model,
      messages: [{ role: "user", content: prompt }],
      temperature: 0.7,
      response_format: { type: "json_object" }
    });

    const output = r.choices?.[0]?.message?.content || "";
    const parsed = JSON.parse(output);
    const rewritten = parsed.scenarios || [];

    return scenarios.map((s, idx) => ({
      ...s,
      scenario: rewritten[idx] || s.scenario,
      personaTailored: !!rewritten[idx],
      profileCode
    }));
  } catch (e) {
    console.error("❌ [시나리오 재작성 에러]", e.message);
    return scenarios;
  }
}

module.exports = { generateOnce, chatOnce, generateScenarioContext, rewriteScenariosByPersona };