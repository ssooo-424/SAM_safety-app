import pandas as pd
import json
import os

def excel_to_json():
    # 1. 파일 경로 설정 (주신 주소 그대로 반영)
    excel_path = r'C:\Users\ssooo\Documents\SAM_safety-app\사고사례_실험데이터.xlsx'
    output_path = r'C:\Users\ssooo\Documents\SAM_safety-app\data_generated\final_formatted_cases.json'

    print("--- 엑셀 변환 작업을 시작합니다 ---")

    try:
        # 2. 엑셀 파일 읽기
        # 첫 번째 시트를 읽어옵니다.
        df = pd.read_excel(excel_path)

        final_list = []

        # 3. 데이터 추출 및 형식 맞추기
        for _, row in df.iterrows():
            # 첫 번째 열이 사고사례 이름(fileName)이라고 가정합니다.
            file_name = str(row.iloc[0]).strip()
            
            # 상세내용 텍스트 정제 (_x000D_ 같은 엑셀 특수문자 제거)
            raw_content = str(row['상세내용']) if '상세내용' in df.columns else ""
            clean_content = raw_content.replace('_x000D_', '').strip()

            # 요청하신 JSON 구조 생성
            case_data = {
                "fileName": file_name,
                "process": str(row['작업 종류 (Process)']).strip() if '작업 종류 (Process)' in df.columns else "",
                "riskType": str(row['위험 유형 (Risk Type)']).strip() if '위험 유형 (Risk Type)' in df.columns else "",
                "trigger": str(row['주요원인']).strip() if '주요원인' in df.columns else "",
                "summary": str(row['요약(Summary)']).strip() if '요약(Summary)' in df.columns else "",
                "textContent": clean_content,
                "pairFileName": f"{file_name}.pdf" # 기본값으로 .pdf 설정
            }
            final_list.append(case_data)

        # 4. JSON 파일 저장
        os.makedirs(os.path.dirname(output_path), exist_ok=True)
        with open(output_path, 'w', encoding='utf-8') as f:
            json.dump(final_list, f, ensure_ascii=False, indent=2)

        print(f"\n✨ 변환 성공!")
        print(f"📊 총 {len(final_list)}개의 사고 사례가 변환되었습니다.")
        print(f"📂 저장 위치: {output_path}")

    except Exception as e:
        print(f"❗ 오류 발생: {e}")
        print("\n💡 팁: 'openpyxl' 라이브러리가 없어서 에러가 날 수 있습니다.")
        print("터미널에 [ pip install openpyxl ] 를 입력한 후 다시 실행해 보세요.")

if __name__ == "__main__":
    excel_to_json()