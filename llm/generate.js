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
  buildChoiceContextPrompt,
  generateSafetyRules,
  buildRulesBubbles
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

    if (condition === "C2") {
      const prompt = buildC2Prompt(rootData, scenarioId, branch || "Stop");
      apiMessages = [{ role: "user", content: prompt }];
    } 
    let c3Stage = 0;        // Stage 6 후처리에서 쓰기 위해 바깥 스코프에 보관
    let c3Rules = null;     // 강제 결합용 수칙
    let c3Meta = null;      // 강제 결합용 연결 말풍선 정보
    if (condition === "C3") {
      // 🔧 stage 계산: 사용자(user) 메시지 개수 기반
      // 봇이 말풍선을 '|||'로 나눠 여러 메시지로 저장돼도 정확하게 계산됨
      const userTurnCount = (messages || []).filter(m => m.role === "user").length;
      const stage = Math.min(6, 1 + userTurnCount);
      c3Stage = stage;
      
      console.log(`   [Stage 계산] user 메시지 ${userTurnCount}개 → Stage ${stage}`);
      
      // Stage 6에서 강제 결합할 수칙 + 연결 말풍선 정보 미리 보관 (GPT가 빠뜨려도 코드가 붙임)
      if (stage >= 6) {
        const _i = rootData.incident || {};
        const _p = rootData.profile || rootData.userInfo || {};
        c3Rules = generateSafetyRules(_i.triggers, _p.profileCode || "", _i.riskType);
        c3Meta = {
          branch: branch || "Stop",
          name: _p.name || "OO",
          workContent: _i.processContent || _i.detailProcess || _i.majorProcess || "현장"
        };
      }
      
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
      max_tokens: 1500,   // Stage 6 긴 응답(수칡3개+코멘트) 잘림 방지
    };

    if (isJsonMode) {
      apiOptions.response_format = { type: "json_object" };
    }

    const r = await client.chat.completions.create(apiOptions);
    let output = r.choices?.[0]?.message?.content || "";

    // 🆕 Stage 6 안전수칙 강제 결합 (gpt-4o-mini가 템플릿을 끝까지 안 따르는 문제 보정)
    if (condition === "C3" && c3Stage >= 6 && c3Rules) {
      try {
        const parsed = JSON.parse(output);
        const bm = parsed.botMessage || "";
        const rulesBubbles = buildRulesBubbles(c3Rules);
        // 수칙 행동 첫 구절이 응답에 없으면 = GPT가 수칙을 빠뜨림 → 코드가 결합
        const firstAction = (c3Rules[0] && c3Rules[0].action) ? c3Rules[0].action.slice(0, 8) : "";
        if (firstAction && !bm.includes(firstAction)) {
          console.log("   [Stage 6] GPT가 수칙 누락 → 코드가 강제 결합");
          const slogan = "마지막으로 이 말을 가슴에 새기고 직접 입력해줘. '무너진 안전은 되돌릴 수 없지만, 지켜낸 안전은 미래를 만듭니다.'";
          // 🆕 수칙 앞 '연결 말풍선' 2개 (Stop/Go별로 다름) — 흐름이 끊기지 않게
          const wc = (c3Meta && c3Meta.workContent) || "현장";
          const nm = (c3Meta && c3Meta.name) || "OO";
          const isStop = (c3Meta && c3Meta.branch) === "Stop";
          const bridge = isStop
            ? `"너는 그런 리더가 될 수 있어, 나는 너 덕분에 살아있다고 말해도 과언이 아니야." ||| "앞으로 ${wc} 작업에서 사고를 막기 위해서 이 3가지 규칙을 꼭 지켜줘."`
            : `"하지만 3년 전의 ${nm}아, 너에겐 아직 기회가 있어." ||| "앞으로 ${wc} 작업에서 사고를 막기 위해서, 제발 이 3가지만은 목숨 걸고 지켜줘."`;
          // 기존 botMessage(도입부) + 연결 말풍선 + 수칙 말풍선 + 슬로건 안내
          parsed.botMessage = `${bm.replace(/\s*\|\|\|\s*$/,"")} ||| ${bridge} ||| ${rulesBubbles} ||| ${slogan}`;
          if (!parsed.quickReplies || parsed.quickReplies.length === 0) {
            parsed.quickReplies = ["무너진 안전은 되돌릴 수 없지만, 지켜낸 안전은 미래를 만듭니다."];
          }
          output = JSON.stringify(parsed);
        }
      } catch (e) {
        console.warn("   [Stage 6] 수칙 결합 중 파싱 실패, 원본 유지:", e.message);
      }
    }
    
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

module.exports = { generateOnce, chatOnce, generateScenarioContext };