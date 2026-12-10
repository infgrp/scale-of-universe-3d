# src.html(틀) + parts/*.js(모형) → index.html(배포용 단일 파일)
# 사용: python tools/build.py
import io, os
order = ['quantum', 'micro', 'macro', 'human', 'cosmic']
s = io.open('src.html', encoding='utf-8').read()
assert s.count('/*__PARTS__*/') == 1
js = '\n\n'.join(io.open('parts/%s.js' % n, encoding='utf-8').read() for n in order if os.path.exists('parts/%s.js' % n))
io.open('index.html', 'w', encoding='utf-8', newline='\n').write(s.replace('/*__PARTS__*/', js))
print('built index.html', len(js) // 1024, 'KB of models from', [n for n in order if os.path.exists('parts/%s.js' % n)])
