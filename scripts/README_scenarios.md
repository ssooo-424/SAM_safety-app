# 시나리오 형식 예시 일괄 생성 스크립트

KOSHA 위험성평가 데이터(109개 공정 조합)마다 시나리오 형식 예시 1개씩을
Claude API로 일괄 생성합니다.

## 📋 준비물

1. **Python 3.8 이상**
2. **Anthropic API 키** ([console.anthropic.com](https://console.anthropic.com/)에서 발급)
3. **입력 엑셀 파일**: `모델용_공정별샘플.xlsx`

## 🛠️ 설치

```bash
pip install anthropic openpyxl pandas
```

## 🔑 API 키 설정

### 방법 1: 환경변수 (권장)

**macOS/Linux:**
```bash
export ANTHROPIC_API_KEY='sk-ant-...'
```

**Windows (PowerShell):**
```powershell
$env:ANTHROPIC_API_KEY='sk-ant-...'
```

### 방법 2: 코드 직접 수정

`generate_scenarios.py` 상단에서:
```python
API_KEY = "sk-ant-..."  # 여기에 직접 입력
```

⚠️ 코드에 직접 적으면 깃허브 등에 올릴 때 노출되니 주의!

## 🚀 실행

```bash
python generate_scenarios.py
```

## 📂 입출력

- **입력**: `모델용_공정별샘플.xlsx` (스크립트와 같은 폴더에)
- **출력**: `모델용_공정별샘플_시나리오추가.xlsx`
  - 기존 13열 + `시나리오_형식예시` 열 추가
  - 같은 공정 조합의 행들은 동일한 시나리오 값을 가짐

## 💰 비용 예상

- **109개 공정 × 1회 호출** = 109 API 호출
- Claude Sonnet 4.5 기준 1회당 약 $0.005~0.01 (입력 토큰 기반)
- **예상 총비용: $0.5~1.5 (약 700원~2,000원)**

## ⏱️ 소요 시간

- 호출 간 1초 대기 + API 응답 시간 약 3~5초
- 총 약 **8~12분** 소요

## 🔧 옵션 조정

`generate_scenarios.py` 상단에서:

```python
MODEL = "claude-sonnet-4-5"        # 더 저렴한 모델: "claude-haiku-4-5-20251001"
SLEEP_BETWEEN_CALLS = 1.0          # 호출 간 대기 시간 (초)
```

## 📊 출력 결과 검수

생성 후 엑셀 열어서 `시나리오_형식예시` 열을 검토:
- 3인칭으로 작성됐는지
- 2~3문장 길이인지
- 사고 결과를 묘사하지 않았는지 (위험 노출 상황까지만)
- 너무 어색한 표현 없는지

어색한 항목은 직접 수정하면 됩니다.

## ⚠️ 트러블슈팅

### "ANTHROPIC_API_KEY 환경변수가 설정되지 않았습니다"
→ 위 "API 키 설정" 섹션 참고

### "JSON 파싱 실패"
→ LLM이 가끔 JSON 형식을 벗어난 응답을 줄 수 있음. 스크립트가 자동 재시도(3회)함.
   계속 실패하면 해당 공정은 빈 값으로 두고 수동 작성.

### "Rate limit exceeded"
→ `SLEEP_BETWEEN_CALLS` 값을 2.0 또는 3.0으로 증가
