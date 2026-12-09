# 사용: python tools/inject.py <이름>   →  parts/<이름>.js 를 tools/base.html 에 끼워 tools/test_<이름>.html 을 만든다
import sys, io
n = sys.argv[1]
s = io.open('tools/base.html', encoding='utf-8').read()
js = io.open('parts/%s.js' % n, encoding='utf-8').read()
assert '/*__PARTS__*/' in s
io.open('tools/test_%s.html' % n, 'w', encoding='utf-8').write(s.replace('/*__PARTS__*/', js))
print('ok tools/test_%s.html' % n)
