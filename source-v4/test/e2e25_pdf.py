# ملفات PDF تجريبية لاختبار e2e25 (تُنشأ في /tmp/e25)
import os
from reportlab.pdfgen import canvas
from pypdf import PdfReader, PdfWriter

D = '/tmp/e25'
os.makedirs(D, exist_ok=True)

def page(c, w, h, n):
    c.setFillColorRGB((n * 40 % 255) / 255, 0.6, 1 - (n * 30 % 255) / 255)
    c.rect(30, 30, w - 60, h - 60, fill=1, stroke=0)
    c.setFillColorRGB(0, 0, 0)
    c.setFont('Helvetica-Bold', 120)
    c.drawCentredString(w / 2, h / 2, str(n))
    c.circle(80 + (n * 97) % (w - 160), 100 + (n * 173) % (h - 200), 40, fill=1)

def numbered(path, pages):
    c = canvas.Canvas(path, pagesize=(600, 900))
    for n in range(1, pages + 1):
        page(c, 600, 900, n)
        c.showPage()
    c.save()

# 6 صفحات بفهرس فصلين
numbered(D + '/raw.pdf', 6)
w = PdfWriter()
w.append(PdfReader(D + '/raw.pdf'))
w.add_outline_item('الفصل الأول: البداية', 0)
w.add_outline_item('الفصل الثاني: العاصفة', 3)
w.write(D + '/story.pdf')
# 10 صفحات بلا فهرس
numbered(D + '/plain.pdf', 10)
# صفحة واحدة طويلة جداً: 8 رسومات بينها فراغات بيضاء، وذيل أبيض
H = 8 * 1200 + 7 * 120 + 600
c = canvas.Canvas(D + '/long.pdf', pagesize=(600, H))
y = H
for i in range(8):
    y -= 1200
    c.setLineWidth(6)
    c.setFillColorRGB(0.2 + i * 0.08, 0.45, 0.8)
    c.rect(20, y, 560, 1200, fill=1, stroke=1)
    c.setFillColorRGB(0, 0, 0)
    c.setFont('Helvetica-Bold', 90)
    c.drawCentredString(300, y + 600, 'P%d' % (i + 1))
    y -= 120
c.save()
print('ok')
