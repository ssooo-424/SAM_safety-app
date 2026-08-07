// llm/safetyRulesEngine.js
// C1/C2/C3 공통 안전수칙 생성 엔진
// - reference_data/measure_library.json 우선 사용
// - category는 JSON 값을 믿지 않고 최종 action 문장 기준으로 재분류
// - 매칭 실패 또는 수칙 부족 시 fallback 수칙으로 보완
// - 최종 출력은 항상 3개 수칙

const path = require("path");
const fs = require("fs");

let MEASURE_LIBRARY = [];

function normalizeRiskType(rt) {
  if (!rt || rt === "undefined") return "기타";

  const s = String(rt);

  if (s.includes("추락") || s.includes("떨어짐")) return "추락";
  if (s.includes("협착") || s.includes("끼임")) return "끼임";
  if (s.includes("낙하") || s.includes("비래") || s.includes("맞음")) return "낙하";
  if (s.includes("충돌") || s.includes("부딪힘")) return "충돌";
  if (s.includes("붕괴") || s.includes("전도") || s.includes("무너짐") || s.includes("넘어짐") || s.includes("깔림")) return "붕괴";
  if (s.includes("감전") || s.includes("화재") || s.includes("화상")) return "감전";
  if (s.includes("질식")) return "질식";
  if (s.includes("익사") || s.includes("빠짐")) return "익사";
  if (s.includes("절상") || s.includes("절단") || s.includes("베임") || s.includes("찔림")) return "절상";
  if (s.includes("넘어짐") || s.includes("미끄러짐")) return "넘어짐";

  return "기타";
}

function normalizeText(s = "") {
  return String(s)
    .replace(/\s+/g, "")
    .replace(/[“”"']/g, "")
    .trim();
}

function cleanRuleAction(s = "") {
  return String(s)
    .replace(/^\s*\d+\.\s*/, "")
    .replace(/\s+/g, " ")
    .replace(/\s*\.\s*$/, "")
    .trim();
}

function collectMeasureEntries(node, out = []) {
  if (!node) return out;

  if (Array.isArray(node)) {
    node.forEach(item => collectMeasureEntries(item, out));
    return out;
  }

  if (typeof node === "object") {
    const looksLikeEntry =
      node.measures ||
      node.actions ||
      node.rules ||
      node.scenarioLinkedAction ||
      node.scenario_linked_action ||
      node["AI 정제 대책 1"] ||
      node["AI 문장 대책 1"] ||
      node["원본행번호"] ||
      node.scenario ||
      node.sentence ||
      node["유해위험요인"];

    if (looksLikeEntry) {
      out.push(node);
      return out;
    }

    Object.values(node).forEach(value => collectMeasureEntries(value, out));
  }

  return out;
}

function loadMeasureLibrary() {
  const refDir = path.join(__dirname, "..", "reference_data");

  const candidates = [
    "measure_library.json",
    "scenario_measure_library.json",
    "safety_measure_library.json",
    "감소대책_시나리오연결_전체.json",
    "감소대책_시나리오연결_파일럿_30건.json"
  ];

  for (const filename of candidates) {
    const fullPath = path.join(refDir, filename);

    if (!fs.existsSync(fullPath)) continue;

    try {
      const raw = fs.readFileSync(fullPath, "utf8");
      const parsed = JSON.parse(raw);
      const entries = collectMeasureEntries(parsed, []);

      console.log(`✅ 감소대책 라이브러리 로드 완료: ${filename} (${entries.length}개 entry)`);
      return entries;
    } catch (e) {
      console.warn(`⚠️ 감소대책 라이브러리 로드 실패: ${filename}`, e.message);
    }
  }

  console.warn("⚠️ 감소대책 라이브러리 JSON을 찾지 못했습니다. C1/C2/C3 안전수칙은 fallback으로 생성됩니다.");
  return [];
}

MEASURE_LIBRARY = loadMeasureLibrary();

function getEntryRowId(entry = {}) {
  return (
    entry.scenarioRowId ??
    entry.rowId ??
    entry.rowID ??
    entry.originalRowNo ??
    entry.originalRowNumber ??
    entry.originalIndex ??
    entry["원본행번호"] ??
    entry["시나리오행ID"] ??
    entry.id ??
    entry.scenarioId ??
    ""
  );
}

function getEntryScenarioText(entry = {}) {
  return (
    entry.scenario ??
    entry.sentence ??
    entry.scenarioText ??
    entry.riskScenario ??
    entry["위험시나리오"] ??
    entry["유해위험요인"] ??
    ""
  );
}

function getEntryMajor(entry = {}) {
  return entry.majorProcess ?? entry["대공정"] ?? "";
}

function getEntryDetail(entry = {}) {
  return entry.detailProcess ?? entry["세부공정"] ?? "";
}

function getEntryRiskType(entry = {}) {
  return entry.riskType ?? entry.primaryAccident ?? entry["사고분류"] ?? "";
}

function extractMeasuresFromEntry(entry = {}) {
  const out = [];

  if (Array.isArray(entry.measures)) {
    entry.measures.forEach((m, idx) => {
      if (!m) return;

      if (typeof m === "string") {
        out.push({
          raw: m,
          action: m,
          order: idx + 1
        });
      } else {
        const action =
          m.displayAction ||
          m.workerAction ||
          m.scenarioLinkedAction ||
          m.scenario_linked_action ||
          m.action ||
          m.sentence ||
          m.text ||
          "";

        if (action) {
          out.push({
            raw: m.raw || m.source || "",
            action,
            order: idx + 1,
            actionTags: m.actionTags || []
          });
        }
      }
    });
  }

  if (Array.isArray(entry.actions)) {
    entry.actions.forEach((a, idx) => {
      if (typeof a === "string") {
        out.push({ raw: a, action: a, order: idx + 1 });
      } else if (a?.action || a?.text) {
        out.push({ raw: a.raw || "", action: a.action || a.text, order: idx + 1 });
      }
    });
  }

  if (Array.isArray(entry.rules)) {
    entry.rules.forEach((r, idx) => {
      if (typeof r === "string") {
        out.push({ raw: r, action: r, order: idx + 1 });
      } else if (r?.action || r?.text) {
        out.push({ raw: r.raw || "", action: r.action || r.text, order: idx + 1 });
      }
    });
  }

  for (let i = 1; i <= 8; i++) {
    const action =
      entry[`AI 정제 대책 ${i}`] ||
      entry[`AI 문장 대책 ${i}`] ||
      entry[`정제 대책 ${i}`] ||
      entry[`안전대책 ${i}`];

    const raw =
      entry[`AI 원문구간 ${i}`] ||
      entry[`원문구간 ${i}`] ||
      "";

    if (action) {
      out.push({
        raw,
        action,
        order: i
      });
    }
  }

  const singleAction =
    entry.scenarioLinkedAction ||
    entry.scenario_linked_action ||
    entry.workerAction ||
    entry.displayAction ||
    entry.action;

  if (singleAction) {
    out.push({
      raw: entry.raw || "",
      action: singleAction,
      order: 1
    });
  }

  const seen = new Set();

  return out
    .map(m => ({
      ...m,
      action: cleanRuleAction(m.action)
    }))
    .filter(m => {
      if (!m.action) return false;

      const key = normalizeText(m.action);
      if (seen.has(key)) return false;

      seen.add(key);
      return true;
    });
}

function getScenarioMeasures(incident = {}) {
  if (!MEASURE_LIBRARY || MEASURE_LIBRARY.length === 0) return [];

  const rowId = String(incident.scenarioRowId ?? "").trim();
  const sentence = String(incident.sentence || "").trim();
  const major = String(incident.majorProcess || "").trim();
  const detail = String(incident.detailProcess || "").trim();
  const riskType = String(incident.riskType || "").trim();

  let matched = [];

  if (rowId) {
    matched = MEASURE_LIBRARY.filter(entry => String(getEntryRowId(entry)).trim() === rowId);
  }

  if (matched.length === 0 && sentence) {
    const target = normalizeText(sentence);

    matched = MEASURE_LIBRARY.filter(entry => {
      const src = normalizeText(getEntryScenarioText(entry));
      return src && (src === target || src.includes(target) || target.includes(src));
    });
  }

  if (matched.length === 0 && (major || detail)) {
    matched = MEASURE_LIBRARY.filter(entry => {
      const sameMajor = !major || getEntryMajor(entry) === major;
      const sameDetail = !detail || getEntryDetail(entry) === detail;
      const sameRisk = !riskType || normalizeRiskType(getEntryRiskType(entry)) === normalizeRiskType(riskType);

      return sameMajor && sameDetail && sameRisk;
    });
  }

  if (matched.length === 0) return [];

  for (const entry of matched) {
    const measures = extractMeasuresFromEntry(entry);
    if (measures.length > 0) return measures;
  }

  return [];
}

function getTriggerCode(triggers = []) {
  const map = {
    "일정/생산 압박 (빨리빨리)": "T1",
    "반복 작업이라 익숙해서": "T2",
    "안전보호구/절차가 불편해서": "T3",
    "주변 동료들과의 의사소통 미흡": "T4",
    "작업 공간 협소/자재 정리 안됨": "T5",
    "위험이 눈에 잘 안 보여서": "T6",
    "피로/집중력 저하": "T7",

    "급박한 일정/압박": "T1",
    "반복·익숙함(늘 하던 일)": "T2",
    "안전보호구(PPE) 불편/귀찮음": "T3",
    "PPE 불편/귀찮음": "T3",
    "소통 부재/신호 혼선": "T4",
    "정리정돈 미흡/통로 장애": "T5",
    "시야 제한/사각지대": "T6",
    "야간·피로·집중저하": "T7"
  };

  for (const t of triggers || []) {
    if (map[t]) return map[t];
  }

  return "";
}

function classifyRuleCategory(text = "") {
  const s = String(text);

  // 보호구
  if (
    /보안경|보안면|안전모|안전화|안전대|안전벨트|안전고리|생명줄|구명조끼|보호구|개인보호구|절연장갑|절연화|방열복|방진마스크|방독마스크|호흡용 보호구|송기마스크|장갑|토시|긴 옷|보호복|장화/.test(s)
  ) {
    return "PPE";
  }

  // 추락 방호
  if (
    /안전난간|안전난간대|개구부|덮개|작업발판|비계|말비계|물비계|고소작업대|추락방호망|추락 방호망|안전블럭|단부|추락방지|추락 방지|부착설비/.test(s)
  ) {
    return "FALL_PROTECTION";
  }

  // 낙하·전도·인양물
  if (
    /낙하물방지망|방호선반|낙하|인양|양중|줄걸이|슬링|와이어로프|섬유로프|결속|자재.*전도|중량물|전용 적재대|적재|받침목|전도방지|전도 방지/.test(s)
  ) {
    return "FALLING_OBJECT";
  }

  // 출입통제
  if (
    /출입금지|출입 금지|출입통제|출입 통제|접근금지|접근 금지|접근방지|위험구역|작업반경|회전반경|통제|펜스|방책|구획/.test(s)
  ) {
    return "ACCESS_CONTROL";
  }

  // 신호·소통
  if (
    /신호수|신호|유도자|유도 신호|복명복창|의사소통|연락 체계|무전|공유|협의|작업 지시/.test(s)
  ) {
    return "SIGNAL_COMMUNICATION";
  }

  // 정리정돈
  if (
    /정리정돈|정리|정돈|통로|장애물|적치|가연성 물질.*제거|인화성 물질.*제거|주변.*제거|작업장 주변/.test(s)
  ) {
    return "HOUSEKEEPING";
  }

  // 전기
  if (
    /감전|전선|가설 전선|가공 배선|전동공구|누전|충전부|전원|차단|검전|절연|접근한계거리|활선|전기|피복|무전압|누전차단기/.test(s)
  ) {
    return "ELECTRICAL";
  }

  // 질식·환기·가스
  if (
    /질식|산소|가스|유해가스|인화성가스|황화수소|농도|환기|통풍|급기|배기|배출구|밀폐공간|감시인|환기시설|국소배기|방독|송기/.test(s)
  ) {
    return "VENTILATION_GAS";
  }

  // 화재·화상
  if (
    /화재|화상|불티|용접|절단|산소절단|소화기|소화설비|방화포|불티방지|비산방지|점화원|인화물질|가연물|위험물|연료|난로|방화모래|잔여 불씨|폭발/.test(s)
  ) {
    return "FIRE_EXPLOSION";
  }

  // 끼임·회전부·방호장치
  if (
    /끼임|회전부|톱날|둥근톱|방호덮개|안전 덮개|덮개|커버|방호장치|방호 조치|원동기|회전축|벨트|드럼|잠금|LOTO|운전 정지|정비|검사/.test(s)
  ) {
    return "MACHINE_GUARDING";
  }

  // 작업계획
  if (
    /작업계획서|작업계획|작업 계획|작업순서|작업 절차|작업절차|표준 작업|절차|설치순서|구조검토서|도면|작업 준비/.test(s)
  ) {
    return "WORK_PLAN";
  }

  // 교육·관리감독
  if (
    /교육|관리감독|관리 감독|TBM|점검회의|MSDS|물질자료|안전인증|허가서|PTW|작업 허가/.test(s)
  ) {
    return "EDUCATION_MANAGEMENT";
  }

  // 장비
  if (
    /장비|차량|지게차|굴삭기|굴착기|크레인|타워크레인|이동식 크레인|고소작업대|테이블 리프트|리프트|기중기|건설기계|기계적 상태|감속기/.test(s)
  ) {
    return "EQUIPMENT";
  }

  return "GENERAL";
}

function accidentPriority(text = "", riskType = "") {
  const s = String(text);
  const risk = normalizeRiskType(riskType);

  const directMap = {
    추락: /안전난간|안전대|안전벨트|안전고리|생명줄|작업발판|개구부|덮개|추락방호망|비계|고소작업대|단부/,
    낙하: /낙하물방지망|방호선반|공구|자재|결속|출입금지|출입 통제|낙하 위험|인양|양중|슬링|로프/,
    끼임: /전원|차단|잠금|LOTO|방호장치|방호덮개|커버|회전부|벨트|드럼|협착|끼임|접근 금지|운전 정지/,
    충돌: /신호수|신호|유도자|작업반경|동선|분리|접근|장비|충돌|접촉/,
    붕괴: /지보공|거푸집|흙막이|버팀대|고정|지지|전도|붕괴|구조|깔림|받침목/,
    감전: /전원|차단|검전|절연|접근한계거리|활선|충전부|전선|전동공구|피복|누전|감전/,
    질식: /산소|가스|농도|환기|감시인|호흡용|밀폐|질식|황화수소|유해가스/,
    익사: /구명조끼|안전난간|빠짐|수상|물가/,
    절상: /보안경|보안면|톱날|둥근톱|회전부|절단|절상|베임|찔림|방호덮개|안전 덮개/,
    넘어짐: /미끄럼|미끄러운|정리|정돈|통로|작업발판|도막제|시트/
  };

  const secondaryMap = {
    추락: /출입금지|작업계획|작업순서|점검|교육|관리감독/,
    낙하: /정리|정돈|작업계획|점검|교육|관리감독/,
    끼임: /신호|작업계획|점검|교육|관리감독/,
    충돌: /작업계획|점검|교육|관리감독|정리|통로/,
    붕괴: /작업계획|점검|교육|관리감독|출입금지/,
    감전: /작업계획|점검|교육|관리감독|보호구/,
    질식: /작업계획|점검|교육|관리감독|보호구/,
    익사: /작업계획|점검|교육|관리감독/,
    절상: /작업계획|점검|교육|관리감독|보호구/,
    넘어짐: /작업계획|점검|교육|관리감독/
  };

  if (directMap[risk]?.test(s)) return 1;
  if (secondaryMap[risk]?.test(s)) return 2;

  return 3;
}

function triggerPriority(text = "", triggerCode = "") {
  const s = String(text);

  const map = {
    T1: /작업 전|확인|점검|절차|작업계획|작업순서|준수|중지|생략/,
    T2: /다시 확인|재확인|체결|잠금|점검|체크|오늘|매번/,
    T3: /보호구|안전대|안전고리|안전모|보안경|착용|체결|절차/,
    T4: /신호|신호수|유도자|복명복창|공유|의사소통|보고|통제|협의/,
    T5: /정리|정돈|통로|자재|장애물|출입금지|위험구역|적치|구획/,
    T6: /사각지대|시야|조명|유도자|작업반경|접근|장비|확인/,
    T7: /피로|휴식|2인|집중|다시 확인|점검|컨디션/
  };

  if (map[triggerCode]?.test(s)) return 1;

  return 2;
}

function toWorkerAction(action = "") {
  let s = cleanRuleAction(action);

  const replacements = [
    {
      pattern: /방호선반을 설치한다/g,
      replace: "방호선반 설치 상태를 확인하고, 설치되어 있지 않으면 작업을 시작하지 않는다"
    },
    {
      pattern: /낙하물방지망을 설치한다/g,
      replace: "낙하물방지망 설치 상태를 확인하고, 설치되어 있지 않으면 작업을 시작하지 않는다"
    },
    {
      pattern: /안전난간을 설치한다/g,
      replace: "안전난간 설치 상태를 확인하고, 설치되어 있지 않으면 작업을 시작하지 않는다"
    },
    {
      pattern: /안전난간대를 설치한다/g,
      replace: "안전난간대 설치 상태를 확인하고, 설치되어 있지 않으면 작업을 시작하지 않는다"
    },
    {
      pattern: /추락방호망을 설치한다/g,
      replace: "추락방호망 설치 상태를 확인하고, 설치되어 있지 않으면 작업을 시작하지 않는다"
    },
    {
      pattern: /개구부 덮개를 설치한다/g,
      replace: "개구부 덮개 설치 상태를 확인하고, 덮개가 없거나 고정되지 않았으면 작업을 시작하지 않는다"
    },
    {
      pattern: /출입금지구역을 설정한다/g,
      replace: "출입금지구역이 설정되어 있는지 확인하고, 해당 구역에 들어가지 않는다"
    },
    {
      pattern: /근로자의 출입을 통제한다/g,
      replace: "출입 통제 구역을 확인하고, 낙하·충돌 위험 구역에 들어가지 않는다"
    },
    {
      pattern: /신호수를 배치한다/g,
      replace: "신호수의 유도 신호를 확인한 뒤 이동한다"
    },
    {
      pattern: /유도자를 배치한다/g,
      replace: "유도자의 유도 신호를 확인한 뒤 이동한다"
    },
    {
      pattern: /작업계획서를 작성한다/g,
      replace: "작업 전 작업계획서와 작업순서를 확인한다"
    },
    {
      pattern: /교육을 실시한다/g,
      replace: "교육받은 핵심 안전절차를 작업 전에 다시 확인한다"
    },
    {
      pattern: /관리감독을 수행한다/g,
      replace: "위험 상태를 발견하면 즉시 작업을 멈추고 관리자에게 알린다"
    },
    {
      pattern: /관리감독.*철저히.*수행한다/g,
      replace: "위험 상태를 발견하면 즉시 작업을 멈추고 관리자에게 알린다"
    },
    {
      pattern: /소화기를 비치한다/g,
      replace: "소화기 비치 상태와 사용 가능 여부를 확인한다"
    },
    {
      pattern: /소화설비를 설치한다/g,
      replace: "소화설비의 설치 상태와 사용 가능 여부를 확인한다"
    },
    {
      pattern: /방호조치를 취하고 소화기구를 비치한다/g,
      replace: "방호조치와 소화기구 비치 상태를 확인하고, 준비되지 않았으면 화기 작업을 시작하지 않는다"
    }
  ];

  replacements.forEach(({ pattern, replace }) => {
    s = s.replace(pattern, replace);
  });

  return s.replace(/\s+/g, " ").trim();
}

function buildRuleComment(action = "", triggerCode = "", category = "") {
  const triggerLead = {
    T1: "일정에 쫓길수록 이 확인을 생략하지 않는 것이 중요합니다.",
    T2: "늘 하던 작업이라도 오늘의 설치·체결 상태는 다시 확인해야 합니다.",
    T3: "잠깐 불편하더라도 보호구와 절차를 건너뛰지 않는 것이 중요합니다.",
    T4: "혼자 판단하지 말고 신호와 공유를 통해 위험을 확인해야 합니다.",
    T5: "비켜갈 수 있다고 판단하기보다 위험구역과 통로 상태를 먼저 정리해야 합니다.",
    T6: "보이지 않는 사각지대가 있을 수 있으므로 이동 전 주변을 다시 확인해야 합니다.",
    T7: "피로할수록 평소보다 확인 절차를 더 천천히 반복해야 합니다."
  };

  const categoryMsg = {
    PPE: "보호구와 체결 상태는 사고 피해를 줄이는 마지막 안전장치입니다.",
    FALL_PROTECTION: "추락 방호조치가 갖춰져 있어야 작업 위치의 위험을 줄일 수 있습니다.",
    FALLING_OBJECT: "낙하·전도 방지조치가 있어야 자재와 공구 위험이 작업자에게 이어지지 않습니다.",
    ACCESS_CONTROL: "위험구역을 구분하고 들어가지 않는 행동이 2차 피해를 막습니다.",
    SIGNAL_COMMUNICATION: "신호와 의사소통이 맞지 않으면 작은 이동도 사고로 이어질 수 있습니다.",
    HOUSEKEEPING: "정리정돈은 넘어짐·낙하·협착 위험을 줄이는 기본 조건입니다.",
    ELECTRICAL: "전기작업에서는 차단·점검·절연 확인이 사고를 막는 핵심입니다.",
    VENTILATION_GAS: "환기와 농도 확인은 보이지 않는 질식·가스 위험을 막는 핵심 절차입니다.",
    FIRE_EXPLOSION: "화기 작업에서는 불티·가연물·소화기 상태를 확인해야 화재와 화상을 막을 수 있습니다.",
    MACHINE_GUARDING: "회전부와 방호덮개 상태를 확인해야 끼임과 절단 사고를 막을 수 있습니다.",
    WORK_PLAN: "작업 전 순서와 기준을 확인해야 급한 판단으로 절차가 생략되지 않습니다.",
    EDUCATION_MANAGEMENT: "알고 있는 절차도 작업 직전에 다시 확인해야 실제 행동으로 이어집니다.",
    EQUIPMENT: "장비 주변에서는 작업반경과 장비 상태를 확인해야 충돌·끼임 위험을 줄일 수 있습니다.",
    GENERAL: "작업 전 이 수칙을 확인하는 것만으로도 사고 가능성을 낮출 수 있습니다."
  };

  const a = triggerLead[triggerCode] || "작업 전 이 수칙을 확인하는 것이 중요합니다.";
  const b = categoryMsg[category] || categoryMsg.GENERAL;

  if (a === b) return a;

  return `${a} ${b}`;
}

function fallbackRules({ riskType, triggers }) {
  const riskKey = normalizeRiskType(riskType);
  const triggerCode = getTriggerCode(triggers);

  const riskActions = {
    추락: "안전대를 안전난간·생명줄에 체결하고 작업발판·개구부 덮개 상태를 먼저 확인한다",
    끼임: "기계·설비의 전원을 차단하고 잠금 조치 후 협착 위험 구간에 접근한다",
    낙하: "상부 자재·공구의 결속과 낙하물방지망을 확인하고 위험 반경 아래 출입을 통제한다",
    충돌: "장비 이동 동선과 작업 구역을 분리하고 신호수 배치와 접근 경고를 확인한다",
    붕괴: "구조물·거푸집·흙막이의 고정과 지지 상태를 확인하고 전도 위험 구간을 통제한다",
    감전: "작업 전 전원을 차단하고 검전기로 무전압을 확인한 뒤 절연 보호구를 착용한다",
    질식: "밀폐공간 진입 전 산소·유해가스 농도를 측정하고 환기와 감시인 배치를 확인한다",
    익사: "물가·수상 작업 시 구명조끼를 착용하고 빠짐 방지 안전난간을 확인한다",
    절상: "절단 공구 사용 전 방호덮개와 보호구 착용 상태를 확인한다",
    넘어짐: "작업 전 이동통로와 바닥 상태를 확인하고 미끄럼 위험 구간을 정리한다"
  };

  const triggerActions = {
    T1: [
      "작업 전 10초 멈추고 작업 순서와 위험요인을 다시 확인한다",
      "빨리 끝내려는 마음이 들수록 표준 작업 절차를 생략하지 않는다"
    ],
    T2: [
      "늘 하던 작업이라도 오늘의 안전장치와 보호구 상태를 다시 확인한다",
      "익숙하다는 이유로 잠금장치나 체결 상태 확인을 생략하지 않는다"
    ],
    T3: [
      "불편하더라도 규정된 보호구를 착용하고 체결 상태를 확인한다",
      "짧은 작업이라도 보호구와 안전절차를 예외 없이 지킨다"
    ],
    T4: [
      "작업 전 신호수와 신호 방법을 확인하고 약속된 신호에 따라 이동한다",
      "작업 지시를 받을 때는 복명복창으로 서로의 의도를 확인한다"
    ],
    T5: [
      "작업 전 통로와 발판 위 자재를 정리하고 장애물을 제거한다",
      "위험구역과 이동통로가 구분되어 있는지 확인한다"
    ],
    T6: [
      "장비 이동 전 사각지대와 작업반경 안에 사람이 없는지 확인한다",
      "보행자는 장비 회전반경 안에 들어가지 않고 안전거리를 유지한다"
    ],
    T7: [
      "피로하거나 집중력이 떨어질수록 작업 전 확인 절차를 천천히 반복한다",
      "컨디션이 급격히 저하되면 즉시 관리자에게 알리고 휴식한다"
    ]
  };

  const base = [];

  if (riskActions[riskKey]) {
    base.push({
      action: riskActions[riskKey],
      category: classifyRuleCategory(riskActions[riskKey]),
      source: "fallback"
    });
  }

  for (const action of triggerActions[triggerCode] || []) {
    base.push({
      action,
      category: classifyRuleCategory(action),
      source: "fallback"
    });
  }

  const defaults = [
    "작업 시작 전 위험 요인을 스스로 확인하고 필요한 안전대책을 먼저 세운다",
    "불안전한 상태를 발견하면 즉시 작업을 멈추고 시정 조치를 요청한다",
    "작업 중 위험하다고 느껴지는 상황은 혼자 판단하지 말고 관리자에게 알린다"
  ];

  for (const action of defaults) {
    if (base.length >= 3) break;

    base.push({
      action,
      category: classifyRuleCategory(action),
      source: "fallback"
    });
  }

  return base.slice(0, 3).map((r, idx) => ({
    ...r,
    comment: buildRuleComment(r.action, triggerCode, r.category),
    order: idx + 1
  }));
}

function buildScenarioBasedSafetyRules({ measures, riskType, triggers, profileCode }) {
  const triggerCode = getTriggerCode(triggers);

  const prepared = (measures || [])
    .map((m, idx) => {
      const workerAction = toWorkerAction(m.action);

      // 중요:
      // measure_library.json의 category를 그대로 쓰지 않고,
      // 최종 작업자용 문장 기준으로 다시 분류한다.
      const category = classifyRuleCategory(workerAction);

      return {
        action: workerAction,
        comment: buildRuleComment(workerAction, triggerCode, category),
        category,
        source: "scenario_measure",
        order: m.order || idx + 1,
        accidentPriority: accidentPriority(workerAction, riskType),
        triggerPriority: triggerPriority(workerAction, triggerCode)
      };
    })
    .filter(r => r.action);

  const sorted = prepared.sort((a, b) => {
    if (a.accidentPriority !== b.accidentPriority) return a.accidentPriority - b.accidentPriority;
    if (a.triggerPriority !== b.triggerPriority) return a.triggerPriority - b.triggerPriority;
    return a.order - b.order;
  });

  const selected = [];
  const usedCategories = new Set();

  for (const r of sorted) {
    if (selected.length >= 3) break;

    if (!usedCategories.has(r.category)) {
      selected.push(r);
      usedCategories.add(r.category);
    }
  }

  for (const r of sorted) {
    if (selected.length >= 3) break;

    if (!selected.find(x => normalizeText(x.action) === normalizeText(r.action))) {
      selected.push(r);
    }
  }

  if (selected.length < 3) {
    const fallback = fallbackRules({ riskType, triggers, profileCode });

    for (const r of fallback) {
      if (selected.length >= 3) break;

      if (!selected.find(x => normalizeText(x.action) === normalizeText(r.action))) {
        selected.push(r);
      }
    }
  }

  return {
    source: prepared.length > 0 ? "scenario_measure_first" : "fallback_only",
    measuresCount: measures?.length || 0,
    rules: selected.slice(0, 3)
  };
}

function buildScenarioBasedSafetyRulesFromPayload(payload = {}) {
  const p = payload.profile || payload.userInfo || {};
  const i = payload.incident || {};

  const measures = getScenarioMeasures(i);

  const result = buildScenarioBasedSafetyRules({
    measures,
    riskType: i.riskType || "",
    triggers: i.triggers || [],
    profileCode: p.profileCode || ""
  });

  return {
    ...result,
    measures
  };
}

function buildScenarioRulesForReport(rules = []) {
  return rules
    .map((r, idx) => {
      let line = `${idx + 1}. ${cleanRuleAction(r.action)}`;

      if (r.comment) {
        line += `\n   → ${r.comment}`;
      }

      return line;
    })
    .join("\n\n");
}

function buildScenarioRulesBubbles(rules = []) {
  const ordinals = ["첫째", "둘째", "셋째"];
  const bubbles = [];

  rules.slice(0, 3).forEach((r, idx) => {
    bubbles.push(`"${ordinals[idx]}, ${cleanRuleAction(r.action)}."`);

    if (r.comment) {
      bubbles.push(`"${r.comment}"`);
    } else {
      bubbles.push(`"이 수칙은 사고를 막는 데 꼭 필요해."`);
    }
  });

  return bubbles.join(" ||| ");
}

function formatScenarioRulesForPrompt(rules = []) {
  const ordinals = ["첫째", "둘째", "셋째"];

  return rules.slice(0, 3).map((r, idx) => {
    let text = `[수칙 ${idx + 1}]\n"${ordinals[idx]}, ${cleanRuleAction(r.action)}."`;

    if (r.comment) {
      text += `\n→ 이어서 별도 말풍선: "${r.comment}"`;
    } else {
      text += `\n→ 이어서 별도 말풍선: 이 수칙이 왜 중요한지 한 문장으로`;
    }

    return text;
  }).join("\n\n");
}

module.exports = {
  buildScenarioBasedSafetyRulesFromPayload,
  buildScenarioBasedSafetyRules,
  buildScenarioRulesForReport,
  buildScenarioRulesBubbles,
  formatScenarioRulesForPrompt,
  getScenarioMeasures,
  normalizeRiskType,
  classifyRuleCategory
};