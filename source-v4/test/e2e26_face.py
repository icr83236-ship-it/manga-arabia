# صور كاميرا الاختبار e2e26 (تُنشأ في /tmp/e26). وجوه محلية للاختبار فقط ولا تُنشر.
# تحتاج: /tmp/facetest/face_sym.png + face_a640.png + face_left.png ، و /tmp/faceapi/ext/package/demo/sample3.jpg
import os, shutil
from PIL import Image, ImageDraw, ImageFilter, ImageOps

D = '/tmp/e26'
os.makedirs(D, exist_ok=True)
T = '/tmp/facetest/'
for name, src in (('front', 'face_sym.png'), ('right', 'face_left.png'), ('left', 'face_a640.png')):
    shutil.copy(T + src, f'{D}/{name}.png')

# فم مفتوح: نُنزل الذقن والشفة السفلى تدريجياً ونرسم الفم
im = Image.open(T + 'face_sym.png').convert('RGB')
o = im.copy(); src = im.load(); dst = o.load()
for x in range(240, 456):
    d = int(66 * max(0, 1 - ((x - 347) / 66.0) ** 2))
    if d <= 0:
        continue
    for y in range(246, 440):
        k = 1.0 if y < 300 else max(0, (440 - y) / 140.0)
        sy = y - int(d * k)
        if sy >= 246:
            dst[x, y] = src[x, sy]
    for y in range(246, 246 + d):
        dst[x, y] = (40, 10, 14)
o = o.filter(ImageFilter.SMOOTH)
dr = ImageDraw.Draw(o)
for x in range(326, 370, 11):
    dr.rectangle([x, 247, x + 9, 255], fill=(225, 218, 210))
o.save(D + '/mouth.png')

# شخص آخر بوجه مستقيم
s = Image.open('/tmp/faceapi/ext/package/demo/sample3.jpg').convert('RGB'); W, H = s.size
crop = s.crop((int(W * 0.22), int(H * 0.14), int(W * 0.48), int(H * 0.47))).resize((499, 445))
half = crop.crop((248, 0, 499, 445)); sw = half.size[0]
face = Image.new('RGB', (2 * sw, 445)); face.paste(ImageOps.mirror(half), (0, 0)); face.paste(half, (sw, 0))
face.thumbnail((640, 480))
c = Image.new('RGB', (640, 480), (34, 34, 34)); c.paste(face, ((640 - face.size[0]) // 2, (480 - face.size[1]) // 2))
c.save(D + '/other.png')
