# 우주의 규모 3D

플랑크 길이(10⁻³⁵ m)부터 관측 가능한 우주(10²⁷ m)까지, 62자릿수의 크기를 3D로 오가며 비교하는 수업용 시각화입니다. (Babylon.js, 단일 파일)

- 실행: https://infgrp.github.io/scale-of-universe-3d/
- 대상은 작은 것부터 왼쪽→오른쪽 크기순으로 서 있습니다. 척도를 키우면 다음으로 큰 것이 오른쪽에서 들어와 실제 비율로 나란히 비교됩니다.
- 조작: 마우스 휠·슬라이더로 척도 이동, 드래그로 회전, ← → 키로 크기순 이동, 스페이스로 자동 투어
- 대상을 누르면 사람 키의 몇 배인지, 빛이 가로지르는 시간, 축소 모형 비유를 보여 줍니다.
- 가설·추정값·흔한 오개념은 "알아두기"로 따로 표시합니다.

인터넷 연결이 필요합니다(3D 엔진과 글꼴을 CDN에서 받아 옵니다).

## 고치는 법
`index.html`은 만들어진 파일입니다. 틀은 `src.html`, 모형은 `parts/*.js`(양자·원자와 생물·일상과 천체·우주)에 있고, `python tools/build.py`로 합칩니다.

## 사진 출처
인간 모형의 앞·뒤 사진: Jhenderson777, "Clothed human male front / back" (위키미디어 공용), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). 배경을 지우고 4배로 키웠으며, 뒤 사진은 앞 사진의 윤곽에 맞게 변형하고 팔은 앞 사진의 것을 썼습니다(`tools/human_photo.py`). 얼굴은 살색을 고르고 눈·눈썹·코·입을 다시 그렸습니다. 손은 사진에서 잘라 내고 따로 만든 손 모형(`tools/human_hand.py`)을 붙였습니다. 귀는 사진에 거의 보이지 않아 따로 만든 귀 모형(`tools/human_ear.py`)을 머리 옆에 붙였습니다. 모형 코드는 `tools/human_part.js`, 합치기는 `tools/human_pack.py`. 이 사진에서 만든 `parts/human.js`의 그림 자료도 같은 라이선스를 따릅니다.
