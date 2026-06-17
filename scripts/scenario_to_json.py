"""
scenario_to_json.py
─────────────────────────────────────────────────────────
risk_assessment_with_scenarios.xlsx 의 시나리오 데이터를
서버에서 빠르게 조회 가능한 JSON 구조로 변환.

[변환 후 JSON 구조]
{
  "마감공사": {
    "도장 작업": [
      {
        "id": 0,
        "majorProcess": "마감공사",
        "detailProcess": "도장 작업",
        "processContent": "도장 작업",
        "scenario": "작업자가 좁은 실내에서...",
        "accidents": ["떨어짐"],
        "primaryAccident": "떨어짐",
        "riskLevel": "높음(6)"
      },
      ...
    ],
    "방수 작업": [ ... ]
  },
  "골조공사": { ... }
}

[실행]
  python scripts/scenario_to_json.py

[출력]
  reference_data/scenarios.json
─────────────────────────────────────────────────────────
"""

import json
import sys
from pathlib import Path
import pandas as pd

# 경로
SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent
REFERENCE_DIR = PROJECT_ROOT / "reference_data"

INPUT_FILE = REFERENCE_DIR / "risk_assessment_with_scenarios.xlsx"
OUTPUT_FILE = REFERENCE_DIR / "scenarios.json"


def parse_accidents(accident_str):
    """사고분류 문자열 → 리스트 (세미콜론 분리, 중복 제거)"""
    if pd.isna(accident_str):
        return []
    items = [a.strip() for a in str(accident_str).split(';') if a.strip()]
    # 중복 제거하되 순서 유지
    seen = set()
    result = []
    for item in items:
        if item not in seen:
            seen.add(item)
            result.append(item)
    return result


def main():
    print("=" * 60)
    print("시나리오 엑셀 → JSON 변환")
    print("=" * 60)
    print(f"📥 입력: {INPUT_FILE}")
    print(f"📤 출력: {OUTPUT_FILE}")

    if not INPUT_FILE.exists():
        print(f"\n❌ 입력 파일을 찾을 수 없습니다: {INPUT_FILE}")
        print(f"   먼저 generate_scenarios.py를 실행해주세요.")
        sys.exit(1)

    df = pd.read_excel(INPUT_FILE)
    print(f"\n📂 전체 행: {len(df)}")

    # 시나리오가 비어있지 않은 행만
    df_valid = df[df['시나리오_형식예시'].notna() & (df['시나리오_형식예시'].str.strip() != '')]
    print(f"   유효 시나리오 행: {len(df_valid)}")

    # 중첩 구조로 변환: 대공정 → 세부공정 → [시나리오들]
    result = {}

    for idx, row in df_valid.iterrows():
        major = str(row['대공정']).strip()
        detail = str(row['세부공정']).strip()
        process_content = str(row['공정내용']).strip() if pd.notna(row['공정내용']) else ''
        scenario = str(row['시나리오_형식예시']).strip()
        accidents = parse_accidents(row.get('사고분류'))
        risk_level = str(row.get('위험성', '')).strip() if pd.notna(row.get('위험성')) else ''

        # 중첩 dict 초기화
        if major not in result:
            result[major] = {}
        if detail not in result[major]:
            result[major][detail] = []

        # 시나리오 항목 추가
        result[major][detail].append({
            "id": int(idx),
            "majorProcess": major,
            "detailProcess": detail,
            "processContent": process_content,
            "scenario": scenario,
            "accidents": accidents,
            "primaryAccident": accidents[0] if accidents else "",
            "riskLevel": risk_level
        })

    # 통계
    total_scenarios = sum(
        len(scenarios) 
        for detail_dict in result.values() 
        for scenarios in detail_dict.values()
    )
    
    print(f"\n📊 변환 결과:")
    print(f"   대공정: {len(result)}개")
    print(f"   전체 시나리오: {total_scenarios}개")
    
    print(f"\n   [대공정별 시나리오 수]")
    for major, details in result.items():
        count = sum(len(s) for s in details.values())
        print(f"   - {major}: {count}개 ({len(details)}개 세부공정)")

    # JSON 저장
    with open(OUTPUT_FILE, 'w', encoding='utf-8') as f:
        json.dump(result, f, ensure_ascii=False, indent=2)

    print(f"\n✅ 저장 완료: {OUTPUT_FILE}")
    print(f"   파일 크기: {OUTPUT_FILE.stat().st_size / 1024:.1f} KB")


if __name__ == "__main__":
    main()