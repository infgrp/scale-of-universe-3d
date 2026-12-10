# 인간 사진(앞·뒤)의 흰 배경을 지우고 tools/human_photo.js (base64 WebP) 를 만든다.
# 원본: Wikimedia Commons "Clothed human male front.jpg" / "Clothed human male back.jpg" (Jhenderson777, CC BY-SA 4.0)
# 사용: python tools/human_photo.py <front.jpg> <back.jpg>
import sys, io, base64
from PIL import Image, ImageFilter
import numpy as np
from scipy import ndimage as ndi
out = {}
for name, path in (('front', sys.argv[1]), ('back', sys.argv[2])):
    im = Image.open(path).convert('RGB')
    im = im.resize((im.width * 2, im.height * 2), Image.LANCZOS)
    a = np.asarray(im).astype(np.int16)
    near_white = (255 - a).max(axis=2) < 34
    lab, n = ndi.label(near_white)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    sizes = ndi.sum(near_white, lab, range(1, n + 1))
    big = {i + 1 for i, s in enumerate(sizes) if s > 400}          # 다리 사이처럼 몸에 둘러싸인 흰 배경
    fg = ~np.isin(lab, list(border | big))
    fg = ndi.binary_opening(fg, iterations=1)
    lab2, n2 = ndi.label(fg); s2 = ndi.sum(fg, lab2, range(1, n2 + 1)); fg = lab2 == (1 + int(np.argmax(s2)))
    fg = ndi.binary_erosion(fg, iterations=2)
    alpha = Image.fromarray((fg * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.9))
    ys, xs = np.where(fg); x0, x1, y0, y1 = xs.min() - 3, xs.max() + 4, ys.min() - 3, ys.max() + 4
    idx = ndi.distance_transform_edt(~fg, return_distances=False, return_indices=True)
    rgb = np.asarray(im)[idx[0], idx[1]]                              # 투명한 곳을 가까운 몸 색으로 채워 흰 테를 없앤다
    res = Image.fromarray(np.dstack([rgb, np.asarray(alpha)])[y0:y1, x0:x1].astype(np.uint8), 'RGBA')
    buf = io.BytesIO(); res.save(buf, 'WEBP', quality=92, method=6); out[name] = buf.getvalue()
    print(name, res.size, len(buf.getvalue()))
js = "  // 인간 사진 (앞·뒤). 출처: Wikimedia Commons 'Clothed human male front/back.jpg', Jhenderson777, CC BY-SA 4.0. 배경을 지우고 2배로 키움\n  const HUMAN_PHOTO = {\n"
for k, b in out.items(): js += "    %s: 'data:image/webp;base64,%s',\n" % (k, base64.b64encode(b).decode())
open('tools/human_photo.js', 'w', encoding='utf-8', newline='\n').write(js + "  };\n")
