"""
scenario_to_json.py  (v2 — 검증 로직 추가)
─────────────────────────────────────────────────────────
risk_assessment_with_scenarios.xlsx 의 시나리오 데이터를
서버에서 빠르게 조회 가능한 JSON 구조로 변환.

[v2 변경 사항]
- 변환 후 UI 선택지(PROCESS_MAP)와 대조하는 검증 단계 추가
  · UI에 있는데 시나리오 0개인 조합  → ❌ ERROR (exit 1)
  · 데이터에 있는데 UI에 없는 키      → ⚠️ WARN (참가자가 도달 불가)
  · 슬래시 복합 대공정명              → ⚠️ WARN (조회 불가 키)
  · 시나리오 3개 미만 / 사고분류 3종 미만 → ⚠️ WARN (카드 3장 분산 부족)
- PROCESS_MAP은 public/app.js 와 반드시 동일하게 유지할 것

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

# ─────────────────────────────────────────────────────────
# ⚠️ public/app.js 의 PROCESS_MAP 과 반드시 동일하게 유지
#    (여기만 고치고 app.js 를 안 고치면 검증이 무의미해짐)
# ─────────────────────────────────────────────────────────
PROCESS_MAP = {
    "가설공사": ["가설공사"],
    "토공사": ["토공사"],
    "골조공사": ["거푸집 작업", "철근·철골 작업", "콘크리트"],
    "마감공사": ["마감공사", "미장/견출 작업", "도장 작업", "방수 작업", "조적 작업"],
    "설비공사": ["설비공사"],
    "전기·통신공사": ["전기·통신공사"],
    "양중·운반": ["양중·운반"],
    "운반/자재반입": ["운반/자재반입"],
    "토목·기타": ["토목·기타"],
    "공통": ["공통"],
}

# /api/scenarios 가 카드 3장을 서로 다른 사고분류로 채우므로 최소 기준
MIN_SCENARIOS = 3
MIN_ACCIDENT_TYPES = 3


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


def validate(result):
    """변환 결과를 UI 선택지와 대조. (errors, warnings) 반환"""
    errors = []
    warnings = []

    print("\n" + "=" * 60)
    print("🔍 UI 선택지 ↔ 데이터 키 검증")
    print("=" * 60)

    # 1) UI 조합 → 데이터 존재 여부
    print("\n   [UI에서 선택 가능한 조합]")
    total_reachable = 0
    for major, details in PROCESS_MAP.items():
        for detail in details:
            items = result.get(major, {}).get(detail, [])
            n = len(items)
            total_reachable += n
            accident_types = {it["primaryAccident"] for it in items if it["primaryAccident"]}

            if n == 0:
                mark = "❌"
                errors.append(f"{major} > {detail}: 시나리오 0개 (참가자가 여기서 막힘)")
            elif n < MIN_SCENARIOS or len(accident_types) < MIN_ACCIDENT_TYPES:
                mark = "⚠️ "
                warnings.append(
                    f"{major} > {detail}: {n}개 / 사고분류 {len(accident_types)}종 "
                    f"— 카드 3장 분산 부족"
                )
            else:
                mark = "✅"
            print(f"   {mark} {major} > {detail}: {n}개 (사고분류 {len(accident_types)}종)")

    # 2) 데이터에 있는데 UI에 없는 키 → 참가자가 영원히 도달 불가
    print("\n   [도달 불가 데이터 점검]")
    orphan_total = 0
    for major, details in result.items():
        if major not in PROCESS_MAP:
            cnt = sum(len(v) for v in details.values())
            orphan_total += cnt
            tag = "슬래시 복합 대공정명" if "/" in major and major not in PROCESS_MAP else "UI에 없는 대공정"
            warnings.append(f"[{tag}] '{major}' — 시나리오 {cnt}개 도달 불가")
            print(f"   ⚠️  '{major}' ({cnt}개) — {tag}")
            continue
        for detail, items in details.items():
            if detail not in PROCESS_MAP[major]:
                orphan_total += len(items)
                warnings.append(f"[UI에 없는 세부공정] '{major} > {detail}' — 시나리오 {len(items)}개 도달 불가")
                print(f"   ⚠️  '{major} > {detail}' ({len(items)}개) — UI 선택지에 없음")
    if orphan_total == 0:
        print("   ✅ 도달 불가 시나리오 없음")

    # 3) 요약
    total_all = sum(len(s) for d in result.values() for s in d.values())
    print(f"\n   커버리지: {total_reachable} / {total_all}개 도달 가능", end="")
    print(" (사각지대 0)" if total_reachable == total_all else f" (사각지대 {total_all - total_reachable}개)")

    return errors, warnings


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

    # 🆕 검증 (저장 전에 실행 — 문제가 있으면 알고 넘어가게)
    errors, warnings = validate(result)

    # JSON 저장
    with open(OUTPUT_FILE, 'w', encoding='utf-8') as f:
        json.dump(result, f, ensure_ascii=False, indent=2)

    print(f"\n✅ 저장 완료: {OUTPUT_FILE}")
    print(f"   파일 크기: {OUTPUT_FILE.stat().st_size / 1024:.1f} KB")

    # 🆕 검증 결과 요약
    print("\n" + "=" * 60)
    if warnings:
        print(f"⚠️  경고 {len(warnings)}건")
        for w in warnings:
            print(f"   - {w}")
    if errors:
        print(f"\n❌ 오류 {len(errors)}건 — 실험 전 반드시 수정할 것")
        for e in errors:
            print(f"   - {e}")
        print("\n   조치: 엑셀의 대공정/세부공정 표기를 고치거나,")
        print("         public/app.js 의 PROCESS_MAP 에서 해당 선택지를 제거하세요.")
        print("=" * 60)
        sys.exit(1)
    if not warnings:
        print("✅ 검증 통과 — UI 선택지와 데이터 키가 완전히 일치합니다.")
    print("=" * 60)


if __name__ == "__main__":
    main()