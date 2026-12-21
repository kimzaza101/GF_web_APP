const C = { bg:'#FFF8F7',ink:'#33272E',red:'#A6243C',muted:'#786771',pale:'#F2E2E7',white:'#FFFFFF',green:'#256B57' };
const ROOT='D:/GF_web_APP/';
const base='D:/GF_web_APP/artifacts/presentation-20261025/';
const content=JSON.parse(await fs.readFile(base+'build/deck-content.json','utf8'));
await fs.mkdir(base+'build/previews',{recursive:true});
await fs.mkdir(base+'output',{recursive:true});
await artifactSession.run(async ({presentation,session})=>{
  presentation.theme.defaultFont='Tahoma';
  for(const old of [...presentation.slides.items]) old.delete();
  function text(s,txt,x,y,w,h,size=28,color=C.ink,bold=false,align='left'){
    const e=s.shapes.add({geometry:'textbox',name:txt.slice(0,38),position:{left:x,top:y,width:w,height:h},fill:'none',line:{fill:'none',width:0}});
    e.text=txt;
    e.text.style={fontSize:size,typeface:'Tahoma',color,bold,verticalAlignment:'top',alignment:align,insets:0,autoFit:'none',wrap:'square'};
    return e;
  }
  function add(i,title=content.slides[i].title,dark=false){
    const s=presentation.slides.add(); s.setViewportSize(1280,720); s.background.fill=dark?C.red:C.bg;
    const d=content.slides[i];
    s.speakerNotes.text='สไลด์ '+(i+1)+' | '+d.title+'\nเวลาพูดโดยประมาณ '+d.seconds+' วินาที\n\nภาพ/การกระทำ: '+d.cue+'\n\nสคริปต์พูด\n'+d.script+(d.recording?'\n\nคำแนะนำสำหรับการอัด\n'+d.recording:'')+'\n\nแหล่งข้อมูล\n'+d.sources.join('\n');
    if(i!==0 && i!==10) text(s,title,64,46,1152,96,43,dark?C.white:C.ink,true);
    text(s,String(i+1).padStart(2,'0'),1165,671,52,30,17,dark?'#F6DCE3':C.muted,false,'right');
    return s;
  }
  async function img(s,path,x,y,w,h,alt,crop){
    return s.images.add({path:ROOT+path,alt,fit:'contain',position:{left:x,top:y,width:w,height:h},...(crop?{crop}:{})});
  }
  function point(s,n,head,body,y,x=64,w=730){
    text(s,n,x,y,65,52,36,C.red,true);
    text(s,head,x+86,y,w-86,52,30,C.ink,true);
    text(s,body,x+86,y+55,w-86,72,25,C.muted);
  }
  {
    const s=add(0);
    text(s,'โครงงานย่อย',64,103,720,44,26,C.muted);
    text(s,'ARIA × Sparks',64,182,810,96,69,C.red,true);
    text(s,'AI Personal Secretary',64,285,760,65,40,C.ink);
    text(s,'ระบบผู้ช่วยส่วนตัว AI\nสำหรับจัดการงานและปฏิทิน',64,382,755,132,35,C.ink);
    text(s,'25 ตุลาคม 2026',64,620,660,34,22,C.muted);
    await img(s,'docs/evidence/UI-V4/20261022/calendar-query/chat-ready.png',930,76,265,580,'หน้าจอแชต ARIA และตัวละคร Sparks บน Android');
  }
  {
    const s=add(1);
    text(s,'ปัญหาที่ต้องการแก้',64,185,520,58,32,C.red,true);
    text(s,'งานและนัดหมายกระจายหลายที่\n\nต้องสลับแอปเพื่อดูรายละเอียด\n\nอยากถามข้อมูลด้วยภาษาที่ใช้ทุกวัน',64,276,550,270,29,C.ink);
    text(s,'เป้าหมาย',720,185,490,58,32,C.red,true);
    text(s,'รวมงาน ปฏิทิน และบันทึก\nให้ผู้ช่วยตอบจากข้อมูลของผู้ใช้\nเก็บข้อมูลหลักไว้บน PC ส่วนตัว',720,276,490,230,29,C.ink);
    text(s,'แนวคิดของโครงงาน',720,592,490,40,23,C.muted);
  }
  {
    const s=add(2);
    const rows=[['งาน','เพิ่มรายการ กำหนดวัน และติดตามสถานะ'],['ปฏิทิน','ดูนัดหมายและวันหยุดจากปฏิทินที่อ่านได้'],['บันทึก','เก็บข้อมูลและรายละเอียดส่วนตัว'],['ผู้ช่วย AI','พิมพ์ภาษาไทย รับข้อความและเสียงตอบกลับ']];
    rows.forEach((r,i)=>{text(s,r[0],64,176+i*105,240,53,33,C.red,true);text(s,r[1],365,180+i*105,845,70,29,C.ink);});
    text(s,'มีตัวละคร Live2D ประกอบการสนทนา และใช้ข้อความเป็นคำสั่งในรอบนี้',64,624,1110,40,23,C.muted);
  }
  {
    const s=add(3);
    function box(label,x,y,w,h,red=false){const b=s.shapes.add({geometry:'rect',name:label,position:{left:x,top:y,width:w,height:h},fill:red?C.red:C.pale,line:{fill:red?C.red:'#D3BAC4',width:1}});b.text=label;b.text.style={fontSize:25,typeface:'Tahoma',bold:true,color:red?C.white:C.ink,alignment:'center',verticalAlignment:'middle',insets:9};return b;}
    function link(a,b,from,to){s.shapes.connect(a,b,{kind:'straight',fromSide:from,toSide:to,line:{fill:'#B38B9C',width:2},tail:{type:'arrow',width:'med',length:'med'}});}
    text(s,'อุปกรณ์ผู้ใช้',64,148,255,36,22,C.muted);
    text(s,'บริการบน Cloud',380,148,280,36,22,C.muted);
    text(s,'คอมพิวเตอร์ส่วนตัว',760,148,460,36,22,C.red,true);
    const client=box('Web / Android\nAngular + Ionic\nCapacitor',64,205,255,116);
    const cloud=box('Vercel\nSupabase Auth\nคิวข้อมูลเข้ารหัส',380,205,280,116);
    const worker=box('PC Worker\nรับส่งงาน',760,205,205,116);
    const sys=box('NestJS System\nตรวจสิทธิ์ / บันทึก',760,386,205,103,true);
    const db=box('SQLCipher\nSQLite',1030,386,200,103);
    const gw=box('Node Gateway\nประสานงาน AI',460,386,235,103);
    const llm=box('Ollama\nโมเดลภาษา',460,556,235,79);
    const tts=box('TTS\nสร้างเสียง',760,556,205,79);
    link(client,cloud,'right','left'); link(worker,cloud,'left','right');link(worker,sys,'bottom','top');link(sys,db,'right','left');link(sys,gw,'left','right');link(gw,llm,'bottom','top');
    s.shapes.connect(gw,tts,{kind:'elbow',fromSide:'bottom',toSide:'top',line:{fill:'#B38B9C',width:2},tail:{type:'arrow',width:'med',length:'med'}});
    text(s,'HTTPS',322,244,58,30,13,C.muted);
    text(s,'PC เชื่อมต่อออก',675,337,320,33,19,C.muted);
    text(s,'ช่องทางรับส่งเข้ารหัส\n\nข้อมูลหลักอยู่ที่ PC\n\nบริการ AI อยู่ภายในเครื่อง',64,400,350,220,25,C.ink);
    text(s,'คำขอและผลลัพธ์ใช้เส้นทางเดียวกัน',64,664,950,32,20,C.muted);
  }
  {
    const s=add(4);
    point(s,'01','รับข้อความ','ตรวจบัญชีและอุปกรณ์ที่จับคู่แล้ว',178,64,720);
    point(s,'02','แยกประเภทคำขอ','อ่านข้อมูล หรือเสนอการเปลี่ยนรายการ',322,64,720);
    point(s,'03','System ตรวจสิทธิ์','อ่านหรือบันทึกเฉพาะข้อมูลที่อนุญาต',466,64,720);
    text(s,'04',850,178,90,60,46,C.red,true);
    text(s,'ตอบกลับผู้ใช้',850,251,350,60,34,C.ink,true);
    text(s,'ข้อความ\nเสียงและตัวละครเมื่อพร้อม',850,338,350,120,28,C.ink);
    text(s,'คำสั่ง AI ที่เปลี่ยนข้อมูล\nต้องให้ผู้ใช้ยืนยันก่อนบันทึก',850,512,350,110,25,C.red,true);
  }
  {
    const s=add(5);
    const pics=[['docs/evidence/UI-V4/20261021/mobile-read-cache/native-home-online.png','หน้าแรก'],['docs/evidence/UI-V4/20261021/mobile-read-cache/native-calendar-online.png','ปฏิทิน'],['docs/evidence/UI-V4/20261021/mobile-read-cache/native-notes-online.png','บันทึก']];
    for(let i=0;i<pics.length;i++){await img(s,pics[i][0],140+i*366,157,235,514,pics[i][1]+'จากแอป Android จริง');text(s,pics[i][1],140+i*366,126,235,30,22,C.red,true,'center');}
  }
  {
    const s=add(6);
    point(s,'01','เพิ่มรายการใหม่','“เตรียมสไลด์นำเสนอโครงงาน”',184,64,790);
    point(s,'02','กำหนดวันและบันทึก','ตรวจว่ารายการปรากฏในหน้ารวม',329,64,790);
    point(s,'03','เปลี่ยนสถานะเป็นเสร็จสิ้น','กลับหน้าแรกเพื่อตรวจยอดสรุป',474,64,790);
    await img(s,'docs/evidence/UI-V4/20261021/mobile-read-cache/native-tasks-online.png',931,157,235,514,'หน้ารายการงานบน Android สำหรับประกอบการสาธิต');
    text(s,'ช่วงนี้สลับไปสาธิตในแอป',64,646,800,36,23,C.red,true);
  }
  {
    const s=add(7);
    text(s,'คำถามตัวอย่าง',64,189,775,49,30,C.red,true);
    text(s,'“สัปดาห์นี้มีวันหยุดอะไรมั้ย”',64,260,800,80,36,C.ink,true);
    text(s,'เปิดปฏิทินเพื่อตรวจช่วงวัน แล้วส่งคำถาม\nเทียบคำตอบกับข้อมูลที่มือถืออ่านได้',64,377,800,120,28,C.ink);
    text(s,'ผลตัวอย่าง: 23 ต.ค. วันปิยมหาราช',64,520,815,50,31,C.red,true);
    text(s,'ตัวอย่างจากมือถือจริง วันที่ 22 ตุลาคม 2026\nช่วงสัปดาห์ 19–25 ตุลาคม 2026',64,588,790,70,22,C.muted);
    await img(s,'docs/evidence/UI-V4/20261022/calendar-query/holiday-answer-final.png',931,157,235,514,'ผลทดสอบบนมือถือ 22 ตุลาคม 2026 แสดงวันปิยมหาราช 23 ตุลาคม และสถานะประมวลผลเสร็จแล้ว');
  }
  {
    const s=add(8);
    text(s,'307 / 307',64,184,650,108,82,C.red,true);
    text(s,'ผลตรวจของส่วน Calendar Query ผ่าน',64,315,730,63,32,C.ink,true);
    text(s,'Focused 152 รายการ และ Gateway 155 รายการ\nหลักฐานวันที่ 22 ตุลาคม 2026',64,402,730,93,25,C.muted);
    text(s,'ผลบนมือถือจริง',881,188,330,52,29,C.red,true);
    text(s,'ถามวันหยุดผ่านแชต\nและได้รับผลจากปฏิทิน',881,263,330,130,27,C.ink);
    text(s,'อ่านข้อมูลเดิมจากแคชได้\nเมื่อบริการ PC ไม่พร้อม',881,458,330,115,27,C.ink);
    text(s,'ผลเฉพาะส่วนตามหลักฐานเดิม ยังมีการตรวจทั้งระบบที่ต้องทำต่อ',64,613,1110,45,23,C.muted);
  }
  {
    const s=add(9);
    text(s,'ข้อจำกัดปัจจุบัน',64,180,540,60,32,C.red,true);
    text(s,'AI และการบันทึกยังต้องใช้ PC\n\nเวลาตอบกลับยังแปรผัน\n\nวันหยุดขึ้นกับแหล่งปฏิทินที่อ่านได้',64,277,550,300,28,C.ink);
    text(s,'งานที่ทำต่อ',720,180,490,60,32,C.red,true);
    text(s,'ตรวจการเชื่อมต่อกลับและกู้คืนข้อมูล\n\nปรับเวลาตอบกลับของระบบ\n\nเพิ่มการทดสอบการใช้งานต่อเนื่อง',720,277,490,300,28,C.ink);
    text(s,'การรับคำสั่งด้วยเสียง (STT) อยู่นอกขอบเขตรอบนี้',64,626,1110,42,23,C.muted);
  }
  {
    const s=add(10,undefined,true);
    text(s,'ARIA × Sparks',64,113,1100,82,58,C.white,true);
    text(s,'ผู้ช่วยส่วนตัว\nที่เชื่อมกับข้อมูลของผู้ใช้',64,256,1145,190,57,C.white,true);
    text(s,'จัดการงานและปฏิทินผ่านแอปและการสนทนาภาษาไทย\nSystem ควบคุมสิทธิ์ และ PC เก็บข้อมูลหลัก',64,506,1100,104,29,'#F8E3E9');
  }
  nodeRepl.write({slides:presentation.slides.items.map(s=>s.id),count:presentation.slides.items.length});
  const cover=await presentation.render({slide:0,scale:1});
  await fs.writeFile(base+'build/previews/slide-01.png',new Uint8Array(await cover.arrayBuffer()));
  nodeRepl.write(await presentation.inspect({select:'$.slides[*]',include:['id','index','elements.text','notes.text'],fileName:'content.ndjson'}));
},{artifactType:'presentation'});
