const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { OpenAI } = require('openai');

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

const ROOT_DIR = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, '아카이브', 'kosha_accident_cases', 'data');
const OUTPUT_DIR = path.join(ROOT_DIR, 'data_generated');

// ★ 날짜 형식 생성 함수 (YYYYMMDD_HHMMSS)
function getFormattedDate() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    const seconds = String(now.getSeconds()).padStart(2, '0');
    return `${year}${month}${day}_${hours}${minutes}${seconds}`;
}

// ★ 파일명에 날짜 포함
const OUTPUT_FILE = path.join(OUTPUT_DIR, `cases_${getFormattedDate()}.json`);

const CATEGORIES = {
    process: ["거푸집 조립/해체", "철근 배근/가공", "콘크리트 타설", "비계 설치/해체", "자재 인양/운반", "용접/용단", "굴착/토공", "고소 작업", "기타"],
    riskType: ["떨어짐 (추락)", "맞음 (낙하·비래)", "끼임 (협착)", "부딪힘 (충돌)", "무너짐/넘어짐 (붕괴·전도)", "감전/화재", "기타"],
    trigger: ["일정 압박 (빨리빨리)", "익숙함 (방심)", "보호구/절차 불편", "소통 미흡", "정리정돈 미흡", "위험 인지 불가", "피로/집중 저하"]
};

async function classifyCase(textContent) {
    const prompt = `
    건설 사고 사례를 분석하여 JSON으로 분류해줘. 
    특히 '주요 원인(trigger)'을 결정할 때 아래의 [판단 가이드라인]을 반드시 따져보고 결정해.

    [내용]: 
    ${textContent}

    [카테고리 리스트]:
    - 작업종류: ${CATEGORIES.process.join(", ")}
    - 위험유형: ${CATEGORIES.riskType.join(", ")}
    - 주요원인: ${CATEGORIES.trigger.join(", ")}

    [주요 원인(trigger) 판단 가이드라인 - 우선순위순]:
    1. 보호구/절차 불편 (최우선): 
       - 사고의 직접적 원인이 '안전난간 미설치', '추락방호망 미설치', '안전대 미착용/미체결', '작업계획서 미작성' 등 안전 조치 의무를 다하지 않은 경우.
       
    2. 위험 인지 불가: 
       - 개구부 덮개 없음, 경고 표지 없음, 조명 불량 등 작업자가 위험 요소 자체를 인식할 수 없는 환경이었던 경우.
       - "인지하지 못하고", "위험 구역인 줄 모르고 발을 들임" 등의 정황이 있는 경우.

    3. 일정 압박 (빨리빨리): 
       - 조기 완공 독촉, 야간 강행 작업, 악천후 속 무리한 작업 진행 등이 명시된 경우.

    4. 소통 미흡: 
       - 신호수와의 사인 불일치, 장비 운전원과 작업자 간의 소통 부재 등.

    5. 익숙함 (방심) (최하순위): 
       - 위 1~4번의 구체적인 시스템/환경적 결함이나 추론 근거가 전혀 없을 때만 선택. 
       - 즉, 모든 안전 시설이 완벽히 갖춰진 상태에서 작업자가 고의로 안전 장치를 해제하거나 아주 낮은 곳에서 발생한 단순 실수인 경우에만 한정함.
    [응답 형식]:
    {"process":"문구그대로","riskType":"문구그대로","trigger":"문구그대로","summary":"1줄 요약"}`;

    const response = await openai.chat.completions.create({
        model: "gpt-4o",
        messages: [{ role: "user", content: prompt }],
        response_format: { type: "json_object" }
    });
    return JSON.parse(response.choices[0].message.content);
}

async function main() {
    if (!fs.existsSync(DATA_DIR)) {
        console.error(`\n❌ [오류] 폴더를 찾을 수 없습니다: \n${DATA_DIR}`);
        return;
    }
    
    if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR);
    
    const files = fs.readdirSync(DATA_DIR);
    const txtFiles = files.filter(f => f.endsWith('.txt') && !f.includes('_텍스트') && !f.startsWith('.'));
    
    console.log(`\n 데이터 추출 시작: ${txtFiles.length}개의 파일`);
    const finalData = [];

    for (const txtFile of txtFiles) {
        const baseName = txtFile.replace('.txt', '');
        const pairFile = files.find(f => f === `${baseName}.pdf` || f === `${baseName}.hwp`);

        if (!pairFile) {
            console.log(` [제외] 짝 없음: ${txtFile}`);
            continue;
        }

        console.log(`🔍 [분류 중] ${txtFile}...`);
        try {
            const content = fs.readFileSync(path.join(DATA_DIR, txtFile), 'utf-8');
            const classification = await classifyCase(content);

            finalData.push({
                fileName: baseName, 
                ...classification,
                textContent: content,
                pairFileName: pairFile 
            });
        } catch (e) {
            console.error(`❌ ${baseName} 에러:`, e.message);
        }
    }

    fs.writeFileSync(OUTPUT_FILE, JSON.stringify(finalData, null, 2), 'utf-8');
    console.log(`\n 작업 완료!`);
    console.log(` 생성된 파일: ${OUTPUT_FILE}`);
}

main();