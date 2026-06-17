// public/app.js
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 사전설문 클라이언트 스크립트
// - Step 4 시나리오 카드: 세부공정 / 작업내용 / 위험유형 태그 3개 표시
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const PROCESS_MAP = {
  "가설공사": ["가설공사"],
  "토공사": ["토공사"],
  "골조공사": ["거푸집 작업", "철근·철골 작업", "콘크리트", "골조공사"],
  "마감공사": ["마감공사", "미장/견출 작업", "도장 작업", "방수 작업", "조적 작업", "청소 작업"],
  "설비공사": ["설비공사"],
  "전기·통신공사": ["전기·통신공사"],
  "양중·운반": ["양중·운반"],
  "운반/자재반입": ["운반/자재반입"],
  "토목·기타": ["토목·기타"],
  "해체공사": ["해체공사"],
  "공통": ["공통"]
};

const totalSteps = 5;
let currentStep = 1;

let selectedScenario = null;
let cachedScenarioKey = null;
let cachedScenarios = null;

const stepError = document.getElementById("stepError");
const progressPill = document.getElementById("progressPill");
const prevBtn = document.getElementById("prevBtn");
const nextBtn = document.getElementById("nextBtn");
const loadBtn = document.getElementById("loadLastBtn");
const addPersonBtn = document.getElementById("addPersonBtn");
const personList = document.getElementById("personList");

function showError(msg) {
  if (stepError) {
    stepError.textContent = msg;
    stepError.style.display = msg ? "block" : "none";
  } else if (msg) {
    alert(msg);
  }
}

function setStep(step) {
  currentStep = step;
  
  document.querySelectorAll(".step").forEach((el) => {
    el.classList.toggle("active", Number(el.dataset.step) === currentStep);
  });

  if (progressPill) progressPill.textContent = `Step ${currentStep} / ${totalSteps}`;
  if (prevBtn) prevBtn.disabled = currentStep === 1;
  if (nextBtn) nextBtn.textContent = currentStep === totalSteps ? "제출하기" : "다음";
  
  showError("");
  window.scrollTo(0, 0);

  if (currentStep === 4) {
    loadScenarios();
  }
}

function getChecked(groupName) {
  const boxes = document.querySelectorAll(`[data-group="${groupName}"] input:checked`);
  return Array.from(boxes).map(b => b.value);
}

function getPersonDetails() {
  const inputs = document.querySelectorAll(".person-detail");
  return Array.from(inputs).map(i => i.value.trim()).filter(v => v);
}

if (addPersonBtn) {
  addPersonBtn.addEventListener("click", () => {
    const div = document.createElement("div");
    div.className = "person-entry";
    div.innerHTML = `
      <input type="text" class="person-detail" placeholder="예: 이름, 나이 등" />
      <button type="button" class="btn-del">삭제</button>
    `;
    div.querySelector(".btn-del").addEventListener("click", () => div.remove());
    if (personList) personList.appendChild(div);
  });
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 시나리오 로딩
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
async function loadScenarios() {
  const majorArr = getChecked("majorProcess");
  const detailArr = getChecked("detailProcess");
  
  const major = majorArr[0] || "";
  const detail = detailArr[0] || "";
  const profileCode = document.getElementById("profileCode")?.value || "";
  
  const loadingEl = document.getElementById("scenarioLoading");
  const gridEl = document.getElementById("scenarioGrid");
  
  const key = `${major}|${detail}|${profileCode}`;
  if (cachedScenarioKey === key && cachedScenarios) {
    renderScenarios(cachedScenarios);
    return;
  }
  
  loadingEl.style.display = "block";
  loadingEl.textContent = profileCode ? "⏳ 당신의 안전성향에 맞는 시나리오를 생성하는 중... (잠시만요)" : "⏳ 공정에 맞는 시나리오를 불러오는 중...";
  gridEl.style.display = "none";
  gridEl.innerHTML = "";
  selectedScenario = null;
  document.getElementById("postScenario").classList.remove("visible");
  
  if (!major || !detail) {
    loadingEl.textContent = "⚠️ 이전 단계에서 대공정과 세부공정을 선택해주세요.";
    return;
  }
  
  try {
    const params = new URLSearchParams({ major, detail });
    if (profileCode) params.set("profileCode", profileCode);
    const res = await fetch(`/api/scenarios?${params}`);
    const data = await res.json();
    
    if (!data.ok || !data.scenarios || data.scenarios.length === 0) {
      loadingEl.textContent = `⚠️ 해당 공정의 시나리오를 찾을 수 없습니다.`;
      return;
    }
    
    cachedScenarioKey = key;
    cachedScenarios = data.scenarios;
    renderScenarios(data.scenarios);
  } catch (e) {
    console.error(e);
    loadingEl.textContent = "❌ 시나리오 로딩 실패. 새로고침 후 다시 시도해주세요.";
  }
}

function renderScenarios(scenarios) {
  const loadingEl = document.getElementById("scenarioLoading");
  const gridEl = document.getElementById("scenarioGrid");
  
  loadingEl.style.display = "none";
  gridEl.style.display = "grid";
  
  // 사용자가 선택한 세부공정 (모든 카드 공통)
  const detailArr = getChecked("detailProcess");
  const detailProcess = detailArr[0] || "";
  
  gridEl.innerHTML = scenarios.map((s, idx) => {
    return `
      <div class="scenario-card" data-idx="${idx}">
        <div class="scenario-tags">
          ${detailProcess ? `<span class="tag-process">${detailProcess}</span>` : ""}
          ${s.processContent ? `<span class="tag-content">${s.processContent}</span>` : ""}
          <span class="scenario-tag">${s.primaryAccident || "위험"}</span>
        </div>
        <div class="scenario-text">${s.scenario}</div>
      </div>
    `;
  }).join("");
  
  // 카드 클릭 핸들러
  gridEl.querySelectorAll(".scenario-card").forEach(card => {
    card.addEventListener("click", () => {
      const idx = Number(card.dataset.idx);
      selectedScenario = scenarios[idx];
      
      gridEl.querySelectorAll(".scenario-card").forEach(c => c.classList.remove("selected"));
      card.classList.add("selected");
      
      document.getElementById("postScenario").classList.add("visible");
    });
  });
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 초기화
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
document.addEventListener("DOMContentLoaded", () => {
  setStep(1);

  document.querySelectorAll(".chips").forEach((group) => {
    const max = Number(group.dataset.max) || 99;
    group.addEventListener("change", (e) => {
      const checkedCount = group.querySelectorAll("input:checked").length;
      if (checkedCount > max) {
        e.target.checked = false;
        alert(`최대 ${max}개까지만 선택 가능합니다.`);
      }
    });
  });

  // 대공정 선택 시 세부공정 슬라이드 다운
  const majorChips = document.getElementById('majorProcessChips');
  if (majorChips) {
    majorChips.addEventListener('change', (e) => {
      if (!e.target.matches('input')) return;
      
      const wrap = document.getElementById('detailProcessWrap');
      const detailContainer = document.getElementById('detailProcessChips');
      
      const checkedInput = document.querySelector('.chips[data-group="majorProcess"] input:checked');
      
      if (!checkedInput) {
        wrap.classList.add('hidden');
        detailContainer.innerHTML = '';
        return;
      }
      
      const selected = checkedInput.value;
      const details = PROCESS_MAP[selected] || [];
      
      detailContainer.innerHTML = details.map(d => `
        <label class="chip">
          <input type="checkbox" value="${d}" />${d}
        </label>
      `).join('');
      
      wrap.classList.remove('hidden');
      
      cachedScenarioKey = null;
      cachedScenarios = null;
    });
  }

  // 세부공정 변경 시 시나리오 캐시 무효화
  document.addEventListener('change', (e) => {
    if (e.target.closest && e.target.closest('.chips[data-group="detailProcess"]')) {
      cachedScenarioKey = null;
      cachedScenarios = null;
    }
  });

  if (prevBtn) {
    prevBtn.addEventListener("click", () => {
      if (currentStep > 1) setStep(currentStep - 1);
    });
  }

  if (nextBtn) {
    nextBtn.addEventListener("click", async () => {
      if (currentStep === 1) {
        const name = document.getElementById("name").value.trim();
        const org = document.getElementById("org").value.trim();
        const jobType = getChecked("jobType");
        const position = document.getElementById("position").value.trim();
        const career = document.getElementById("career").value;
        const profileCode = document.getElementById("profileCode").value;
        
        if (!name) return showError("이름을 입력해주세요.");
        if (!org) return showError("소속을 입력해주세요.");
        if (jobType.length === 0) return showError("직종을 선택해주세요.");
        if (!position) return showError("직급을 입력해주세요.");
        if (!career) return showError("경력을 선택해주세요.");
        if (!profileCode) return showError("안전성향 유형 코드를 선택해주세요.");
      }
      
      if (currentStep === 3) {
        if (getChecked("majorProcess").length === 0) return showError("대공정을 선택해주세요.");
        if (getChecked("detailProcess").length === 0) return showError("세부공정을 선택해주세요.");
      }
      
      if (currentStep === 4) {
        if (!selectedScenario) return showError("위험 시나리오를 선택해주세요.");
        if (getChecked("feeling").length === 0) return showError("강행 이유를 선택해주세요.");
      }

      if (currentStep === totalSteps) {
        await submitSurvey();
      } else {
        setStep(currentStep + 1);
      }
    });
  }

  async function submitSurvey() {
    nextBtn.disabled = true;
    nextBtn.textContent = "저장 중...";

    const profile = {
      name: document.getElementById("name").value,
      org: document.getElementById("org").value,
      jobType: getChecked("jobType"),
      position: document.getElementById("position").value,
      career: document.getElementById("career").value,
      profileCode: document.getElementById("profileCode").value,
      importantPerson: document.getElementById("importantPersonType").value,
      importantPersonDetail: getPersonDetails().join(", ")
    };

    const majorArr = getChecked("majorProcess");
    const detailArr = getChecked("detailProcess");
    const feelingArr = getChecked("feeling");

    const incident = {
      majorProcess: majorArr.length > 0 ? majorArr[0] : "",
      detailProcess: detailArr.length > 0 ? detailArr[0] : "",
      triggers: getChecked("triggers"),
      scenarioRowId: selectedScenario?.id ?? null,
      sentence: selectedScenario?.scenario || "",
      riskType: selectedScenario?.primaryAccident || "",
      accidents: selectedScenario?.accidents || [],
      processContent: selectedScenario?.processContent || "",
      consequence: document.getElementById("consequence").value,
      feeling: feelingArr.length > 0 ? feelingArr[0] : ""
    };

    const attitude = {
      q13: document.getElementById("q13").value,
      q14: document.getElementById("q14").value,
      q15: document.getElementById("q15").value
    };

    const baseline = {
      attitude: attitude,
      lowReason: getChecked("lowReason"),
      extraComment: document.getElementById("extraComment").value
    };

    const payload = {
      profile,
      incident,
      psychology: baseline
    };

    localStorage.setItem("preSurveyResult", JSON.stringify({ data: payload }));

    try {
      const res = await fetch("/api/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (json.ok) {
        localStorage.setItem("preSurveyResult", JSON.stringify(json));
        window.location.href = "next.html";
      } else {
        alert("저장 실패: " + (json.error || "알 수 없는 오류"));
        nextBtn.disabled = false;
      }
    } catch(e) { 
      console.warn(e);
      alert("서버 오류");
      nextBtn.disabled = false;
    }
  }

  if (loadBtn) {
    loadBtn.addEventListener("click", async () => {
      try {
        loadBtn.disabled = true;
        const res = await fetch("/api/last-survey");
        const json = await res.json();
        if (!json.ok) throw new Error("로드 실패");
        
        const d = json.record?.data; 
        if (!d) return alert("기록이 없습니다.");

        document.getElementById("name").value = d.profile?.name || "";
        document.getElementById("org").value = d.profile?.org || "";
        document.getElementById("position").value = d.profile?.position || "";
        document.getElementById("career").value = d.profile?.career || "";
        document.getElementById("profileCode").value = d.profile?.profileCode || "";
        document.getElementById("importantPersonType").value = d.profile?.importantPerson || "가족";
        
        const setChecks = (group, values) => {
          if (!values) return;
          document.querySelectorAll(`[data-group="${group}"] input`).forEach(b => {
            b.checked = Array.isArray(values) ? values.includes(b.value) : (b.value == values);
          });
        };

        setChecks("jobType", d.profile?.jobType);
        setChecks("triggers", d.incident?.triggers);
        setChecks("lowReason", d.psychology?.lowReason || d.baseline?.lowReason);
        setChecks("feeling", d.incident?.feeling);
        
        if (d.incident?.majorProcess) {
          const majorInput = document.querySelector(
            `.chips[data-group="majorProcess"] input[value="${d.incident.majorProcess}"]`
          );
          if (majorInput) {
            majorInput.checked = true;
            majorInput.dispatchEvent(new Event('change', { bubbles: true }));
            setTimeout(() => {
              setChecks("detailProcess", d.incident?.detailProcess);
            }, 50);
          }
        }
        
        const details = d.profile?.importantPersonDetail || "";
        const inputs = document.querySelectorAll(".person-detail");
        if(inputs.length > 0) inputs[0].value = details;

        document.getElementById("consequence").value = d.incident?.consequence || "";
        document.getElementById("extraComment").value = (d.psychology?.extraComment || d.baseline?.extraComment) || "";

        const att = d.psychology?.attitude || d.baseline?.attitude;
        if (att) {
          const q13Val = att.q13 || 50;
          const q14Val = att.q14 || 50;
          const q15Val = att.q15 || 50;
          
          document.getElementById("q13").value = q13Val;
          document.getElementById("val_q13").innerText = q13Val;
          document.getElementById("q14").value = q14Val;
          document.getElementById("val_q14").innerText = q14Val;
          document.getElementById("q15").value = q15Val;
          document.getElementById("val_q15").innerText = q15Val;
        }

        alert("최근 기록을 불러왔습니다.");
      } catch(e) {
        console.error(e);
        alert("불러오기 실패");
      } finally {
        loadBtn.disabled = false;
      }
    });
  }
});