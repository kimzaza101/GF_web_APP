import json
import re
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree as ET
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from pypdf import PdfReader

base = Path(__file__).resolve().parent.parent
out = base / 'output'
data = json.loads((base / 'build/deck-content.json').read_text(encoding='utf-8'))
pdf = out / 'ARIA_Project_Presentation_TH.pdf'
page_width, page_height = 960, 540
c = canvas.Canvas(str(pdf), pagesize=(page_width, page_height))
c.setTitle('ARIA x Sparks - Project Presentation (Thai)')
c.setAuthor('AI Personal Secretary Project')
c.setSubject('Project introduction, architecture, demonstrations and results')
for i in range(1, 12):
    image_path = base / 'build/previews' / f'slide-{i:02d}.png'
    assert image_path.exists() and image_path.stat().st_size > 5000
    c.drawImage(ImageReader(str(image_path)), 0, 0, width=page_width, height=page_height)
    c.showPage()
c.save()

ns = {'a':'http://schemas.openxmlformats.org/drawingml/2006/main'}
pptx = out / 'ARIA_Project_Presentation_TH.pptx'
with ZipFile(pptx) as z:
    assert z.testzip() is None
    slides = [n for n in z.namelist() if re.fullmatch(r'ppt/slides/slide[0-9]+.xml', n)]
    notes = [n for n in z.namelist() if re.fullmatch(r'ppt/notesSlides/notesSlide[0-9]+.xml', n)]
    media = [n for n in z.namelist() if n.startswith('ppt/media/')]
    assert len(slides) == 11 and len(notes) == 11 and len(media) == 6
    for i, d in enumerate(data['slides'], 1):
        note = ET.fromstring(z.read(f'ppt/notesSlides/notesSlide{i}.xml'))
        text = ''.join(n.text or '' for n in note.findall('.//a:t', ns))
        assert d['script'] in text, f'Script mismatch on slide {i}'
        assert d['cue'] in text, f'Cue missing on slide {i}'
        assert str(d['seconds']) in text
    joined = ''.join(z.read(n).decode('utf-8') for n in slides)
    for token in ['307 / 307', 'Supabase Auth', 'NestJS System', 'SQLCipher', 'สาธิตที่ 1', 'สาธิตที่ 2']:
        assert token in joined, token

reader = PdfReader(pdf)
assert len(reader.pages) == 11
assert all(float(p.mediabox.width) == 960 and float(p.mediabox.height) == 540 for p in reader.pages)
script = (out / 'ARIA_Presentation_Script_TH.md').read_text(encoding='utf-8-sig')
assert script.count('## สไลด์ ') == 11 and '7:00' in script
assert sum(d['seconds'] for d in data['slides']) == 420
report = {
    'slides':len(slides), 'speaker_notes_with_matching_full_script':len(notes),
    'embedded_screenshots':len(media), 'pdf_pages':len(reader.pages),
    'pdf_dimensions_points':[960,540], 'planned_duration_seconds':420,
    'pdf_type':'Rasterized from visually reviewed Artifact Session slide previews',
    'evidence_basis':'Master Plan 2.78 and dated 21-22 October reports; no fresh runtime tests',
    'outputs':{f.name:f.stat().st_size for f in out.iterdir() if f.is_file()},
}
(base / 'build/delivery-checks.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(report, ensure_ascii=True))
