# ตรวจสอบบริการ Cloud Free Tier สำหรับระบบส่วนตัว 1 คน งบ 0 บาท

แผนระบบ: NestJS + Gateway บน Oracle VM, PostgreSQL + Storage บน Supabase, LLM บน Gemini API และสำรองข้อมูลไป Google Drive ทุกคืน

- วันที่ตรวจเอกสาร: **2 พฤศจิกายน 2026 (Asia/Bangkok)**
- วันที่จัดทำไฟล์: **3 พฤศจิกายน 2026** โดยนำผลตรวจจากวันที่ข้างต้นมาจัดเป็น Markdown ไม่ได้ตรวจเว็บใหม่ในวันที่จัดทำไฟล์
- ใช้เฉพาะเอกสารทางการของผู้ให้บริการและโครงการ rclone
- ไม่ได้เข้าสู่บัญชีหรือทดลองสร้างทรัพยากรจริง ข้อที่ขึ้นกับบัญชี เช่น capacity และโควตา Gemini จึงระบุว่า **ยังยืนยันไม่ได้** แทนการใช้ตัวเลขเก่ามาประมาณ

## 1. Oracle Cloud Always Free

| รายการ | ค่า | แหล่ง | วันที่ตรวจ |
|---|---|---|---|
| ARM Ampere A1 | `VM.Standard.A1.Flex`: **1,500 OCPU-hours + 9,000 GB-hours/เดือน** เทียบเท่า **2 OCPU + RAM 12 GB** ต่อเนื่องทั้งเดือนสำหรับ Always Free tenancy; แบ่งได้รวมสูงสุด 2 เครื่อง | [Always Free Resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) | 2026-11-02 |
| Disk | **200 GB รวม boot volume และ block volume ทั้งบัญชี** พร้อม volume backup ฟรีรวม 5 ชุด | [Block Volume](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm#blockvolume) | 2026-11-02 |
| Outbound transfer | ฟรี **10 TB/เดือน** | [Outbound Data Transfer](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) | 2026-11-02 |
| ความเร็วเครือข่าย A1 | **1 Gbps/OCPU** ตามสเปก shape; เครื่อง 2 OCPU จึงมีสเปก 2 Gbps ไม่ใช่การรับประกันความเร็วอินเทอร์เน็ตจริง | [Compute Shapes](https://docs.oracle.com/en-us/iaas/Content/Compute/References/computeshapes.htm) | 2026-11-02 |
| เรียกคืนเครื่อง idle | อาจเรียกคืนเมื่อช่วง **7 วัน** เข้าเงื่อนไขครบทั้งหมด: CPU ที่ percentile 95 ต่ำกว่า 20%, network utilization ต่ำกว่า 20%, และ memory utilization ต่ำกว่า 20% สำหรับ A1 | [Idle Compute Instances](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) | 2026-11-02 |
| บัตรเครดิต | **ต้องมีบัตรเพื่อยืนยันตัวตน**: รับเครดิตหรือเดบิตที่ทำงานแบบเครดิต ไม่รับ virtual/single-use/prepaid; อาจกันวงเงินชั่วคราว โดย FAQ ระบุว่าปกติธนาคารคืนภายใน 3–5 วัน | [Free Tier FAQ](https://www.oracle.com/cloud/free/faq/) | 2026-11-02 |
| Region ไทย | **ไม่พบประเทศไทยในรายชื่อ OCI public commercial regions ปัจจุบัน** | [Public Cloud Regions](https://www.oracle.com/cloud/public-cloud-regions/) | 2026-11-02 |
| Region สิงคโปร์และ capacity | มี `ap-singapore-1` และ `ap-singapore-2` เปิดให้บริการ แต่ **ยืนยัน A1 Always Free capacity ว่างไม่ได้จากข้อมูลสาธารณะ** ต้องตรวจตอนสร้าง VM ในบัญชีจริง; Oracle ระบุว่าอาจพบ `out of host capacity` | [Regions](https://docs.oracle.com/en-us/iaas/Content/General/Concepts/regions.htm), [Capacity guidance](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) | 2026-11-02 |
| ขอบเขตการใช้ฟรี/ความพร้อมใช้งาน | Always Free compute และ disk ต้องอยู่ใน **home region**; Free Tier **ไม่มี SLA** และบัญชีที่ idle ตั้งแต่ 30 วันอาจถูกพิจารณาว่าละทิ้ง | [Always Free Resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm), [FAQ](https://www.oracle.com/cloud/free/faq/) | 2026-11-02 |

## 2. Supabase Free

| รายการ | ค่า | แหล่ง | วันที่ตรวจ |
|---|---|---|---|
| Database | **500 MB/project**; ข้อมูลและ indexes ใช้พื้นที่นี้ร่วมกัน | [Pricing](https://supabase.com/pricing), [Database size](https://supabase.com/docs/guides/platform/database-size) | 2026-11-02 |
| Storage | **1 GB ต่อ organization**; การคิด usage ใช้ GB-hours หรือค่าเฉลี่ยตลอดรอบบิล | [Storage size usage](https://supabase.com/docs/guides/platform/manage-your-usage/storage-size) | 2026-11-02 |
| Egress | **5 GB uncached + 5 GB cached ต่อรอบบิล/organization** เป็นโควตาแยกกัน; DB, Auth, Storage และบริการอื่นใช้ unified egress ร่วมกัน | [Egress usage](https://supabase.com/docs/guides/platform/manage-your-usage/egress) | 2026-11-02 |
| จำนวน project | **2 active Free projects** รวมทุก organization ที่ผู้ใช้เป็น Owner หรือ Administrator; paused projects ไม่นับ | [Billing — Free Plan](https://supabase.com/docs/guides/platform/billing-on-supabase#free-plan) | 2026-11-02 |
| Pause เมื่อไม่ใช้งาน | อาจ pause เมื่อมี database activity น้อยเกินไปตลอด **1 สัปดาห์** | [Free project pausing](https://supabase.com/kb/faqs/platform/free-project-pausing) | 2026-11-02 |
| อะไรนับเป็น activity | **เปิด project ใน Dashboard หรือมีคำขอใช้งานจริงจากแอป**; เอกสารบอกว่าสองสามคำขอต่อวันมักเพียงพอ แต่ **ไม่รับประกัน** และไม่ประกาศสูตรตายตัว | [Free project pausing](https://supabase.com/kb/faqs/platform/free-project-pausing) | 2026-11-02 |
| Backup ให้หรือไม่ | Free **ไม่มี daily backup ที่รวมให้ตามแพ็กเกจแบบ Pro ขึ้นไป**; เอกสารแนะนำให้ export ด้วย `supabase db dump` และเก็บนอกระบบเอง | [Database Backups](https://supabase.com/docs/guides/platform/backups) | 2026-11-02 |
| Backup ของ Storage | **Database backup ไม่รวมเนื้อไฟล์ใน Storage** มีเพียง metadata; ต้องสำรองไฟล์แยก | [Database Backups](https://supabase.com/docs/guides/platform/backups) | 2026-11-02 |
| `pgvector` + `pg_trgm` | **รองรับทั้งคู่** โดย extension ของ pgvector ใช้ชื่อ `vector`; ต้องเปิดใช้งาน extension ที่ต้องการ | [pgvector](https://supabase.com/docs/guides/database/extensions/pgvector), [Extensions catalog](https://supabase.com/docs/guides/database/extensions) | 2026-11-02 |
| ผลต่อ nightly backup | การดึง backup ผ่าน Supavisor นับ egress ด้วย **ตัวอย่างคำนวณ:** ส่งออกจริง 200 MB/คืน × 30 คืน = **6 GB/เดือน** เกิน uncached quota ก่อนรวม traffic แอป จึงต้องวัดปริมาณส่งออกจริง | [Egress และคำแนะนำเรื่อง manual backups](https://supabase.com/docs/guides/platform/manage-your-usage/egress) | 2026-11-02 |

## 3. Gemini API free tier

RPM = requests/minute, RPD = requests/day, TPM = input tokens/minute

| รายการ | ค่า | แหล่ง | วันที่ตรวจ |
|---|---|---|---|
| Flash ล่าสุด | **Gemini 3.8 Flash — `gemini-3.8-flash`**, stable และมี free input/output; **RPM / RPD / TPM: ไม่มีตัวเลขกลางปัจจุบันในหน้าสาธารณะ ต้องดูของ project ใน AI Studio** | [Models](https://ai.google.dev/gemini-api/docs/models), [Pricing](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.8-flash), [Rate limits](https://ai.google.dev/gemini-api/docs/rate-limits) | 2026-11-02 |
| Flash-Lite ล่าสุดสำหรับข้อความ | **Gemini 3.5 Flash-Lite — `gemini-3.5-flash-lite`**, stable และมี free input/output; **RPM / RPD / TPM: ต้องดูค่าของ project ใน AI Studio** | [Models](https://ai.google.dev/gemini-api/docs/models), [Pricing](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.5-flash-lite), [Rate limits](https://ai.google.dev/gemini-api/docs/rate-limits) | 2026-11-02 |
| Embedding ล่าสุด | **Gemini Embedding 2 — `gemini-embedding-2`**, รองรับหลายสื่อและมี free tier; **RPM / RPD / TPM: ต้องดูค่าของ project ใน AI Studio** ส่วน `gemini-embedding-001` ยังมีสำหรับ text-only | [Embeddings](https://ai.google.dev/gemini-api/docs/embeddings), [Pricing](https://ai.google.dev/gemini-api/docs/pricing#gemini-embedding-2), [Rate limits](https://ai.google.dev/gemini-api/docs/rate-limits) | 2026-11-02 |
| วิธีนับ rate limit | นับ **ต่อ project ไม่ใช่ต่อ API key**; RPD reset เที่ยงคืน Pacific Time; capacity และโควตาไม่รับประกัน จึงไม่ควรนำตัวเลขโควตารุ่นเก่ามาใช้แทน | [Rate limits](https://ai.google.dev/gemini-api/docs/rate-limits) | 2026-11-02 |
| OpenAI-compatible base URL | [https://generativelanguage.googleapis.com/v1beta/openai/](https://generativelanguage.googleapis.com/v1beta/openai/) โดย compatibility layer ยังเป็น beta | [OpenAI compatibility](https://ai.google.dev/gemini-api/docs/openai) | 2026-11-02 |
| `response_format: json_schema` | **รองรับ structured output แบบ JSON Schema** ผ่านรูปแบบ `response_format: {type: "json_schema", …}`; ตัวอย่างทางการใช้ Pydantic/Zod helpers แต่รองรับ JSON Schema เพียงบางส่วน | [Compatibility — Structured output](https://ai.google.dev/gemini-api/docs/openai#structured-output), [Schema limitations](https://ai.google.dev/gemini-api/docs/structured-output.md) | 2026-11-02 |
| `tools` | **รองรับ function tools และ `tool_choice`** มีตัวอย่างเรียกผ่าน OpenAI client/REST | [Compatibility — Function calling](https://ai.google.dev/gemini-api/docs/openai#function-calling) | 2026-11-02 |
| Streaming | **รองรับ `stream: true`** สำหรับ chat completions | [Compatibility — Streaming](https://ai.google.dev/gemini-api/docs/openai#streaming) | 2026-11-02 |
| `/embeddings` | **รองรับ** `POST /v1beta/openai/embeddings`; เอกสารยกตัวอย่าง `gemini-embedding-2` และระบุ `gemini-embedding-001` ด้วย | [Compatibility — Embeddings](https://ai.google.dev/gemini-api/docs/openai#embeddings) | 2026-11-02 |
| พารามิเตอร์ `dimensions` บน compatible endpoint | **ยังยืนยันไม่ได้จากเอกสารทางการที่ตรวจ**: หน้า compatibility ไม่ระบุพารามิเตอร์นี้ จึงไม่ควรถือว่ารองรับเพียงเพราะ SDK รับค่าได้ หากต้องกำหนดขนาดให้ใช้ native `embedContent` กับ `output_dimensionality`; default 3,072 และแนะนำ 768/1,536/3,072 | [Compatibility](https://ai.google.dev/gemini-api/docs/openai#embeddings), [Embedding dimensions](https://ai.google.dev/gemini-api/docs/embeddings#controlling-embedding-size) | 2026-11-02 |
| การใช้ข้อมูล free tier สำหรับผู้ใช้ในไทย | Google ใช้ **input และ output เพื่อปรับปรุงผลิตภัณฑ์/เทคโนโลยี ML**; ผู้ตรวจอาจอ่านและประมวลผลข้อมูล โดยเงื่อนไขระบุ **อย่าส่งข้อมูลส่วนบุคคล ข้อมูลลับ หรือข้อมูลอ่อนไหว** เข้า Unpaid Services | [Terms — Unpaid Services](https://ai.google.dev/gemini-api/terms#unpaid-services) | 2026-11-02 |
| วัตถุประสงค์การใช้ | เงื่อนไขปัจจุบันระบุสำหรับนักพัฒนาที่สร้างงาน **professional/business ไม่ใช่ consumer use** จึงยังสรุปไม่ได้ว่าผู้ช่วยสำหรับชีวิตส่วนตัวทั่วไปเข้าเงื่อนไข แม้มีผู้ใช้คนเดียว | [Terms — Use Restrictions](https://ai.google.dev/gemini-api/terms#use-restrictions) | 2026-11-02 |

## 4. DuckDNS

| รายการ | ค่า | แหล่ง | วันที่ตรวจ |
|---|---|---|---|
| บริการที่ได้ | ฟรีชื่อย่อยลักษณะ `ชื่อ.duckdns.org` ชี้ไปยัง IP; เป็น DNS สำหรับชี้หาเซิร์ฟเวอร์ ต้องมี VM/เว็บเซิร์ฟเวอร์เอง | [About DuckDNS](https://www.duckdns.org/about.jsp) | 2026-11-02 |
| Records/API | อัปเดต IPv4, IPv6 และ TXT ผ่าน API ได้; ตรวจ IP อัตโนมัติได้เฉพาะ IPv4 ส่วน IPv6 ต้องระบุเอง | [API Specification](https://www.duckdns.org/spec.jsp) | 2026-11-02 |
| จำนวนชื่อย่อยต่อบัญชี | **ยังยืนยันเพดานจากหน้าทางการสาธารณะที่ตรวจไม่ได้** จึงไม่รับรองตัวเลข “5 ชื่อ/บัญชี” โดยไม่มีหลักฐานจากหน้าบัญชีปัจจุบัน | [เว็บไซต์ทางการ](https://www.duckdns.org/), [FAQ](https://www.duckdns.org/faqs.jsp) | 2026-11-02 |
| ใช้ Let's Encrypt HTTP-01 | **ใช้ได้ตามเงื่อนไข HTTP-01**: DNS ต้องชี้มายังเซิร์ฟเวอร์ที่เข้าถึง challenge ผ่าน public **TCP port 80** ได้ และเสิร์ฟ `/.well-known/acme-challenge/…`; HTTP-01 ออก wildcard ไม่ได้ | [DuckDNS usage](https://www.duckdns.org/why.jsp), [Let's Encrypt HTTP-01](https://letsencrypt.org/docs/challenge-types/#http-01-challenge) | 2026-11-02 |
| ทางเลือกหากเปิด port 80 ไม่ได้ | ใช้ **DNS-01 ผ่าน TXT API** ได้ และรองรับ wildcard; DuckDNS ใช้ TXT ค่าเดียวร่วมกับชื่อย่อยระดับถัดลงไป จึงต้องจัดการ challenge ที่ทำพร้อมกันให้เหมาะสม | [DuckDNS TXT API](https://www.duckdns.org/spec.jsp), [Let's Encrypt DNS-01](https://letsencrypt.org/docs/challenge-types/#dns-01-challenge) | 2026-11-02 |
| ความพร้อมใช้งาน | เงื่อนไขไม่รับประกันว่าบริการจะต่อเนื่องหรือปราศจากข้อผิดพลาด | [Terms of Use](https://www.duckdns.org/tac.jsp) | 2026-11-02 |

## 5. Google Drive API ผ่าน rclone ด้วย scope `drive.file`

| รายการ | ค่า | แหล่ง | วันที่ตรวจ |
|---|---|---|---|
| สิทธิ์ `drive.file` | เป็น **non-sensitive scope** สำหรับไฟล์ที่แอปสร้างหรือผู้ใช้อนุญาตเป็นรายไฟล์; ไม่ให้สิทธิ์เห็น Drive ทั้งหมด และไม่ได้เพิ่ม quota | [Drive API scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) | 2026-11-02 |
| ข้อจำกัดเมื่อใช้ rclone | โดยทั่วไป rclone เห็นและจัดการเฉพาะไฟล์/โฟลเดอร์ที่มันสร้าง; **ไฟล์ที่อัปโหลดหรือโฟลเดอร์ที่สร้างผ่านเว็บจะไม่ปรากฏให้ rclone เห็นด้วย scope นี้** ควรให้ rclone สร้างโฟลเดอร์ backup เอง | [rclone — drive.file](https://rclone.org/drive/#drive-file) | 2026-11-02 |
| พื้นที่ฟรี | บัญชี Google ส่วนบุคคลมี **สูงสุด 15 GB ร่วมกับ Gmail และ Photos**; ไฟล์ใน Trash ยังใช้พื้นที่ ต้องกำหนด retention ของ backup | [Google storage](https://support.google.com/drive/answer/6374270?hl=en) | 2026-11-02 |
| API quota สำหรับ project ใหม่ | โควตาใหม่ตั้งแต่ **1 พฤษภาคม 2026**: **1,000,000 quota units/min/project**, **325,000 units/min/user/project** และ egress **1 TB/day/project**; หน่วยเหล่านี้ไม่ใช่จำนวน requests | [Drive API usage limits](https://developers.google.com/workspace/drive/api/guides/limits) | 2026-11-02 |
| ต้นทุนต่อ request | ตัวอย่าง: get metadata **5 units**, list **100**, create/update/delete **50**, download **200**; daily billing threshold ระบุ **400,000,000 units/project/day** | [Per-method quota costs](https://developers.google.com/workspace/drive/api/guides/limits#per-method_quota_unit_costs) | 2026-11-02 |
| Project เก่า | Project ที่ใช้ API ช่วง พ.ย. 2025–เม.ย. 2026 อาจยังมีโควตาเดิม ต้องตรวจค่าจริงใน Cloud Console; ไม่ควรสมมติว่าทุกบัญชีได้โควตาเดียวกัน | [Drive API usage limits](https://developers.google.com/workspace/drive/api/guides/limits) | 2026-11-02 |
| ข้อจำกัด upload/file | เอกสารระบุสำหรับ **Google Workspace users** ว่า upload+copy ได้ 750 GB/วัน และไฟล์ upload สูงสุด 5 TB; สำหรับบัญชีฟรีส่วนบุคคล พื้นที่คงเหลือจาก 15 GB เป็นข้อจำกัดที่ถึงก่อน | [Upload limits](https://developers.google.com/workspace/drive/api/guides/limits), [Personal storage](https://support.google.com/drive/answer/6374270?hl=en) | 2026-11-02 |
| ค่า API | การใช้มาตรฐานปัจจุบันไม่มีค่าเพิ่ม; Google ประกาศแผนคิดค่าการใช้เกิน standard daily threshold ภายหลังในปี 2026 โดยแจ้งล่วงหน้าอย่างน้อย **90 วัน** เอกสารที่ตรวจยังใช้ถ้อยคำว่าเป็นแผนในอนาคต | [Usage limits](https://developers.google.com/workspace/drive/api/guides/limits), [Standardized API model](https://developers.google.com/workspace/tools-safety) | 2026-11-02 |
| OAuth สำหรับ backup อัตโนมัติ | ควรสร้าง **OAuth client ID ของตัวเอง** เพราะ shared client ID ของ rclone กำลังเลิกใช้ในปี 2026; หาก consent app อยู่สถานะ **Testing สิทธิ์จะหมดอายุหลังหนึ่งสัปดาห์** ควรตั้งเป็น Production สำหรับงานส่วนตัวต่อเนื่อง ซึ่งโดยทั่วไปเข้าข้อยกเว้นการ verification ได้ | [rclone — Own client ID](https://rclone.org/drive/#making-your-own-client-id) | 2026-11-02 |

## ข้อสรุปต่อแผนระบบ

จากผลตรวจ **แผนเดิมยังมีเงื่อนไขที่ทำให้ใช้ไม่ได้หรือทำงานไม่ครบตามตั้งใจ**:

- **Gemini เป็นจุดติดหลักสำหรับผู้ช่วยส่วนตัวที่ใช้ข้อมูลจริง:** free tier ระบุไม่ให้ส่งข้อมูลส่วนบุคคล/ลับ และวัตถุประสงค์บริการจำกัด professional/business การประเมินว่าแอปส่วนตัวเข้าเงื่อนไขจึงต้องแยกจากเรื่องโควตาฟรี — [เงื่อนไข Gemini](https://ai.google.dev/gemini-api/terms), ตรวจ 2026-11-02
- **ถ้าไม่มีบัตร หรือสร้าง A1 ไม่ผ่านเพราะ capacity แผน Oracle จะเริ่มไม่ได้** และแม้สร้างสำเร็จก็อาจถูกเรียกคืนเมื่อ idle — [FAQ](https://www.oracle.com/cloud/free/faq/), [Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm), ตรวจ 2026-11-02
- **Nightly backup ทำได้ แต่ต้องออกแบบให้พอดีโควตา:** สำรองทั้ง DB และไฟล์ Storage แยกกัน คุม egress ของ Supabase และ retention บน Drive พร้อมตั้ง OAuth ให้ทำงานต่อเนื่อง — [Supabase backups](https://supabase.com/docs/guides/platform/backups), [Egress](https://supabase.com/docs/guides/platform/manage-your-usage/egress), [rclone OAuth](https://rclone.org/drive/#making-your-own-client-id), ตรวจ 2026-11-02
- **หากต้องการระบบพร้อมใช้ตลอดเวลา แผนฟรีนี้รับรองไม่ได้** เพราะ Oracle มี idle reclamation/ไม่มี SLA และ Supabase Free มี inactivity pause — [Oracle FAQ](https://www.oracle.com/cloud/free/faq/), [Supabase pausing](https://supabase.com/kb/faqs/platform/free-project-pausing), ตรวจ 2026-11-02
