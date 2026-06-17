import pandas as pd
import json
import os

def analyze_differences():
    # 1. 파일 경로 설정
    csv_path = r'C:\Users\ssooo\Documents\SAM_safety-app\사고사례_실험데이터.xlsx'
    json_path = r'C:\Users\ssooo\Documents\SAM_safety-app\data_generated\cases_20260309_135838.json'

    try:
        # 2. 엑셀 데이터 읽기 (첫 번째 열)
        if csv_path.endswith('.xlsx'):
            df = pd.read_excel(csv_path)
        else:
            df = pd.read_csv(csv_path)
        
        excel_names = set(df.iloc[:, 0].dropna().astype(str).str.strip().unique())

        # 3. JSON 데이터 읽기 (fileName 필드)
        with open(json_path, 'r', encoding='utf-8') as f:
            origin_data = json.load(f)
        
        json_names = set(case.get('fileName', '').strip() for case in origin_data)

        # 4. 차이점 분석
        # 엑셀에는 있는데 JSON에 없는 것 (가장 문제되는 부분)
        not_in_json = sorted(list(excel_names - json_names))
        
        # JSON에는 있는데 엑셀 리스트에 없는 것 (필터링되어 빠진 것들)
        not_in_excel = sorted(list(json_names - excel_names))

        print("\n" + "="*50)
        print("📊 데이터 매칭 분석 보고서")
        print("="*50)
        print(f"📍 엑셀 내 사례 수: {len(excel_names)}개")
        print(f"📍 JSON 내 사례 수: {len(json_names)}개")
        print("-"*50)

        if not_in_json:
            print(f"❌ [미매칭] 엑셀에만 있고 JSON에는 없는 사례 ({len(not_in_json)}개):")
            for i, name in enumerate(not_in_json, 1):
                print(f"   {i}. {name}")
            print("\n💡 원인: 띄어쓰기 오타, 숫자 번호 불일치 또는 데이터 누락")
        else:
            print("✅ 확인: 엑셀의 모든 사례가 JSON에 포함되어 있습니다.")

        print("-"*50)
        print(f"ℹ️ 참고: 엑셀 리스트에 없어 제외된 JSON 사례 수: {len(not_in_excel)}개")
        print("="*50)

    except Exception as e:
        print(f"❗ 오류 발생: {e}")

if __name__ == "__main__":
    analyze_differences()