# tools/human_photo.js (사진 자료) + tools/human_hand.js (손 모형) + tools/human_part.js (모형 코드) → parts/human.js
import io
a = io.open('tools/human_photo.js', encoding='utf-8').read() + io.open('tools/human_hand.js', encoding='utf-8').read(); s = io.open('tools/human_part.js', encoding='utf-8').read()
io.open('parts/human.js', 'w', encoding='utf-8', newline='\n').write("// =====================================================================================\n// parts/human.js — 인간: 실제 사람의 앞·뒤 사진으로 만든 입체 모형 (tools/human_photo.py + tools/human_part.js → tools/human_pack.py 로 생성)\n// =====================================================================================\n(() => {\n  'use strict';\n" + a + s + "})();\n")
