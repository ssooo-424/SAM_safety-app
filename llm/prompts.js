// llm/prompts.js
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 변경 사항 (v2):
// - safety_persona_lib_v2.json 통합
// - 한글 트리거 → T1~T7 코드 매핑
// - profileCode(FA/DA/IC/IR) 기반 안전수칙 표현 적용
// - T6은 페르소나 적용 없이 일반 처리
// - 새 데이터 구조 (majorProcess/detailProcess/sentence) 대응
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const path = require("path");
const fs = require("fs");
const {
  buildScenarioBasedSafetyRulesFromPayload,
  buildScenarioRulesForReport,
  buildScenarioRulesBubbles,
  formatScenarioRulesForPrompt
} = require("./safetyRulesEngine");

// 페르소나 라이브러리 로드 (모듈 시작 시 1회)
let PERSONA_LIB = {};
try {
  const libPath = path.join(__dirname, "safety_persona_lib.json");
  PERSONA_LIB = JSON.parse(fs.readFileSync(libPath, "utf8"));
  console.log(`✅ 페르소나 라이브러리 로드 완료 (v${PERSONA_LIB._meta?.version || "?"})`);
} catch (e) {
  console.warn("⚠️ safety_persona_lib.json 로드 실패:", e.message);
}

// 한글 트리거 → 코드 매핑
const TRIGGER_TO_CODE = {
  "일정/생산 압박 (빨리빨리)": "T1",
  "반복 작업이라 익숙해서": "T2",
  "안전보호구/절차가 불편해서": "T3",
  "주변 동료들과의 의사소통 미흡": "T4",
  "작업 공간 협소/자재 정리 안됨": "T5",
  "위험이 눈에 잘 안 보여서": "T6",
  "피로/집중력 저하": "T7",
  // 옛 형식도 폴백 지원
  "급박한 일정/압박": "T1",
  "반복·익숙함(늘 하던 일)": "T2",
  "안전보호구(PPE) 불편/귀찮음": "T3",
  "소통 부재/신호 혼선": "T4",
  "정리정돈 미흡/통로 장애": "T5",
  "시야 제한/사각지대": "T6",
  "야간·피로·집중저하": "T7"
};

// 트리거별 KOSHA 안전수칙 행동 (페르소나 약점 표현이 붙는 베이스)
// 형식: [트리거코드] => [3개의 행동]
const TRIGGER_KOSHA_ACTIONS = {
  "T1": [
    "작업 전 '10초 멈춤'으로 작업 순서를 재확인하기",
    "빨리 끝내는 것보다 안전하게 마치는 것이 우선임을 관리자와 공유하기",
    "독촉이 있을 때일수록 표준 작업 절차를 엄격히 준수하기"
  ],
  "T2": [
    "늘 하던 작업이라도 매일 안전 체크리스트를 새롭게 대조하기",
    "익숙함에 속아 생략했던 안전핀·잠금장치를 눈과 손으로 확인하기",
    "'설마 별일 있겠어'라는 생각이 들 때 가장 위험함을 인지하고 경계하기"
  ],
  "T3": [
    "불편하더라도 안전모 턱끈과 안전대 고리를 생명줄이라 생각하고 완벽히 착용하기",
    "작업 중 보호구가 흐트러지지 않았는지 동료와 서로 수시로 점검하기",
    "짧은 시간 작업이라도 예외 없이 규정된 보호구를 모두 착용하기"
  ],
  "T4": [
    "모든 중장비 작업 시 전담 신호수를 배치하고 약속된 신호만 사용하기",
    "작업 지시를 받을 때는 복명복창으로 서로의 의도를 명확히 확인하기",
    "주변 작업자와 간격이 좁을 때 육성으로 신호를 주고받은 뒤 이동하기"
  ],
  "T5": [
    "발판 위나 통로에 자재를 쌓아두지 않고 즉시 정리하기",
    "바닥의 기름기·수분·돌출된 못 등을 발견 즉시 제거하기",
    "작업 전후 5분간 주변 정리정돈을 습관화하기"
  ],
  "T6": [
    "사각지대가 발생하는 곳에 유도자를 배치하고 조명을 충분히 확보하기",
    "장비 운전자는 이동 전 주변에 사람이 없는지 360도 회전하며 직접 확인하기",
    "보행자는 장비의 회전 반경 내에 절대 진입하지 않고 안전 거리를 유지하기"
  ],
  "T7": [
    "집중력이 떨어지는 시간에 틈틈이 스트레칭하고 충분한 수분을 섭취하기",
    "피로도가 높을 때는 단독 작업을 피하고 2인 1조로 서로를 감시하기",
    "컨디션이 급격히 저하될 때 즉시 관리자에게 보고하고 휴식 시간을 갖기"
  ]
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 유틸 함수
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function pick(obj, path, fallback = null) {
  try {
    return path.split(".").reduce((acc, k) => acc?.[k], obj) ?? fallback;
  } catch {
    return fallback;
  }
}

function firstOf(val, fallback = "") {
  if (Array.isArray(val)) return val[0] || fallback;
  return val || fallback;
}

function joinSafe(val, sep = ", ", fallback = "") {
  if (Array.isArray(val)) return val.filter(Boolean).join(sep) || fallback;
  return val || fallback;
}

function getProcessText(incident) {
  const major = incident.majorProcess || "";
  const detail = incident.detailProcess || "";
  if (major && detail) {
    return major === detail ? major : `${major} > ${detail}`;
  }
  if (major) return major;
  if (detail) return detail;
  return joinSafe(incident.process, ", ", "현장 작업");
}

function getInjuryContext(riskType) {
  const mapping = {
    "추락": { part: "척추와 하반신", symptom: "하반신 마비로 인한 휠체어 생활" },
    "떨어짐": { part: "척추와 하반신", symptom: "하반신 마비로 인한 휠체어 생활" },
    "협착·끼임": { part: "손가락과 신경", symptom: "손가락 절단 및 신경 손상으로 인한 감각 소실" },
    "끼임": { part: "손가락과 신경", symptom: "손가락 절단 및 신경 손상으로 인한 감각 소실" },
    "깔림": { part: "갈비뼈와 장기", symptom: "복합 골절 및 장기 손상으로 만성 통증" },
    "낙하·비래": { part: "머리와 어깨", symptom: "뇌진탕 후유증과 만성 두통, 어지럼증" },
    "충돌·접촉": { part: "무릎과 골반", symptom: "복합 골절로 인한 보행 장애(절뚝거림)" },
    "충돌 및 접촉": { part: "무릎과 골반", symptom: "복합 골절로 인한 보행 장애(절뚝거림)" },
    "넘어짐": { part: "무릎과 손목", symptom: "관절 손상으로 인한 작업 능력 저하" },
    "감전·화재": { part: "피부와 신경", symptom: "심각한 화상 흉터와 신경병성 통증" },
    "감전": { part: "심장과 신경", symptom: "심장 부정맥과 신경 손상으로 인한 감각 이상" },
    "화상": { part: "피부와 표피", symptom: "심각한 화상 흉터와 만성 통증" },
    "붕괴·전도": { part: "전신", symptom: "장기간 입원과 재활이 필요한 복합 부상" },
    "절상(절단,찔림,베임)": { part: "손과 팔", symptom: "신경·힘줄 손상으로 손가락 움직임 제한" },
    "절상": { part: "손과 팔", symptom: "신경·힘줄 손상으로 손가락 움직임 제한" },
    "질식": { part: "호흡기와 뇌", symptom: "저산소증 후유증으로 인지 기능 저하" },
    "질병": { part: "호흡기와 근골격계", symptom: "만성 직업병으로 일상생활 제약" },
    "default": { part: "허리와 다리", symptom: "만성 디스크와 거동 불편" }
  };
  return mapping[riskType] || mapping["default"];
}

function getTimeGreeting() {
  const hour = new Date().getHours() + 9;
  if (hour >= 6 && hour < 12) return "오늘 하루도 안전하게 시작해야 해.";
  if (hour >= 12 && hour < 18) return "오후 작업도 집중력 잃지 마.";
  return "오늘 하루 고생 많았어. 편안한 저녁 보내.";
}

// 트리거(한글) 배열 → 코드 배열
function triggersToCodes(triggers = []) {
  return triggers
    .map(t => TRIGGER_TO_CODE[t])
    .filter(Boolean);
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 안전수칙 생성 — 페르소나(FA/DA/IC/IR) + 트리거 조합
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function generateSafetyRules(triggers = [], profileCode = "", riskType = "") {
  const triggerCodes = triggersToCodes(triggers);
  
  // 🆕 위험유형(사고분류)별 핵심 예방 행동 — 수칙1에 배치하여 리포트 사고유형과 직결
  const RISK_KEY_ACTION = {
    "추락": "안전대를 안전난간·생명줄에 체결하고 작업발판·개구부 덮개 상태를 먼저 확인하기",
    "끼임": "기계·설비의 전원을 차단하고 잠금(LOTO) 후 회전부·협착 위험 구간에 접근하기",
    "낙하": "상부 자재·공구의 결속과 낙하물 방지망을 확인하고 위험 반경 아래 출입을 통제하기",
    "충돌": "장비 이동 동선과 작업 구역을 분리하고 신호수 배치·접근 경고를 확인하기",
    "붕괴": "구조물·거푸집·흙막이의 고정과 지지 상태를 점검하고 전도 위험 구간을 통제하기",
    "감전": "작업 전 전원을 차단하고 검전기로 무전압을 확인한 뒤 절연 보호구를 착용하기",
    "질식": "밀폐공간 진입 전 산소·유해가스 농도를 측정하고 환기·감시인을 배치하기",
    "익사": "물가·수상 작업 시 구명조끼를 착용하고 추락·빠짐 방지 안전난간을 확인하기"
  };

  function normalizeRiskKey(rt) {
    if (!rt) return "";
    const s = String(rt);
    if (s.includes("추락") || s.includes("떨어짐")) return "추락";
    if (s.includes("협착") || s.includes("끼임")) return "끼임";
    if (s.includes("낙하") || s.includes("비래") || s.includes("맞음")) return "낙하";
    if (s.includes("충돌") || s.includes("부딪힘")) return "충돌";
    if (s.includes("붕괴") || s.includes("전도") || s.includes("무너짐") || s.includes("넘어짐")) return "붕괴";
    if (s.includes("감전") || s.includes("화재")) return "감전";
    if (s.includes("질식")) return "질식";
    if (s.includes("익사") || s.includes("빠짐")) return "익사";
    return "";
  }
  
  // 트리거 코드별로 KOSHA 행동 1~3개씩 수집 (3개 채울 때까지)
  const rules = [];
  const seenActions = new Set();

  // 🆕 수칙1: 사고유형 직결 행동 (있으면 먼저 추가)
  const riskKey = normalizeRiskKey(riskType);
  if (riskKey && RISK_KEY_ACTION[riskKey]) {
    const riskAction = RISK_KEY_ACTION[riskKey];
    const persona = profileCode ? PERSONA_LIB[profileCode] : null;
    const phrases = persona?.sameKindPhrases || [];
    const sameKindPhrase = phrases.length > 0 ? phrases[0] : "";
    // 사고유형 수칙엔 위험유형 자체를 missingPoint로
    const missingPoint = persona ? `'${riskKey}' 위험을 눈앞의 작업보다 먼저 보는 그 시선을` : "";
    rules.push({
      action: riskAction,
      triggerCode: "RISK",
      persona: profileCode || null,
      sameKindPhrase,
      missingPoint
    });
    seenActions.add(riskAction);
  }
  
  for (const code of triggerCodes) {
    if (rules.length >= 3) break;
    const actions = TRIGGER_KOSHA_ACTIONS[code] || [];
    
    for (const action of actions) {
      if (rules.length >= 3) break;
      if (seenActions.has(action)) continue;
      
      // 페르소나 적용 여부 결정
      // T6는 환경 요인이라 페르소나 없이 일반 처리
      const persona = (code !== "T6" && profileCode) ? PERSONA_LIB[profileCode] : null;
      const missingPoint = persona?.missingPointByTrigger?.[code] || "";
      // 수칙마다 다른 표현을 쓰도록 순환 인덱스 적용 (반복 방지)
      const phrases = persona?.sameKindPhrases || [];
      const sameKindPhrase = phrases.length > 0 ? phrases[rules.length % phrases.length] : "";
      
      rules.push({
        action,
        triggerCode: code,
        persona: profileCode || null,
        sameKindPhrase,
        missingPoint
      });
      seenActions.add(action);
    }
  }
  
  // 3개 못 채우면 default로
  const defaults = [
    "작업 시작 전 위험 요인을 스스로 찾아내고 안전 대책 세우기",
    "내 몸은 내가 지킨다는 마음으로 안전 보호구를 올바르게 착용하기",
    "불안전한 상태를 발견하면 즉시 작업을 중단하고 시정 조치 요청하기"
  ];
  while (rules.length < 3) {
    const action = defaults.shift();
    if (!action) break;
    if (seenActions.has(action)) continue;
    rules.push({ action, triggerCode: null, persona: null, sameKindPhrase: "", missingPoint: "" });
    seenActions.add(action);
  }
  
  return rules.slice(0, 3);
}

// LLM 프롬프트용 문자열로 변환 — 말풍선 단위 구조 명시
function formatRulesForPrompt(rules) {
  const ordinals = ["첫째", "둘째", "셋째"];
  return rules.map((r, idx) => {
    let text = `[수칙 ${idx + 1}]\n"${ordinals[idx]}, ${r.action}." (행동 말풍선 — 짧고 명확하게)`;
    if (r.missingPoint && r.sameKindPhrase) {
      text += `\n→ 이어서 별도 말풍선: "${r.sameKindPhrase}, ${r.missingPoint} 다시 잡아줄 거야" 톤으로 자연스럽게 재구성 (직접 인용 금지)`;
    } else {
      text += `\n→ 이어서 별도 말풍선: 이 수칙이 왜 중요한지 한 문장으로`;
    }
    return text;
  }).join("\n\n");
}

// Stage 6 전용: 수칙 3개를 완성된 말풍선('|||' 포함)으로 직접 조립
// LLM이 placeholder를 채우다 빠뜨리는 일을 막기 위해 실제 내용을 미리 박아넣음
function buildRulesBubbles(rules) {
  const ordinals = ["첫째", "둘째", "셋째"];
  const bubbles = [];
  rules.forEach((r, idx) => {
    // 행동 말풍선
    bubbles.push(`"${ordinals[idx]}, ${r.action}."`);
    // 페르소나 코멘트 말풍선
    if (r.missingPoint && r.sameKindPhrase) {
      bubbles.push(`"${r.sameKindPhrase}, ${r.missingPoint} 다시 잡아줄 거야."`);
    } else {
      bubbles.push(`"이 수칙은 사고를 막는 데 꼭 필요해."`);
    }
  });
  return bubbles.join(" ||| ");
}

// C1(보고서) 전용: 수칙 3개를 보고서용 텍스트로 조립 (페르소나 코멘트 포함)
// 채팅이 아니므로 '|||' 대신 줄바꿈으로, 행동 + 성향 코멘트를 함께 제공
function buildRulesForReport(rules) {
  return rules.map((r, idx) => {
    let line = `${idx + 1}. ${r.action}`;
    if (r.missingPoint && r.sameKindPhrase) {
      // 성향 코멘트를 한 문장으로 자연스럽게 덧붙임
      line += `\n   → ${r.sameKindPhrase}, ${r.missingPoint} 다시 점검하는 것이 중요합니다.`;
    }
    return line;
  }).join("\n\n");
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 컨텍스트 요약
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function summarizeContext(payload, scenarioId) {
  const p = payload.profile || payload.userInfo || {};
  const i = payload.incident || {};
  const processText = getProcessText(i);
  
  return `
[사용자 프로필]
- 이름: ${p.name || ""}, 소속: ${p.org || "현장"}, 직급: ${p.position || "작업자"}
- 직종: ${joinSafe(p.jobType, ", ", "작업자")}
- 가족: ${p.importantPerson || ""} (${p.importantPersonDetail || "정보 없음"})
- 안전성향: ${p.profileCode || "미정"}

[사고 상황]
- 공정: ${processText}
- 작업내용: ${i.processContent || ""}
- 위험유형(사고분류): ${i.riskType || ""}
- 트리거: ${joinSafe(i.triggers, ", ")}
- 선택한 시나리오: "${i.sentence || ""}"
  (⚠️ 이 시나리오 속 '작업자'는 제3자가 아니라 사용자 본인이다. 언급 시 반드시 2인칭("네가", "너가")으로 변환할 것)
- 예상 결과: ${i.consequence || ""}
- 강행 이유: ${i.feeling || ""}
`.trim();
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Choice 페이지 (시나리오 묘사)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function buildChoiceContextPrompt(payload) {
  const i = payload.incident || {};
  const processText = getProcessText(i);
  const spokenProcess = i.detailProcess || i.majorProcess || processText; // 묘사용 세부공정만
  const risk = i.riskType || "위험 상황";
  const triggers = joinSafe(i.triggers, ", ");
  const scenario = i.sentence || "작업 중 위험한 상황이 발생했습니다.";
  const feeling = i.feeling || "빨리 끝내고 싶은 마음";

  return `
    너는 건설 현장 안전 시뮬레이션의 내레이터야.
    참가자가 입력한 설문 데이터를 바탕으로, 사고가 일어나기 "직전의 상황"을
    **2~3문장의 짧고 담담한 2인칭("당신") 문장**으로 묘사해줘.

    [입력 데이터]
    - 작업 내용: ${spokenProcess}
    - 위험 유형: ${risk}
    - 주요 원인(트리거): ${triggers}
    - 참고 시나리오 (사고 결과까지 적혀 있음): "${scenario}"
    - 강행한다면 그 이유: ${feeling}

    [⚠️ 가장 중요한 규칙 — 인과관계와 톤]
    이 화면은 사용자가 "멈출지 / 강행할지"를 아직 선택하기 "전" 단계다.
    핵심: 사용자가 "부주의한 선택(강행)"을 할 수도 있을 만큼 갈등이 되어야 한다.
    그러려면 위험을 과장하거나 경고하지 말고, 담담하게 "사실만" 나열해야 한다.

    절대 금지 (너무 위험을 강조하면 누구나 멈추게 됨):
    - "위험이 가까워지고 있음을 느낍니다", "위험한 순간입니다", "아찔합니다" 같은 경고·긴장 유발 표현 금지
    - 사고 결과(다침, 베임, 떨어짐 등)를 쓰는 것 금지
    - 감정을 부추기는 묘사 금지

    권장 (사실만, 건조하게):
    - "안전 장치가 작동하지 않습니다." (사실)
    - "보호구는 착용하지 않은 상태입니다." (사실)
    - "다들 그냥 진행하는 분위기입니다." (사실)
    - 즉 상황의 객관적 조건만 나열하고, 그게 위험한지 아닌지의 "판단"은 사용자에게 맡긴다.

    [작성 가이드]
    1. "당신은 지금 ${spokenProcess} 중입니다."로 시작할 것.
    2. 현재 상황의 객관적 조건(안전장치 상태, 보호구, 분위기 등)을 사실로만 나열할 것.
    3. '강행한다면 그 이유(${feeling})'를 사용자의 내면 갈등으로 자연스럽게 녹일 것.
    4. 마지막은 "이대로 진행할지 멈출지 선택해야 합니다." 로 끝낼 것.
    5. 문체: 건조하고 담담하게. 위험을 강조하지 말 것. (~합니다 체)
  `;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// C2 (편지) — 페르소나 적용 안전수칙
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function buildC2Prompt(payload, scenarioId, branchChoice) {
  const p = payload.profile || payload.userInfo || {};
  const i = payload.incident || {};
  
  const name = p.name || "OO";
  const jobType = joinSafe(p.jobType, "/", "작업자");
  const spokenJob = (Array.isArray(p.jobType) ? p.jobType[0] : p.jobType) || "작업자"; // 인사용 첫 직종만
  const processText = getProcessText(i);
  const spokenProcess = i.detailProcess || i.majorProcess || processText; // 대화·편지에서 말할 땐 세부공정만
  const triggers = joinSafe(i.triggers, ", ", "바쁘고 귀찮아서");
  const who = p.importantPerson || "가족";
  const whoDetail = p.importantPersonDetail || "";
  const riskType = i.riskType || "사고";
  const scenario = i.sentence || "";
  const profileCode = p.profileCode || "";
  
  const injury = getInjuryContext(riskType);
  const isStop = (branchChoice === "Stop");
  
  // 페르소나 + 트리거 기반 안전수칙 3개
  // 시나리오 기반 감소대책 + 트리거/성향 기반 안전수칙 3개
  const scenarioRulesResult = buildScenarioBasedSafetyRulesFromPayload(payload);
  const rules = scenarioRulesResult.rules;
  const rulesText = buildScenarioRulesForReport(rules);

  console.log(
    `✅ [C2 안전수칙] source=${scenarioRulesResult.source}, measures=${scenarioRulesResult.measuresCount}, rules=${rules.length}`
  );

  let narrativeGuide = "";
  
  if (isStop) {
    narrativeGuide = `
    [편지 작성 흐름: 안도와 행복 (Branch: Stop)]
    1. 도입: "안녕, 나는 3년 후의 ${name}(이)야. 요즘 ${spokenJob}으로 ${spokenProcess} 하느라 고생 많았어." 라고 따뜻하게 격려하며 시작.
    2. 상황 회상: 그날 사용자가 마주했던 위험 상황은 "${scenario}" (3인칭으로 적혀 있지만 '작업자' = 편지 받는 사용자 본인). 이 상황을 2인칭("네가 ~하다가")으로 변환해서 "그날 그런 위험한 상황을 마주했지만, '${triggers}' 같은 이유에 휘둘리지 않고 안전수칙을 확실히 이행해서 안전하게 작업을 마무리 했던거 기억나?" 라고 칭찬할 것.

       [🚨 어디까지 쓸지 — 가장 중요]
       위 시나리오 문장을 그대로 복사해서 쓰지 말 것. 반드시 자기 문장으로 다시 쓸 것.
       사고가 일어나기 '직전, 위험을 무릅쓸 뻔한 그 순간'까지만 회상시킨다.
       시나리오에 사고 결과(추락·균형상실·떨어짐·끼임·감전 등)가 적혀 있어도 그 결과 부분은 절대 쓰지 말 것.
       ❌ 금지(시나리오 복붙 + 3인칭 + 사고 결과): "작업자가 안전난간이 미설치된 발판 외측 단부에서 균형을 잃고 추락하는", "떨어질 뻔했지", "발을 헛디딜 뻔했어"
       ✅ 허용(2인칭 + 위험 조건까지만): "네가 안전난간도 없는 자리에서 작업해야 했잖아", "안전고리도 안 걸고 올라갈 뻔했잖아"
       ⚠️ "작업자가", "그 작업자는" 같은 3인칭 표현 절대 금지. 반드시 "네가/너는"으로.
    3. 결과(신체): 별일 없이 퇴근해서 씻고 시원한 물 한 잔 마시는 상쾌한 기분 묘사.
    4. 결과(가족): 주말에 ${who}와 함께 보내는 평범하지만 소중한 일상 묘사.
    5. 마무리 및 수칙 안내: "잠깐의 편함보다 미래를 생각하고 안전을 소중하게 여기는 행동으로 너는 현장에서도 안전수칙을 잘 지키는 근로자로 인정받았어. 네가 지켜냈던 아래 3가지 수칙을 앞으로도 잊지 마." 라고 말하며 편지 맨 마지막에 다음 3가지 수칙을 나열할 것.
    
    [안전수칙 3개 — 아래를 '1. 2. 3.' 번호와 함께 편지 맨 마지막에 그대로 출력할 것. '→'로 시작하는 설명 문장도 그대로 유지하고 바꾸거나 줄이지 말 것]
    ${rulesText}
    `;
  } else {
    narrativeGuide = `
    [편지 작성 흐름: 후회와 고통 (Branch: Go)]
    1. 도입: "안녕, 나는 3년 후의 ${name}(이)야. ${spokenJob}으로 ${spokenProcess} 하느라 고생 많겠네." (슬픈 어조, 회상하듯)
    2. 상황 회상: 그날 사용자가 마주했던 위험 상황은 "${scenario}" (3인칭으로 적혀 있지만 '작업자' = 편지 받는 사용자 본인). 이 상황을 2인칭("네가 ~하다가")으로 변환해서 "그날 그런 상황에서 '${triggers}' 같은 핑계로 안전수칙을 무시했던 게 너무 후회돼." 라고 자책할 것.

       [🚨 어디까지 쓸지 — 가장 중요]
       위 시나리오 문장을 그대로 복사해서 쓰지 말 것. 반드시 자기 문장으로 다시 쓸 것.
       이 단계에서는 사고가 일어나기 '직전, 위험을 무릅쓴 행동/선택'까지만 쓴다.
       시나리오에 사고 결과(추락·균형상실·떨어짐·끼임·감전 등)가 적혀 있어도 그 결과 묘사는 여기서 쓰지 말 것.
       (다친 결과는 3번에서 다루므로, 2번에서 미리 사고 장면을 재현하면 중복된다.)
       ❌ 금지(시나리오 복붙 + 3인칭 + 사고 장면 재현): "작업자가 안전난간이 미설치된 발판 외측 단부에서 균형을 잃고 추락하는 그 순간", "몸의 중심이 흔들리며 떨어지면서", "발을 헛디뎌"
       ✅ 허용(2인칭 + 위험한 선택까지만): "네가 안전난간도 없는 발판 바깥쪽에서 작업했잖아", "안전고리도 안 걸고 그냥 올라갔잖아"
       ⚠️ "작업자가", "그 작업자는" 같은 3인칭 표현 절대 금지. 반드시 "네가/너는"으로.
    3. 결과(신체): 그 선택으로 인해 지금 ${injury.part}를 다쳐 ${injury.symptom} 상태로 고통받는 현실 묘사. 밥 먹고 씻는 평범한 일상조차 어렵게 되었음.
    4. 결과(가족): ${who}에게 평범한 일상을 함께하지 못하는 상황이 후회됨. 그리고 항상 아픈 나를 보면서 속상해 하는 ${whoDetail}에게 미안한 심정.
    5. 현실: 병원비와 생계 걱정, 다시는 일을 못 한다는 막막함 토로.
    6. 깨달음(가치 전환): 잃고 나서야 알게 된 것을 담담히 전할 것. 
       "지금 네가 평범하고 당연하게 여기는 그 일상보다 소중한 건 없다"는 깨달음을 
       구체적인 일상 장면(출근길, 퇴근 후 씻는 것, ${who}와 밥 먹는 것 등)에 빗대어 말할 것. 
       이어서 "'${triggers}' 같은 이유로 조금 더 빨리 끝내려다, 늘 하던 일이라 익숙하다는 이유로 
       안전수칙을 놓치는 그 잠깐이 이 모든 걸 앗아간다"는 점을 짚을 것. 
       ⚠️ 훈계조("~해야 한다")가 아니라, 먼저 겪은 사람이 담담히 알려주는 어조로 쓸 것.
    7. 희망적 행동 촉구 및 수칙 안내 (결론): "하지만 3년 전의 너에게는 아직 이 끔찍한 미래를 바꿀 기회가 있어. 지금 당장 아래의 3가지 안전수칙을 지킨다면, 나와 같은 고통을 피하고 사랑하는 가족과의 소중한 일상을 지켜낼 수 있을 거야." 라고 당부할 것. (⚠️ "꼭 살아남아줘" 같은 극단적이고 과하게 부정적인 표현은 절대 쓰지 말 것). 그리고 편지 맨 마지막에 반드시 다음 3가지 수칙을 나열할 것.

    [안전수칙 3개 — 아래를 '1. 2. 3.' 번호와 함께 편지 맨 마지막에 그대로 출력할 것. '→'로 시작하는 설명 문장도 그대로 유지하고 바꾸거나 줄이지 말 것]
    ${rulesText}
    `;
  }

  return `
    당신은 3년 후의 '${name}'(미래자아)입니다.
    3년 전(현재)의 나에게 보내는 편지를 작성하세요.
    
    [형식 가이드]
    - 수신인: "To. ${name}" 으로 시작할 것.
    - 분량: 편지 본문 ${isStop ? '450~600자' : '550~700자'} (맨 마지막 안전수칙 3개는 이 분량에 포함하지 않음)
    - 말투: ${isStop ? '행복하고 다정한' : '처절하고 간곡한'} 어조 유지.

    ${narrativeGuide}

    [페르소나 표현 작성 시 절대 규칙]
    - 페르소나 유형 코드(FA/DA/IC/IR)나 진단명을 사용자에게 직접 언급하지 말 것
    - "너는 ~한 사람이야" 같은 단정 금지
    - "누구나 그렇지" 같은 일반화 금지
    - 가이드의 표현을 직접 인용하지 말고 자연스럽게 재구성할 것
  `;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// C3 (채팅) — 페르소나 적용 안전수칙
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function buildC3System(payload, scenarioId, branch, stage) {
  const ctx = summarizeContext(payload, scenarioId);
  const p = payload.profile || payload.userInfo || {};
  const i = payload.incident || {};
  
  const name = p.name || "OO";
  const who = p.importantPerson || "가족";
  const whoDetail = p.importantPersonDetail || "";
  const riskType = i.riskType || "";
  const triggers = joinSafe(i.triggers, ", ");
  const scenario = i.sentence || "";
  const profileCode = p.profileCode || "";
  const feeling = i.feeling || "";          // Q3: 사용자가 선택한 강행 이유
  const consequence = i.consequence || "";  // Q2: 사용자가 적은 예상 결과
  
  const jobType = joinSafe(p.jobType, "/", "작업자");
  const spokenJob = (Array.isArray(p.jobType) ? p.jobType[0] : p.jobType) || "작업자"; // 인사용 첫 직종만
  const processText = getProcessText(i);
  const spokenProcess = i.detailProcess || i.majorProcess || processText; // 대화에서 말할 땐 세부공정만
  const workContent = i.processContent || processText; // 안전수칙 도입부에 쓸 작업내용
  const injury = getInjuryContext(riskType);
  const timeGreeting = getTimeGreeting();
  
  // 페르소나 + 트리거 기반 안전수칙 3개
  // 시나리오 기반 감소대책 + 트리거/성향 기반 안전수칙 3개
  const scenarioRulesResult = buildScenarioBasedSafetyRulesFromPayload(payload);
  const rules = scenarioRulesResult.rules;
  const rulesText = formatScenarioRulesForPrompt(rules);

  console.log(
   `✅ [C3 안전수칙] source=${scenarioRulesResult.source}, measures=${scenarioRulesResult.measuresCount}, rules=${rules.length}`
  );


  const splitInstruction = `
[형식 규칙: 말풍선 나누기]
- 2~3문장 이상 길어지면, 문맥에 따라 '|||' 기호를 넣어라.
- '|||'가 있는 곳에서 말풍선이 나뉜다.
- 예시: "안녕. ||| 반가워."
  `.trim();

  let stageGuide = "";
  let quickReplyGuide = ""; 

  if (stage === 1) {
    stageGuide = `
      [대화의 목적 및 역할]
      과거의 나에게 미래의 내가 담백하게 첫인사를 건네고, 현장의 피로감에 대해 공감하기.

      [반드시 포함해야 할 3가지 핵심 내용 (자연스럽게 연결할 것)]
      - "안녕, 나는 3년 후의 ${name}(이)야." |||
      - "${spokenJob}으로 ${spokenProcess} 하느라 고생 많았어." |||
      - "${triggers || '일정 압박'} 때문에 안전수칙이 솔직히 좀 귀찮거나, 놓치게 되는 경우는 없어?"

      [🚨 절대 지켜야 할 통제 규칙]
      1. 위 3가지 내용의 뼈대만 전달하고 곧바로 말하기를 멈추세요.
      2. 질문의 목적은 '수칙을 놓친 적이 있는지'를 묻는 것입니다. "어떻게 대처해?", "경험을 공유해줘" 같은 구체적 상황을 요구하는 질문을 추가하지 마세요.
      3. 문장 앞에 번호(1, 2, 3)를 매기지 마세요. 가상의 회사명이나 직급을 지어내지 마세요.
      4. 질문형식으로 말을 마치시오.
    `;
    
    if (branch === "Stop") {
      quickReplyGuide = `
        현재 AI의 질문에 대해 딱 1개의 대답 후보만 생성하세요.
        사용자는 이미 직전 단계에서 '작업 중지(안전 준수)'를 선택한 상태입니다.
        
        [사용자가 사전설문에서 직접 선택한 '강행하고 싶어지는 이유']: "${feeling || "빨리 끝내고 쉬고 싶어서"}"
        
        위 이유를 자연스럽게 녹여서, "그런 유혹이 들 때도 있지만 그래도 지키려 노력한다"는
        뉘앙스의 구어체 평문 1개를 배열에 채워주세요.
        예시 (feeling이 "빨리 끝내고 쉬고 싶어서"인 경우):
        "솔직히 빨리 끝내고 쉬고 싶은 마음이 들 때도 있지만, 그래도 꼭 지키려고 노력해."
      `;
    } else {
      quickReplyGuide = `
        현재 AI의 질문에 대해 딱 1개의 대답 후보만 생성하세요.
        사용자는 이미 직전 단계에서 '작업 강행'을 선택한 상태입니다.
        
        [사용자가 사전설문에서 직접 선택한 '강행 이유']: "${feeling || "빨리 끝내고 쉬고 싶어서"}"
        
        위 이유를 자연스럽게 녹여서, 수칙을 놓치는 걸 일정 부분 인정하는
        뉘앙스의 구어체 평문 1개를 배열에 채워주세요.
        예시 (feeling이 "빨리 끝내고 쉬고 싶어서"인 경우):
        "솔직히 빨리 끝내고 쉬고 싶어서 놓치는 경우가 있어."
        예시 (feeling이 "어차피 다들 그렇게 하니까"인 경우):
        "솔직히 다들 다들 크게 신경 안 쓰는 분위기라 나도 그냥 넘어갈 때가 있어."
      `;
    }
  }
  else if (stage === 2) {
    if (branch === "Stop") {
      stageGuide = `
        목표: 칭찬과 회상.
        [당시 사용자가 마주했던 상황 (3인칭으로 적혀 있지만 '작업자' = 사용자 본인)]: "${scenario}"
        지시: 위 상황을 2인칭("네가 ~하다가", "너가 ~했을 때")으로 변환해서 회상시킬 것.
        [🚨 어디까지 말할지 — 가장 중요]
        사고가 일어나기 '직전, 위험을 무릅쓸 뻔한 그 순간'까지만 회상시킨다.
        시나리오에 사고 결과(추락·균형상실·떨어짐·끼임·감전 등)가 적혀 있어도 그 결과 부분은 절대 말하지 말 것.
        ❌ 금지(사고난 것처럼 들림): "균형을 잃을 뻔", "떨어질 뻔", "발을 헛디딜 뻔"
        ✅ 허용(위험 조건까지): "안전난간도 없는 자리였잖아", "안전고리 안 걸고 올라갈 뻔했잖아"
        예: "정말 다행이야. ||| 그때 안전난간도 없는 자리에서 ${spokenProcess} 해야 했는데, '${triggers}' 때문에 바쁘고 귀찮았을 텐데 도대체 어떻게 멈출 생각을 했어?"
        ⚠️ "작업자가"라는 3인칭 표현 절대 금지. 반드시 "네가/너가"로.
      `;
      quickReplyGuide = `사용자가 어떻게 멈출 수 있었는지 묻고 있습니다. 대답 후보 3개를 아래 3가지 컨셉으로, 반드시 완성된 구어체 문장으로 작성하세요 (단어만 쓰지 말 것):
        1. 규칙 중심 → 예: "그래도 규칙은 지켜야 한다고 생각했어"
        2. 가족 중심 → 예: "가족 얼굴이 떠올라서 멈출 수 있었어"
        3. 현실적 손해 회피 → 예: "다치면 나만 손해라는 생각이 들었어"`;
    } else {
      stageGuide = `
        목표: 안타까움과 회상.
        [당시 사용자가 마주했던 상황 (3인칭으로 적혀 있지만 '작업자' = 사용자 본인)]: "${scenario}"
        지시: 위 상황을 2인칭("네가 ~하다가", "너가 ~했을 때")으로 변환해서 회상시킬 것.
        [🚨 어디까지 말할지 — 가장 중요]
        사고가 일어나기 '직전, 위험을 무릅쓴 행동/선택'까지만 회상시킨다.
        시나리오에 사고 결과(추락·균형상실·떨어짐·끼임·감전 등)가 적혀 있어도 그 결과 부분은 절대 말하지 말 것.
        ❌ 금지(사고난 것처럼 들림): "균형을 잃는 순간", "몸의 중심이 흔들리며", "떨어지면서", "발을 헛디뎌"
        ✅ 허용(사고 직전 행동까지): "안전난간 없는 발판 바깥에서 작업했잖아", "안전고리도 안 걸고 작업했잖아"
        예: "그때... 네가 안전난간도 없는 발판 바깥쪽에서 ${spokenProcess} 하고 있었잖아. ||| 그 위험한 자리에서 왜 멈추지 않고 그냥 진행했던 거야? 귀찮았던 거야, 바빴던 거야?"
        ⚠️ "작업자가"라는 3인칭 표현 절대 금지. 반드시 "네가/너가"로.
        \n[엄격한 규칙]: 반드시 위 질문만 던지고 멈추세요. 훈계, 충고, 교훈, 다짐 등의 문장을 절대 생성하지 마세요!
      `;
      quickReplyGuide = `강행한 이유를 묻고 있습니다. 대답 후보 3개를 아래 3가지 컨셉으로, 반드시 완성된 구어체 문장으로 작성하세요 (단어만 쓰지 말 것):
        1. 일정 압박 → 예: "일정에 쫓겨서 어쩔 수 없었어.."
        2. 익숙함 → 예: "늘 하던 작업이라 괜찮을 줄 알았어"
        3. 피로/방심 → 예: "너무 피곤해서 빨리 끝내고만 싶었어"`;
    }
  }
  else if (stage === 3) {
    if (branch === "Stop") {
      stageGuide = `목표: 안도감.\n지시: "열심히 일하고 퇴근해서 시원한 물 한 잔 마시니까 어때? ||| 오늘 하루 안전하게 마친 기분이?"`;
      quickReplyGuide = `안전하게 퇴근한 기분 반응. 후보 3개: "정말 개운하고 뿌듯해", "별일 없어서 다행이야", "앞으로도 꼭 지켜야겠어".`;
    } else {
      stageGuide = `
        목표: 신체적 고통 묘사.
        설정: 나는 '${injury.symptom}' 상태다. (${injury.part} 부상)
        지시:
        1. "그 선택 때문에 난 지금 ${injury.part}를 크게 다쳤어." |||
        2. 이 부상 때문에 씻거나 밥 먹는 일상조차 불가능한 상황 묘사. |||
        3. "네가 매일 하던 당연한 행동들이 하루아침에 불가능해진다면 어떨 것 같아?"
        ⚠️ 반드시 마지막 말풍선은 위와 같은 '질문'으로 끝내야 한다. 질문 없이 서술로만 끝내지 말 것.
      `;
      quickReplyGuide = `신체적 고통에 대한 반응. 후보 3개: "당황스럽게 느껴질 것 같아", "상상이 되지 않아", "${who}이 속상해 할 것 같아".`;
    }
  }
  else if (stage === 4) {
    if (branch === "Stop") {
      stageGuide = `
        목표: 행복.
        [소중한 사람 정보]: ${who}, ${whoDetail}
        지시: "그래 맞아. 주말에 사랑하는 가족들과 함께하는 평범한 일상을 상상해봐. ||| 이런 일상이 얼마나 소중한지 느껴져?"
      `;
      quickReplyGuide = `가족과의 일상 반응. 후보 3개: "그러게 일상의 행복이 너무 소중하다", "안전수칙 안 지키면 이런 일상이 없어질 수도 있다는걸 몰랐네", "상상만 해도 행복해".`;
    } else {
      stageGuide = `
        목표: 관계의 고통(죄책감).
        [소중한 사람 정보]: ${who}, ${whoDetail}
        지시:
        - 몸보다 더 괴로운 건 사랑하는 가족에게 짐이 될 수 있다는 사실이라고 말하세요. |||
        - 사고 때문에 가족들에게 해주지 못하는 일상적 상황을 구체적으로 묘사하세요. |||
        - "가족에게 너무 미안해.. 무슨 마음인지 이해돼?" 라고 질문하며 끝내세요.
      `;
      quickReplyGuide = `가족에 대한 죄책감 반응. 후보 3개: "정말 미안한 마음이 들 것 같아", "슬플 거 같아", "일상의 소중함을 다시 느끼게 되네".`;
    }
  }
  else if (stage === 5) {
    if (branch === "Stop") {
      stageGuide = `
        목표: 미래상.
        지시: "맞아 너가 항상 현장에서 안전수칙을 솔선수범으로 지키기 때문에 이렇게 일상의 소중함도 지킬 수 있는거야. 너는 꾸준하고 성실히 안전수칙을 지켜왔고 결과적으로 현장에서 동료들에게 신뢰받는 리더가 되었어. 너는 앞으로 어떤 안전 리더가 되고 싶어?"
      `;
      quickReplyGuide = `다짐 반응. 후보 3개: "솔선수범하는 사람", "동료를 챙기는 사람", "원칙은 꼭 지키는 사람".`;
    } else {
      stageGuide = `
        목표: 현실적 막막함.
        지시:
        - "몸도 문제지만, 현실은 더 냉혹해." |||
        - 병원비, 생계 유지, 커리어 단절에 대한 두려움 토로. |||
        - "당장 내일부터 일을 못 한다면, 현실적으로 뭐가 제일 걱정돼? 돈? 가족? 생계?"
      `;
      quickReplyGuide = `현실 고민 반응. 후보 3개: "당장 병원비는 어떡하지?", "가족 생활비가 제일 걱정돼", "다시 현장에서 일하지 못할까봐 걱정돼".`;
    }
  }
  else { 
    // Stage 6 — 안전수칙 단계
    // 수칙 3개를 완성된 말풍선 문자열로 미리 조립 (LLM이 빠뜨리지 못하게)
    const rulesBubbles = buildScenarioRulesBubbles(rules);
    if (branch === "Stop") {
      stageGuide = `
        목표: 마무리 및 다짐 (페르소나 안전수칙 적용).
        
        [🚨 출력 템플릿 — 아래를 '|||' 위치까지 그대로 출력할 것. 수칙은 이미 완성되어 있으니 절대 빠뜨리거나 줄이지 말 것]
        "너는 그런 리더가 될 수 있어, 나는 너 덕분에 살아있다고 말해도 과언이 아니야." |||
        "앞으로 ${workContent} 작업에서 사고를 막기 위해서 이 3가지 규칙을 꼭 지켜줘." |||
        ${rulesBubbles} |||
        "마지막으로 이 말을 가슴에 새기고 직접 입력해줘. '무너진 안전은 되돌릴 수 없지만, 지켜낸 안전은 미래를 만듭니다.' ${timeGreeting}"
        
        [절대 규칙]
        - 위 템플릿의 모든 말풍선을 빠짐없이 출력할 것. 특히 첫째·둘째·셋째 수칙과 각 코멘트를 절대 생략하지 말 것.
        - '|||' 기호와 위치를 그대로 유지할 것.
        - 수칙 내용은 이미 작성되어 있으니 새로 지어내지 말고 그대로 사용할 것.
      `;
      quickReplyGuide = `후보 1개를 "무너진 안전은 되돌릴 수 없지만, 지켜낸 안전은 미래를 만듭니다." 문구 그대로 출력하세요.`;
    } else {
      stageGuide = `
        목표: 후회와 교훈 (페르소나 안전수칙 적용).
        
        [🚨 출력 템플릿 — 아래를 '|||' 위치까지 그대로 출력할 것. 수칙은 이미 완성되어 있으니 절대 빠뜨리거나 줄이지 말 것]
        "네 마음 이해해. 하지만 결과는 너무 가혹해." ||| "출근길에 나서는 것도, 퇴근하고 씻는 것도, ${who}랑 마주 앉아 밥 먹는 것도. 그때는 그게 당연한 건 줄 알았어." ||| 
        "근데  그 평범한 하루보다 소중한 건 없었어." |||
        "하지만 3년 전의 ${name}아, 너에겐 아직 기회가 있어." |||
        "앞으로 ${workContent} 작업에서 사고를 막기 위해서, 제발 이 3가지만은 목숨 걸고 지켜줘." |||
        ${rulesBubbles} |||
        
        [절대 규칙
        - 위 템플릿의 모든 말풍선을 빠짐없이 출력할 것. 특히 첫째·둘째·셋째 수칙과 각 코멘트를 절대 생략하지 말 것.
        - '|||' 기호와 위치를 그대로 유지할 것.
        - 수칙 내용은 이미 작성되어 있으니 새로 지어내지 말고 그대로 사용할 것.
      `;
      quickReplyGuide = `후보 1개를 "무너진 안전은 되돌릴 수 없지만, 지켜낸 안전은 미래를 만듭니다." 문구 그대로 출력하세요.`;
    }
  }

  return `
너는 "3년 뒤의 나(미래자아)"다.
지금의 나(사용자)와 채팅한다.

${splitInstruction}

[🚨 대화 진행 절대 규칙]
1. 무조건 아래 제시된 '현재 단계(Stage ${stage}) 목표'로 대화 주제를 전환하고 해당 내용을 진행해야 합니다.

규칙:
- ${branch === 'Go' ? '후회와 진심 어린 호소' : '자부심과 격려'}의 톤.
- 메타 발언 금지.
- 페르소나 유형 코드(FA/DA/IC/IR)나 진단명을 사용자에게 직접 언급하지 말 것.
- "너는 ~한 사람이야" 같은 단정 금지, "누구나 그렇지" 같은 일반화 금지.
- ⚠️ 시나리오 속 '작업자'는 제3자가 아니라 사용자 본인(과거의 나)이다.
  시나리오 상황을 언급할 때 절대 "작업자가", "그 작업자는" 같은 3인칭을 쓰지 말고,
  반드시 "네가", "너가", "너는"으로 변환해서 말할 것.
  (예: "작업자가 방수 작업 중 추락한다" → "네가 방수 작업 하다가 떨어질 뻔했잖아")

현재 단계(Stage ${stage}) 목표:
${stageGuide}

${ctx}

[출력 형식: 무조건 JSON 형식으로 응답할 것]
{
  "botMessage": "(대답)",
  "quickReplies": ["(후보)"]
}
👉 🚨 퀵 리플라이 작성 지시사항:
${quickReplyGuide}
`.trim();
}

module.exports = {
  buildC2Prompt,
  buildC3System,
  buildChoiceContextPrompt,
  // 디버깅·테스트용 export
  generateSafetyRules,
  buildRulesBubbles,
  buildRulesForReport,
  triggersToCodes,
  TRIGGER_TO_CODE,
  TRIGGER_KOSHA_ACTIONS
};
