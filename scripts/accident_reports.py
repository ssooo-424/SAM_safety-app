import pandas as pd
import json
import os

def convert_json_to_excel(json_file_path, excel_file_path):
    # 1. JSON 파일 읽기
    try:
        with open(json_file_path, 'r', encoding='utf-8') as f:
            data = json.load(f)
    except FileNotFoundError:
        print(f"오류: {json_file_path} 파일을 찾을 수 없습니다.")
        return
    except json.JSONDecodeError:
        print("오류: JSON 파일 형식이 올바르지 않습니다.")
        return

    # 2. 데이터프레임 변환
    df = pd.DataFrame(data)

    # 3. 열 순서 지정 (요청하신 순서)
    # 파일 내에 해당 키가 없는 경우를 대비해 안전하게 필터링합니다.
    target_columns = ["fileName", "process", "riskType", "trigger", "summary", "textContent"]
    
    # 실제 데이터에 존재하는 컬럼만 추출
    available_columns = [col for col in target_columns if col in df.columns]
    df = df[available_columns]

    # 4. 엑셀 파일 저장
    try:
        df.to_excel(excel_file_path, index=False, engine='openpyxl')
        print(f"✅ 변환 완료! 엑셀 파일이 생성되었습니다: {excel_file_path}")
    except Exception as e:
        print(f"오류 발생: {e}")

if __name__ == "__main__":
    # 파일 경로 설정 (본인의 환경에 맞게 수정 가능)
    input_json = r'C:\Users\ssooo\Documents\SAM_safety-app\data_generated\cases_20260309_135838.json'
    output_excel = r'C:\Users\ssooo\Documents\SAM_safety-app\scripts\accident_reports.xlsx'
    
    convert_json_to_excel(input_json, output_excel)