from pathlib import Path
from PIL import Image, ImageOps, ImageDraw, ImageFont
import json, hashlib, html, zipfile
from datetime import datetime, timezone

root = Path(__file__).resolve().parent
shots = []
for name in ('app-captures.json', 'web-captures.json'):
    p = root / name
    if p.exists():
        shots.extend(json.loads(p.read_text(encoding='utf-8-sig')))
shots.sort(key=lambda s: (s['platform'], s['file']))
for shot in shots:
    p = root / shot['file']
    with Image.open(p) as im:
        im.verify()
    with Image.open(p) as im:
        shot['width'], shot['height'] = im.size
    shot['bytes'] = p.stat().st_size
    shot['sha256'] = hashlib.sha256(p.read_bytes()).hexdigest()

primary = ['/home', '/chat', '/tasks', '/calendar', '/notes', '/memory', '/files', '/settings']
all_routes = primary + ['/debug/live2d', '/login', '/forgot-password', '/register', '/reset-password', '/auth/callback']
app_routes = {s['route'] for s in shots if s['platform'] == 'app'}
web_routes = {s['route'] for s in shots if s['platform'] == 'web'}
coverage = []
for route in all_routes:
    coverage.append({'route': route, 'app': 'captured' if route in app_routes else 'not-captured', 'web': 'captured' if route in web_routes else 'not-captured'})
web_note = 'Browser use ยังถูกปิดกั้นโดย Work settings; ยังไม่มีภาพเว็บจากรอบนี้' if not web_routes else 'ภาพเว็บมาจากเว็บไซต์จริงตามรายการและสถานะใน manifest.json'
manifest = {'purpose': 'UX/UI redesign visual reference', 'sourceWorkspace': 'D:/GF_web_APP', 'site': 'https://gf-web-app-secretary.vercel.app', 'app': 'GF_Release_QA / signed E160 release', 'recordedAt': datetime.now(timezone.utc).isoformat(), 'primaryRoutes': primary, 'coverage': coverage, 'notes': [web_note, 'ภาพแอปเก็บผ่านหน้าต่าง emulator ต้นฉบับ 390×895 รวมกรอบหน้าต่างและ navigation ของ Android', 'หน้า Login/Forgot password/Register ต้องอยู่ในสถานะออกจากระบบ; ชุดแอปนี้รักษา session ที่ใช้งานอยู่', 'Register ถูกปิดใน Production config; Reset password ต้องมี authenticated session; Auth callback เป็นหน้าสถานะชั่วคราว', 'แบบฟอร์มเพิ่มและแก้ไขถูกเปิดเพื่อถ่ายภาพแล้วปิด ไม่มีการส่งหรือบันทึกข้อมูล', 'Settings มีสถานะ error ของ tombstone และ debug Live2D ไม่มีตัวละครปรากฏในภาพ; เก็บตามที่แอปแสดงจริง ไม่ได้แก้ระบบในรอบนี้'], 'screenshots': shots}
(root / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

route_names = {'/home': 'หน้าแรก', '/chat': 'แชต', '/tasks': 'งาน', '/calendar': 'ปฏิทิน', '/notes': 'บันทึก', '/memory': 'ความจำ', '/files': 'ไฟล์', '/settings': 'ตั้งค่า', '/debug/live2d': 'ทดสอบ Live2D', '/login': 'เข้าสู่ระบบ', '/forgot-password': 'ลืมรหัสผ่าน', '/register': 'สมัครสมาชิก', '/reset-password': 'ตั้งรหัสผ่านใหม่', '/auth/callback': 'สถานะยืนยันตัวตน'}
cards = []
for i, shot in enumerate(shots):
    label = html.escape(shot['label'])
    filename = html.escape(shot['file'])
    cards.append(f'<article data-platform="{shot["platform"]}"><a class="shot" href="{filename}" target="_blank"><img src="{filename}" alt="{label}" loading="lazy"></a><div class="caption"><small>{shot["platform"].upper()} · {html.escape(shot["route"])}</small><h3>{label}</h3><a href="{filename}" download>บันทึกภาพต้นฉบับ · {shot["width"]}×{shot["height"]}</a></div></article>')
rows = ''.join(f'<tr><th>{html.escape(route_names[c["route"]])}<code>{c["route"]}</code></th><td>{"เก็บแล้ว" if c["app"] == "captured" else "ยังไม่เก็บ"}</td><td>{"เก็บแล้ว" if c["web"] == "captured" else "ยังไม่เก็บ"}</td></tr>' for c in coverage)
page = '''<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>AI Personal Secretary — UX/UI screenshots</title><style>
*{box-sizing:border-box}body{margin:0;background:#f1f3f4;color:#182329;font-family:Tahoma,Arial,sans-serif;line-height:1.6}header,main{max-width:1440px;margin:auto;padding:28px}header{padding-bottom:12px}h1{font-size:30px;margin:0 0 12px}p{max-width:1000px}nav{display:flex;gap:8px;flex-wrap:wrap;margin:20px 0}button,a{font:inherit}button{padding:8px 18px;border:1px solid #9da9af;border-radius:6px;background:white;cursor:pointer}button.active{background:#20363d;color:white}a{color:#146877}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:24px;align-items:start}article{background:#fff;border:1px solid #d1d9dc;border-radius:8px;overflow:hidden}.shot{display:block;background:#d9dfe2;padding:14px;text-align:center}.shot img{display:block;max-width:100%;height:540px;width:100%;object-fit:contain;object-position:top}.caption{padding:16px}h3{font-size:16px;margin:6px 0 12px}small,code{color:#54646b}code{display:block;font-size:12px}table{border-collapse:collapse;width:100%;margin:16px 0 32px;background:white}td,th{border:1px solid #d1d9dc;padding:10px;text-align:left}details{margin:20px 0}summary{cursor:pointer;font-weight:bold}.note{background:#fff8dc;padding:14px 18px;border-left:4px solid #aa8927}footer{padding:30px 0;font-size:13px;color:#52636c}@media(max-width:600px){header,main{padding:18px}.grid{grid-template-columns:1fr}.shot img{height:auto;max-height:780px}}
</style><header><h1>AI Personal Secretary</h1><p>ภาพหน้าจอปัจจุบันสำหรับออกแบบ UX/UI ใหม่ · แยกตามแพลตฟอร์ม หน้า และแบบฟอร์ม</p>'''
page += f'<p><strong>{len(shots)} ภาพ</strong> · แอป {sum(s["platform"] == "app" for s in shots)} · เว็บ {sum(s["platform"] == "web" for s in shots)}</p><p class="note">{html.escape(web_note)}</p><details><summary>สารบัญหน้าและสถานะการเก็บภาพ</summary><table><tr><th>หน้า</th><th>แอป</th><th>เว็บ</th></tr>{rows}</table><p>ภาพเป็นหน้าจอจริงขณะเก็บ แบบฟอร์มถูกเปิดแล้วปิดโดยไม่บันทึกข้อมูล รายการ Auth ยังไม่เก็บในแอปเพื่อรักษา session เดิม</p></details><nav><button class="active" data-filter="all">ทั้งหมด</button><button data-filter="app">แอป Android</button><button data-filter="web">เว็บ</button><a href="manifest.json">รายการไฟล์ / SHA-256</a></nav></header><main><section class="grid">'+''.join(cards)+'</section><footer>คลิกภาพเพื่อเปิดต้นฉบับ · เปิดไฟล์นี้ได้จากเครื่องโดยไม่ต้องมี server · โฟลเดอร์ app/ และ web/ ใช้ชื่อหน้าตรงกับสารบัญ</footer></main>'
page += '''<script>document.querySelectorAll('[data-filter]').forEach(button=>button.addEventListener('click',()=>{document.querySelectorAll('[data-filter]').forEach(b=>b.classList.toggle('active',b===button));document.querySelectorAll('[data-platform]').forEach(card=>{card.hidden=button.dataset.filter!=='all'&&card.dataset.platform!==button.dataset.filter;});}));</script></html>'''
(root / 'index.html').write_text(page, encoding='utf-8')

readme = '# ภาพอ้างอิง UX/UI — AI Personal Secretary\n\nเปิด `index.html` เพื่อดูภาพทั้งหมดและกรองตามแอป/เว็บ คลิกภาพเพื่อเปิดต้นฉบับ\n\n'
readme += f'เก็บแล้ว {len(shots)} ภาพ: แอป {sum(s["platform"] == "app" for s in shots)}, เว็บ {sum(s["platform"] == "web" for s in shots)}. {web_note}\n\n'
readme += '| หน้า | Route | แอป | เว็บ |\n| --- | --- | --- | --- |\n'
for c in coverage:
    readme += f'| {route_names[c["route"]]} | `{c["route"]}` | {c["app"]} | {c["web"]} |\n'
readme += '\nภาพแอปครอบคลุมหน้าหลัก 8 แท็บ, แบบฟอร์มสร้าง/แก้ไขงาน นัดหมาย บันทึก, หน้า Memory, Files, Settings ส่วนต่าง ๆ, หน้าทดสอบ Live2D และสถานะแชตแบบข้อความ/ตัวละคร/ข้อเสนอ/การ์ดยืนยัน\n\n'
readme += '\n'.join('- ' + note for note in manifest['notes']) + '\n\n## ไฟล์ภาพ\n\n'
readme += '\n'.join(f'- [{s["label"]}]({s["file"]}) — `{s["file"]}` ({s["width"]}×{s["height"]})' for s in shots) + '\n'
(root / 'README_TH.md').write_text(readme, encoding='utf-8')

font_path = Path('C:/Windows/Fonts/tahoma.ttf')
font = ImageFont.truetype(str(font_path), 18)
small = ImageFont.truetype(str(font_path), 14)
overview_names = ['01-home.jpg', '02-chat-with-character.jpg', '03-tasks-list.jpg', '04-calendar-month.jpg', '05-notes-list.jpg', '06-memory-top.jpg', '07-files.jpg', '08-settings-profile.jpg']
overview = [s for name in overview_names for s in shots if s['platform']=='app' and Path(s['file']).name==name]
if overview:
    width, cell_w, cell_h, margin, top = 1280, 290, 730, 24, 100
    sheet = Image.new('RGB', (width, top + 2*cell_h + margin), '#eef1f2')
    draw = ImageDraw.Draw(sheet)
    draw.text((margin, 25), 'AI Personal Secretary — Android / 8 main pages', font=ImageFont.truetype(str(font_path), 28), fill='#182329')
    draw.text((margin, 67), 'Original captures in app/ · overview only', font=small, fill='#52636c')
    for i, shot in enumerate(overview):
        x = margin + (i % 4)*(cell_w+24)
        y = top + (i // 4)*cell_h
        with Image.open(root/shot['file']) as im:
            thumb = ImageOps.contain(im.convert('RGB'), (cell_w, 665), Image.Resampling.LANCZOS)
            sheet.paste(thumb, (x+(cell_w-thumb.width)//2, y))
        draw.text((x, y+676), route_names[shot['route']], font=font, fill='#182329')
        draw.text((x, y+705), shot['route'], font=small, fill='#52636c')
    sheet.save(root/'app-overview.png')

zip_path = root.parent / (root.name + '.zip')
with zipfile.ZipFile(zip_path, 'w', compression=zipfile.ZIP_DEFLATED) as z:
    for p in sorted(root.rglob('*')):
        if p.is_file() and p.suffix not in ('.py', '.pyc'):
            z.write(p, Path(root.name)/p.relative_to(root))
with zipfile.ZipFile(zip_path) as z:
    assert z.testzip() is None
print(json.dumps({'images':len(shots),'appRoutes':len(app_routes),'webRoutes':len(web_routes),'gallery':str(root/'index.html'),'zip':str(zip_path),'zipBytes':zip_path.stat().st_size},ensure_ascii=False))
