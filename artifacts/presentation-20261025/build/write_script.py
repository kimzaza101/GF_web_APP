import json
from pathlib import Path

base = Path(__file__).resolve().parent.parent
data = json.loads((base / 'build/deck-content.json').read_text(encoding='utf-8'))

def stamp(n):
    return f'{n // 60}:{n % 60:02d}'

parts = [
    '# สคริปต์นำเสนอ ARIA × Sparks',
    '',
    'โครงงานย่อย: ระบบผู้ช่วยส่วนตัว AI สำหรับจัดการงานและปฏิทิน',
    '',
    'ความยาวเป้าหมายประมาณ 7 นาที รวมการสาธิตจริง 2 ช่วง',
    'วันที่จัดทำ: 25 ตุลาคม 2026',
    '',
    '## วิธีใช้',
    '',
    'เปิด PowerPoint แบบ Presenter View เพื่ออ่าน Notes ของแต่ละสไลด์ หรือใช้สคริปต์ฉบับนี้คู่กับ PDF',
    '',
    'ก่อนอัด ให้เปิดบริการ PC และแอปที่เข้าสู่ระบบและจับคู่แล้ว ทดลองเส้นทางเดโมหนึ่งรอบ เตรียมรายการงานใหม่ชื่อ “เตรียมสไลด์นำเสนอโครงงาน” และตรวจสิทธิ์อ่านปฏิทิน ใช้ข้อความจริงบนหน้าจอประกอบคำพูด',
    '',
    'ภาพหน้าจอที่ใช้เป็นหลักฐานในโครงการวันที่ 21–22 ตุลาคม 2026 ยังต้องอัดคลิปสาธิตใหม่ตามขั้นตอน ช่วงคำถาม “สัปดาห์นี้” ต้องเทียบกับวันที่อัดจริง หากใช้ภาพเดิม ให้บอกว่าเป็นผลทดสอบย้อนหลัง',
    '',
    '## ลำดับและเวลา',
    '',
    '| สไลด์ | เวลา | เนื้อหา |',
    '| --- | --- | --- |',
]
now = 0
for i, d in enumerate(data['slides'], 1):
    parts.append(f"| {i} | {stamp(now)}–{stamp(now+d['seconds'])} | {d['title']} |")
    now += d['seconds']
parts += ['', 'เวลาเป็นแนวทางสำหรับการซ้อม ปรับตามเวลาตอบของระบบได้', '']
now = 0
for i, d in enumerate(data['slides'], 1):
    parts += [
        f"## สไลด์ {i}: {d['title']}", '',
        f"เวลา {stamp(now)}–{stamp(now+d['seconds'])}", '',
        '**ภาพ/การกระทำ:** ' + d['cue'], '',
        '**บทพูด**', '', d['script'], '',
    ]
    if d.get('recording'):
        parts += ['**จังหวะสาธิตและข้อควรตรวจ:** ' + d['recording'], '']
    now += d['seconds']
parts += [
    '## ตรวจว่าคลิปครบตามโจทย์', '',
    '- ชื่อโครงงานย่อย: สไลด์ 1',
    '- อธิบายว่าทำอะไร: สไลด์ 2–3',
    '- สถาปัตยกรรมของระบบ: สไลด์ 4–5',
    '- สาธิตการใช้งานจริง: สไลด์ 6–8',
    '- ผลลัพธ์ที่ได้และข้อจำกัด: สไลด์ 9–11', '',
    '## แหล่งข้อมูลของเนื้อหา', '',
    'อ้างอิงสถานะจาก AI_Secretary_Master_Plan_Latest_TH.md Revision 2.78 และ docs/agent-handoff.md วันที่ 22 ตุลาคม 2026 แผนภาพใช้ docs/adr/0010-vercel-supabase-pc-relay.md ส่วนตัวเลข 307 คือ Focused 152 กับ Gateway 155 จาก docs/evidence/UI-V4/20261022/calendar-query/report-th.md ไม่ใช่ผลรันทั้ง repository ใหม่ วันที่ 25 ตุลาคมนี้เป็นวันจัดทำสไลด์ ไม่ใช่วันที่ทดสอบระบบซ้ำ', '',
]
output = base / 'output/ARIA_Presentation_Script_TH.md'
output.write_text('\n'.join(parts), encoding='utf-8-sig')
print(json.dumps({'script': str(output), 'slides': len(data['slides']), 'seconds': now}, ensure_ascii=True))
