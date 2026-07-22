const express = require("express");
const path = require("path");
const fs = require("fs");
const { OpenAI } = require("openai"); 
const { google } = require("googleapis");

require("dotenv").config();

const { generateOnce, chatOnce, generateScenarioContext, rewriteScenariosByPersona } = require("./llm/generate");
const { generateSafetyRules, buildRulesForReport } = require("./llm/prompts");

const app = express();
const PORT = process.env.PORT || 3001;

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));
app.use("/images", express.static(path.join(__dirname, "data_generated", "extracted_images")));

/** =========================================================
 * 🌟 통계 분석용 엑셀 데이터 분할 함수 (새 사후설문 구조 반영)
 * =========================================================
 * 
 * [컬럼 배치표]
 * 0  : 시간
 * 1  : 참가자ID
 * 2  : 이름
 * 3  : 유형 (1.사전설문 / 2.리포트생성 / 3.사후설문 / 4.Follow-up)
 * 4  : 소속
 * 5  : 시나리오ID
 * 
 * --- 사전설문 & 사후설문 공통 ---
 * 6~9   : 프로필 (직무, 직급, 경력, 중요한사람)
 * 10~12 : 위험지각 R1, R2, R3
 * 13~20 : 사고경험 + 심리 (사전설문만)
 * 
 * --- 사후설문 전용 ---
 * 21~27 : 경험품질 P1_1, P1_2, P1_3, P2_1, P2_2, P2_3, P2_4
 * 28~29 : 사고대응의도 C1, I1
 * 30~32 : 감정강도(7점) D1_fear_a, D1_tension_a, D1_discomfort_a
 * 33~35 : 감정방향(슬라이더) D1_fear_b, D1_tension_b, D1_discomfort_b
 * 36    : 감정잔상(7점) D2
 * 37~42 : 인터뷰 Q1~Q6
 * 43    : 원본 JSON 백업
 */
function makeFlatRow(type, timeStr, name, org, scenarioId, dataPayload, participantId) {
  const row = new Array(51).fill("");
  row[0] = timeStr;
  row[1] = participantId || "";
  row[2] = name;
  row[3] = type;
  row[4] = org;
  row[5] = scenarioId;
  row[48] = typeof dataPayload === "string" ? "" : JSON.stringify(dataPayload);

  if (type === "1.사전설문") {
    const p = dataPayload.profile || {};
    const i = dataPayload.incident || {};
    const ps = dataPayload.psychology || dataPayload.baseline || {};

    row[6] = (p.jobType || []).join(", ");
    row[7] = p.position || "";
    row[8] = p.career || "";
    row[9] = p.importantPerson || "";
    row[10] = p.importantPersonDetail || "";
    row[11] = p.profileCode || "";

    row[12] = ps.attitude?.q13 || "";
    row[13] = ps.attitude?.q14 || "";
    row[14] = ps.attitude?.q15 || "";

    row[15] = i.majorProcess || "";
    row[16] = i.detailProcess || "";
    row[17] = i.processContent || "";
    row[18] = i.riskType || "";
    row[19] = (i.triggers || []).join(", ");
    row[20] = i.scenarioRowId ?? "";
    row[21] = i.sentence || "";
    row[22] = i.consequence || "";
    row[23] = i.feeling || "";

    row[24] = (ps.lowReason || []).join(", ");
    row[25] = ps.extraComment || "";

  } else if (type === "3.사후설문") {
    const d = dataPayload.data || {};

    row[12] = d.R1 ?? "";
    row[13] = d.R2 ?? "";
    row[14] = d.R3 ?? "";

    row[26] = d.P1_1 ?? ""; row[27] = d.P1_2 ?? ""; row[28] = d.P1_3 ?? "";
    row[29] = d.P2_1 ?? ""; row[30] = d.P2_2 ?? ""; row[31] = d.P2_3 ?? ""; row[32] = d.P2_4 ?? "";

    row[33] = d.C1 ?? "";
    row[34] = d.I1 ?? "";

    row[35] = d.D1_fear_a ?? "";
    row[36] = d.D1_tension_a ?? "";
    row[37] = d.D1_discomfort_a ?? "";

    row[38] = d.D1_fear_b ?? "";
    row[39] = d.D1_tension_b ?? "";
    row[40] = d.D1_discomfort_b ?? "";

    row[41] = d.D2 ?? "";

    for (let j = 1; j <= 6; j++) row[41 + j] = d[`interview_${j}`] || "";

    row[49] = dataPayload.commitSelectedRule || "";
    row[50] = dataPayload.commitFinalPhrase || "";

  } else if (type.includes("2.리포트생성")) {
    row[48] = dataPayload.reportText || "";
  }
  return row;
}

const SHEET_HEADERS = [
  "시간", "참가자ID", "이름", "단계", "소속", "시나리오ID",
  "직종", "직급", "경력", "소중한사람", "소중한사람상세", "안전성향코드",
  "R1심각성", "R2가능성", "R3위험성",
  "대공정", "세부공정", "작업내용", "위험유형", "트리거", "시나리오행ID", "선택시나리오", "예상결과", "강행이유",
  "저해요인", "추가코멘트",
  "P1_1", "P1_2", "P1_3", "P2_1", "P2_2", "P2_3", "P2_4",
  "C1효과신뢰", "I1멈춤의향",
  "D1두려움강도", "D1긴장강도", "D1불편강도",
  "D1두려움방향", "D1긴장방향", "D1불편방향",
  "D2잔상",
  "인터뷰1", "인터뷰2", "인터뷰3", "인터뷰4", "인터뷰5", "인터뷰6",
  "원본JSON",
  "선택수칙", "다짐문장"
];

/** =========================================================
 * 🌟 구글 시트 자동 저장 함수
 * ========================================================= */
async function appendToGoogleSheet(values) {
  try {
    if (!process.env.GOOGLE_SERVICE_ACCOUNT_KEY || !process.env.GOOGLE_SHEET_ID) return;
    
    const credentials = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_KEY);
    const auth = new google.auth.GoogleAuth({
      credentials,
      scopes: ["https://www.googleapis.com/auth/spreadsheets"]
    });
    
    const sheets = google.sheets({ version: "v4", auth });

    // 시트가 비었으면 헤더(컬럼명)부터 자동 삽입
    try {
      const check = await sheets.spreadsheets.values.get({
        spreadsheetId: process.env.GOOGLE_SHEET_ID,
        range: "A1:A1"
      });
      const isEmpty = !check.data.values || check.data.values.length === 0;
      if (isEmpty && typeof SHEET_HEADERS !== "undefined") {
        await sheets.spreadsheets.values.append({
          spreadsheetId: process.env.GOOGLE_SHEET_ID,
          range: "A1",
          valueInputOption: "USER_ENTERED",
          requestBody: { values: [SHEET_HEADERS] }
        });
        console.log("✅ 구글 시트 헤더 자동 생성됨");
      }
    } catch (headerErr) {
      console.warn("⚠️ 헤더 확인 실패 (데이터는 계속 저장):", headerErr.message);
    }

    await sheets.spreadsheets.values.append({
      spreadsheetId: process.env.GOOGLE_SHEET_ID,
      range: "A1", 
      valueInputOption: "USER_ENTERED",
      requestBody: { values: [values] }
    });
    console.log("✅ 구글 시트 전송 성공!");
  } catch (error) {
    console.error("❌ 구글 시트 전송 실패:", error.message);
  }
}

/** =========================================================
 * 사고 사례 JSON 데이터 서버 메모리에 미리 로드
 * ========================================================= */
let accidentData = [];
try {
  const dataDir = path.join(__dirname, 'data_generated');
  // 우선순위: final_formatted_cases.json(추려진 대표 사례) → 없으면 cases_*.json(전체)
  const preferredFile = "final_formatted_cases.json";
  let targetFile = null;
  if (fs.existsSync(path.join(dataDir, preferredFile))) {
    targetFile = preferredFile;
  } else {
    const jsonFiles = fs.readdirSync(dataDir).filter(f => f.endsWith('.json') && f.startsWith('cases_'));
    if (jsonFiles.length > 0) targetFile = jsonFiles.sort().reverse()[0];
  }
  if (targetFile) {
    const rawData = fs.readFileSync(path.join(dataDir, targetFile), 'utf-8');
    accidentData = JSON.parse(rawData);
    console.log(`✅ 사고 사례 데이터 로드 완료: ${targetFile} (총 ${accidentData.length}건)`);
  } else {
    console.log("⚠️ data_generated 폴더에 사고 사례 JSON 파일이 없습니다.");
  }
} catch (e) {
  console.log("⚠️ 사고 사례 데이터 로드 실패:", e.message);
}

/**
 * 위험유형 정규화: cases의 "떨어짐 (추락)"과 사용자의 "추락"을 같은 키로 통일
 * 8개 표준키: 추락 / 끼임 / 낙하 / 충돌 / 붕괴 / 감전 / 질식 / 익사
 */
function normalizeRiskType(rt) {
  if (!rt || rt === "undefined") return "기타";
  const s = String(rt);
  if (s.includes("추락") || s.includes("떨어짐")) return "추락";
  if (s.includes("협착") || s.includes("끼임")) return "끼임";
  if (s.includes("낙하") || s.includes("비래") || s.includes("맞음")) return "낙하";
  if (s.includes("충돌") || s.includes("부딪힘")) return "충돌";
  if (s.includes("붕괴") || s.includes("전도") || s.includes("무너짐") || s.includes("넘어짐")) return "붕괴";
  if (s.includes("감전") || s.includes("화재")) return "감전";
  if (s.includes("질식")) return "질식";
  if (s.includes("익사") || s.includes("빠짐")) return "익사";
  return "기타";
}

/**
 * 사용자가 선택한 시나리오의 위험유형과 같은 종류의 실제 사례(KOSHA)를 매칭
 * @returns 매칭된 실제 사례 1건 (없으면 null)
 */
function matchRealCase(userRiskType) {
  if (!accidentData || accidentData.length === 0) return null;
  const targetKey = normalizeRiskType(userRiskType);
  // 같은 위험유형 사례들 필터
  const matched = accidentData.filter(c => normalizeRiskType(c.riskType) === targetKey);
  if (matched.length > 0) {
    return matched[Math.floor(Math.random() * matched.length)];
  }
  // 매칭 실패 시 (질식·익사 등 사례 없는 경우) → 전체에서 랜덤 폴백
  return accidentData[Math.floor(Math.random() * accidentData.length)];
}

/** =========================================================
 * 🆕 시나리오 풀 데이터 서버 메모리에 미리 로드 (Phase 2)
 * ========================================================= */
let SCENARIO_POOL = {};
try {
  const scenarioPath = path.join(__dirname, "reference_data", "scenarios.json");
  SCENARIO_POOL = JSON.parse(fs.readFileSync(scenarioPath, "utf8"));
  const total = Object.values(SCENARIO_POOL).reduce(
    (sum, details) => sum + Object.values(details).reduce((s, arr) => s + arr.length, 0),
    0
  );
  console.log(`✅ 시나리오 풀 로드 완료: ${total}개`);
} catch (e) {
  console.warn("⚠️ scenarios.json 로드 실패:", e.message);
  console.warn("   먼저 scripts/scenario_to_json.py를 실행해주세요.");
}

function safeFilename(s = "") {
  return String(s).trim().replace(/[\\\/:\*\?"<>|]/g, "_").replace(/\s+/g, "_").slice(0, 40);
}

function stamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function makeScenarioId(riskType, triggers) {
  const riskMap = { "추락": "A", "협착·끼임": "B", "낙하·비래": "C", "충돌·접촉": "D", "감전·화재": "E", "붕괴·전도": "F" };
  const triggerMap = {
    "급박한 일정/압박": "T1", "반복·익숙함(늘 하던 일)": "T2", "PPE 불편/귀찮음": "T3", "소통 부재/신호 혼선": "T4",
    "정리정돈 미흡/통로 장애": "T5", "시야 제한/사각지대": "T6", "야간·피로·집중저하": "T7", "장비 혼재/동선 겹침": "T8"
  };
  const r = riskMap[riskType] ?? "X";
  const t = (triggers || []).map((x) => triggerMap[x] || "T?").sort();
  return `${r}-${t.join("")}`; 
}

function ensureDir(p) { fs.mkdirSync(p, { recursive: true }); }
function writeJson(dir, filename, obj) {
  ensureDir(dir);
  fs.writeFileSync(path.join(dir, filename), JSON.stringify(obj, null, 2), "utf-8");
}

/** =========================================================
 * 라우트 및 API 설정
 * ========================================================= */

app.get("/", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.get("/next", (req, res) => res.sendFile(path.join(__dirname, "public", "next.html")));
app.get("/choice", (req, res) => res.sendFile(path.join(__dirname, "public", "choice.html")));
app.get("/c1", (req, res) => res.sendFile(path.join(__dirname, "public", "c1.html")));
app.get("/c2", (req, res) => res.sendFile(path.join(__dirname, "public", "c2.html")));
app.get("/c3", (req, res) => res.sendFile(path.join(__dirname, "public", "c3.html")));

app.get("/followup", (req, res) => res.sendFile(path.join(__dirname, "public", "followup.html")));

/** =========================================================
 * 🆕 시나리오 API: 대공정·세부공정에 맞는 시나리오 3개 반환 (Phase 2)
 * 호출: GET /api/scenarios?major=마감공사&detail=도장%20작업
 * ========================================================= */
app.get("/api/scenarios", async (req, res) => {
  const { major, detail, profileCode } = req.query;

  if (!major || !detail) {
    return res.status(400).json({ 
      ok: false, 
      error: "major와 detail 파라미터가 필요합니다." 
    });
  }

  const candidates = SCENARIO_POOL[major]?.[detail] || [];

  if (candidates.length === 0) {
    return res.json({ 
      ok: false, 
      error: `해당 공정의 시나리오를 찾을 수 없습니다: ${major} > ${detail}`,
      scenarios: []
    });
  }

  // 사고분류 다양화: 서로 다른 primaryAccident 가진 3개 선별
  const selected = [];
  const seenAccidents = new Set();

  // 1차: 서로 다른 사고분류로 채우기
  for (const item of candidates) {
    if (selected.length >= 3) break;
    const acc = item.primaryAccident || "기타";
    if (!seenAccidents.has(acc)) {
      selected.push(item);
      seenAccidents.add(acc);
    }
  }

  // 2차: 3개 못 채웠으면 (사고분류 종류 부족) 남은 것 중에서 채우기
  if (selected.length < 3) {
    for (const item of candidates) {
      if (selected.length >= 3) break;
      if (!selected.find(s => s.id === item.id)) {
        selected.push(item);
      }
    }
  }

  let scenarios = selected.map(item => ({
    id: item.id,
    scenario: item.scenario,
    primaryAccident: item.primaryAccident,
    accidents: item.accidents,
    riskLevel: item.riskLevel,
    processContent: item.processContent
  }));

  if (profileCode) {
    try {
      scenarios = await rewriteScenariosByPersona({ scenarios, profileCode });
      console.log(`✅ 시나리오 ${scenarios.length}개를 ${profileCode} 성향으로 재작성`);
    } catch (e) {
      console.error("⚠️ 시나리오 재작성 실패, 원본 사용:", e.message);
    }
  }

  res.json({ ok: true, scenarios });
});

/** 1) 사전 설문 제출 저장 */
app.post("/api/submit", (req, res) => {
  const payload = req.body;
  const riskType = Array.isArray(payload?.incident?.riskType) ? payload.incident.riskType[0] : payload?.incident?.riskType;
  const triggers = payload?.incident?.triggers;
  const scenarioId = makeScenarioId(riskType, triggers);
  const dataDir = path.join(__dirname, "data");
  ensureDir(dataDir);
  const name = safeFilename(payload?.profile?.name || "noname");
  const org = safeFilename(payload?.profile?.org || "noorg");
  const participantId = payload?.participantId || "";
  const filename = `${name}_${org}_${stamp()}.json`;

  const record = { ok: true, scenarioId, participantId, condition: null, receivedAt: new Date().toISOString(), data: payload };
  writeJson(dataDir, filename, record);
  console.log("saved:", filename);

  const timeStr = new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });
  const displayName = name;
  const flatRow = makeFlatRow("1.사전설문", timeStr, displayName, org, scenarioId, payload, participantId);
  appendToGoogleSheet(flatRow);

  return res.json({ ...record, savedAs: filename });
});

/** 1-2) 사후 설문 제출 저장 */
app.post("/api/submit-post-survey", (req, res) => {
  try {
    const payload = req.body;
    const name = safeFilename(payload.name || "미확인");
    const org = safeFilename(payload.org || "소속불명");
    const surveyDir = path.join(__dirname, "survey");
    ensureDir(surveyDir);
    const filename = `${name}_${org}_${stamp()}.json`;
    fs.writeFileSync(path.join(surveyDir, filename), JSON.stringify(payload, null, 2), "utf-8");
    console.log(`✅ [사후설문] 저장 완료: ${filename}`);

    const timeStr = new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });
    const flatRow = makeFlatRow("3.사후설문", timeStr, name, org, "", payload, payload.participantId || "");
    appendToGoogleSheet(flatRow);

    return res.json({ ok: true, filename: filename, message: "사후 설문 데이터가 정상적으로 저장되었습니다." });
  } catch (e) {
    console.error("❌ 사후 설문 저장 실패:", e);
    return res.status(500).json({ ok: false, error: e.message || "서버 저장 중 오류 발생" });
  }
});

/** 1-3) Follow-up 설문 저장 */
app.post("/api/submit-followup", (req, res) => {
  try {
    const payload = req.body;
    const participantId = payload.participantId || "미확인";
    const followupDir = path.join(__dirname, "followup");
    ensureDir(followupDir);
    const filename = `followup_${safeFilename(participantId)}_${stamp()}.json`;
    fs.writeFileSync(path.join(followupDir, filename), JSON.stringify(payload, null, 2), "utf-8");
    console.log(`✅ [Follow-up] 저장 완료: ${filename}`);

    // 구글 시트 전송
    const timeStr = new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });
    const d = payload.data || {};
    const row = new Array(44).fill("");
    row[0] = timeStr;
    row[1] = participantId;
    row[2] = "";
    row[3] = "4.Follow-up";
    row[4] = "";
    row[5] = "";
    row[10] = d.R1 ?? "";
    row[11] = d.R2 ?? "";
    row[12] = d.R3 ?? "";
    row[37] = d.fq_1 || "";
    row[38] = d.fq_2 || "";
    row[39] = d.fq_3 || "";
    row[40] = d.fq_4 || "";
    row[43] = JSON.stringify(payload);
    appendToGoogleSheet(row);

    return res.json({ ok: true, filename });
  } catch (e) {
    console.error("❌ Follow-up 저장 실패:", e);
    return res.status(500).json({ ok: false, error: e.message });
  }
});

/** 1-4) C3 대화 로그 저장 */
app.post("/api/save-chat", (req, res) => {
  try {
    const { name: rawName, org: rawOrg, scenarioId, branch, messages } = req.body;
    const name = safeFilename(rawName || "미확인");
    const org = safeFilename(rawOrg || "소속불명");
    const chatDir = path.join(__dirname, "chat_logs");
    ensureDir(chatDir);
    const filename = `chat_${name}_${org}_${stamp()}.json`;
    
    const record = {
      name, org, scenarioId, branch,
      messageCount: (messages || []).length,
      messages: messages || [],
      savedAt: new Date().toISOString()
    };
    fs.writeFileSync(path.join(chatDir, filename), JSON.stringify(record, null, 2), "utf-8");
    console.log(`✅ [C3 대화로그] 저장 완료: ${filename}`);

    // 구글 시트 전송: 대화 내용을 한 셀에 줄바꿈으로 합쳐서 저장
    const timeStr = new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });
    const chatLog = (messages || []).map(m => `[${m.role}] ${m.text || m.content || ""}`).join("\n");
    const row = new Array(44).fill("");
    row[0] = timeStr;
    row[1] = "";
    row[2] = name;
    row[3] = "2.C3대화로그";
    row[4] = org;
    row[5] = scenarioId || "";
    row[43] = chatLog;
    appendToGoogleSheet(row);

    return res.json({ ok: true, filename });
  } catch (e) {
    console.error("❌ C3 대화 로그 저장 실패:", e);
    return res.status(500).json({ ok: false, error: e.message });
  }
});

/** 3) C1/C2 생성(단발) */
app.post("/api/generate", async (req, res) => {
  try {
    const { condition, payload, scenarioId, savedAs } = req.body;
    // c2.html은 branchChoice로, 다른 곳은 branch로 보냄 → 둘 다 지원
    const branch = req.body.branch || req.body.branchChoice || null;
    if (!condition) return res.status(400).json({ ok: false, error: "condition required" });
    if (!payload) return res.status(400).json({ ok: false, error: "payload required" });
    if (!scenarioId) return res.status(400).json({ ok: false, error: "scenarioId required" });

    let text = "";
    let imagePath = null;

    if (condition === "C1") {
      // 사용자가 선택한 시나리오의 위험유형으로 같은 종류의 실제 사례(KOSHA) 매칭
      const userRiskType = Array.isArray(payload.incident?.riskType)
        ? payload.incident.riskType[0]
        : payload.incident?.riskType;
      const selectedCase = matchRealCase(userRiskType);

      if (!selectedCase) {
        text = "사고 사례 데이터를 불러올 수 없습니다.";
      } else {
        // 안전수칙은 C2·C3와 동일하게 안전성향(페르소나) 기반으로 생성
        const profileCode = payload.profile?.profileCode || "";
        const triggers = payload.incident?.triggers || [];
        const rules = generateSafetyRules(triggers, profileCode, selectedCase.riskType);
        const rulesText = buildRulesForReport(rules);

        const prompt = `
다음은 실제 건설현장 사고 사례 원본 데이터야:
[원본 내용]
${selectedCase.textContent}

이 내용을 바탕으로 아래 [작성 템플릿]에 맞춰 건조한 3인칭 보고서 형식으로 작성해줘.
제시된 양식과 제목은 텍스트 그대로 유지하고, 마지막에는 반드시 "===안전수칙===" 이라는 구분선을 넣은 뒤,
아래 [제공된 안전수칙]을 한 글자도 바꾸지 말고 그대로 출력해.
(안전수칙의 번호, 행동 문장, 그리고 '→'로 시작하는 설명 문장까지 모두 그대로 유지할 것. 새로 지어내거나 줄이지 말 것)

[작성 템플릿]
사고 개요 : (원본 내용을 바탕으로 사고의 핵심을 1~2줄로 요약)
작업 종류 : ${selectedCase.process}
위험 유형 : ${selectedCase.riskType}
주요 원인 : ${selectedCase.trigger}
사고 경위 : (사고가 발생하게 된 구체적인 과정을 3인칭 관찰자 시점의 문장으로 상세하고 명확하게 작성)
===안전수칙===
[제공된 안전수칙]
${rulesText}
        `;

        const completion = await openai.chat.completions.create({
          model: process.env.OPENAI_MODEL || "gpt-4o-mini",
          messages: [{ role: "user", content: prompt }],
          temperature: 0.3
        });

        text = completion.choices[0].message.content;
        if (selectedCase.pairFileName) {
          const imageName = selectedCase.pairFileName.replace('.pdf', '.jpg').replace('.hwp', '.jpg');
          imagePath = `/images/${imageName}`;
        }
      }
    } else {
      text = await generateOnce({ condition, branch, payload, scenarioId });
    }

    const genDir = path.join(__dirname, "data_generated");
    const base = safeFilename(String(savedAs || "nosurvey").replace(/\.json$/i, ""));
    const outName = `${base}_${condition}${branch ? "_" + safeFilename(branch) : ""}_${stamp()}.json`;
    const record = { ok: true, condition, branch: branch || null, scenarioId, createdAt: new Date().toISOString(), surveyFile: savedAs || null, output: { text }, imagePath };
    
    writeJson(genDir, outName, record);
    console.log("generated:", outName);

    const timeStr = new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });
    const pname = payload?.profile?.name || "미상";
    const porg = payload?.profile?.org || "미상";
    const flatRow = makeFlatRow(`2.리포트생성(${condition})`, timeStr, pname, porg, scenarioId, { reportText: text }, payload?.participantId || "");
    appendToGoogleSheet(flatRow);

    return res.json({ ok: true, text, savedAs: outName, imagePath });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false, error: String(e.message || e) });
  }
});

/** 4) C3 채팅(멀티턴) */
app.post("/api/chat", async (req, res) => {
  try {
    const { payload, scenarioId, branch, messages } = req.body;
    if (!payload || !scenarioId || !branch || !Array.isArray(messages)) return res.status(400).json({ ok: false, error: "invalid request" });

    const formattedMessages = messages.map(m => ({ role: m.role, content: m.text || m.content || "" }));
    const result = await chatOnce({ payload, scenarioId, branch, messages: formattedMessages });
    // chatOnce는 { text, stage } 객체 반환 — 프론트가 stage 기반으로 입력 모드 결정
    return res.json({ ok: true, assistant: result.text, stage: result.stage });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false, error: String(e.message || e) });
  }
});

/** 5) Choice 페이지 상황 묘사 생성 API */
app.post("/api/context", async (req, res) => {
  try {
    const { payload } = req.body;
    if (!payload) return res.status(400).json({ ok: false, error: "No payload provided" });
    const contextText = await generateScenarioContext(payload);
    return res.json({ ok: true, text: contextText });
  } catch (e) {
    console.error("Context API Error:", e);
    return res.status(500).json({ ok: false, error: String(e.message || e) });
  }
});

/** 가장 최근 사전 설문(JSON) 가져오기 */
app.get("/api/last-survey", (req, res) => {
  try {
    const dir = path.join(__dirname, "data");
    if (!fs.existsSync(dir)) return res.status(404).json({ ok: false, error: "data folder not found" });
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json"));
    if (!files.length) return res.status(404).json({ ok: false, error: "no survey files" });
    
    let latestFile = files[0];
    let latestTime = fs.statSync(path.join(dir, latestFile)).mtimeMs;
    for (const f of files.slice(1)) {
      const t = fs.statSync(path.join(dir, f)).mtimeMs;
      if (t > latestTime) { latestTime = t; latestFile = f; }
    }
    const fullPath = path.join(dir, latestFile);
    const raw = fs.readFileSync(fullPath, "utf-8");
    const record = JSON.parse(raw);
    return res.json({ ok: true, savedAs: latestFile, mtimeMs: latestTime, record });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false, error: "failed to load last survey" });
  }
});

app.listen(PORT, () => {
  console.log(`Server running: http://localhost:${PORT}`);
});