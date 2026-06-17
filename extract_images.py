import json
import os
import shutil

def extract_matched_images():
    # 1. 경로 설정 (사용자님 환경에 맞춤)
    json_path = r'C:\Users\ssooo\Documents\SAM_safety-app\data_generated\filtered_cases.json'
    image_dir = r'C:\Users\ssooo\Documents\SAM_safety-app\data_generated\images'
    output_dir = r'C:\Users\ssooo\Documents\SAM_safety-app\data_generated\extracted_images'

    # 결과 폴더가 없으면 생성
    if not os.path.exists(output_dir):
        os.makedirs(output_dir)
        print(f"📂 새 폴더를 생성했습니다: {output_dir}")

    try:
        # 2. 필터링된 JSON 데이터 로드
        with open(json_path, 'r', encoding='utf-8') as f:
            filtered_cases = json.load(f)
        
        # 추출해야 할 파일명 리스트 생성 (확장자 제외한 이름)
        target_names = [case.get('fileName', '').strip() for case in filtered_cases]
        print(f"📝 JSON에서 {len(target_names)}개의 대상 이름을 확인했습니다.")

        # 3. 이미지 폴더 순회하며 복사
        all_images = os.listdir(image_dir)
        copy_count = 0

        for img_file in all_images:
            # 파일명에서 확장자 제거 (예: '2260_추락.jpg' -> '2260_추락')
            name_without_ext = os.path.splitext(img_file)[0]
            
            if name_without_ext in target_names:
                src_path = os.path.join(image_dir, img_file)
                dst_path = os.path.join(output_dir, img_file)
                
                shutil.copy2(src_path, dst_path) # 파일 복사 (메타데이터 포함)
                copy_count += 1

        print(f"\n✨ 추출 완료!")
        print(f"📊 대상 사례: {len(target_names)}개")
        print(f"📸 실제 복사된 이미지: {copy_count}개")
        print(f"📂 위치: {output_dir}")

    except Exception as e:
        print(f"❗ 오류 발생: {e}")

if __name__ == "__main__":
    extract_matched_images()