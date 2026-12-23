# PwnArEalm

แบบเรียน (Pwnbook) และบทความ Pwnable ภาษาไทย: <https://pwnarealm.com>

Static site (Astro) ไม่มี server/database: บทความทั้งหมดเป็นไฟล์ Markdown ใน repo นี้ push แล้ว Cloudflare build ขึ้นเว็บให้อัตโนมัติ

## เริ่มใช้งาน

ต้องมี Node.js 22.23+ (แนะนำ 24) และ Git

```bash
npm install
npm run dev
```

- เว็บ: <http://localhost:4321/>
- **Editor: <http://localhost:4321/admin/>** (มีเฉพาะตอน `npm run dev` ไม่ถูก build ขึ้นเว็บจริง)

## เขียนบทความ

### ผ่าน Editor (แนะนำ)

1. `npm run dev` แล้วเปิด <http://localhost:4321/admin/>
2. กด **เขียนใหม่** → เลือก **Blog** (บทความ/writeup/โน้ต) หรือ **Pwnbook** (บทเรียน) → ใส่ชื่อเรื่องและ slug
3. เขียน Markdown ฝั่งซ้าย ดูผลจริงฝั่งขวา (autosave ทุก 1 วินาที)
   - **ใส่รูป:** Ctrl+V วางภาพจาก clipboard, ลากไฟล์มาวาง หรือกดปุ่มรูปบน toolbar แล้วตั้งชื่อไฟล์ โฟลเดอร์ และข้อความใต้รูปได้ก่อนอัปโหลด (กด Enter เพื่อใช้ค่าที่เสนอให้) รูปที่เคยอัปโหลดแล้วกดปุ่มคลังรูปเพื่อเลือกมาใส่ซ้ำได้
   - **แนบไฟล์โจทย์:** ลากไฟล์มาวาง หรือ "เพิ่มไฟล์" ในข้อมูลบทความ (โชว์เป็นปุ่มดาวน์โหลด)
   - **กล่องข้อความ:** ปุ่ม 💬 หรือพิมพ์ `> [!TIP]` / `[!NOTE]` / `[!WARNING]` / `[!IMPORTANT]` / `[!CAUTION]`
   - **Diagram:** ปุ่ม Stack / ลูกศร บน toolbar หรือพิมพ์ code block ภาษา `stack` / `flow` / `chain` (ดูหัวข้อ [Diagram](#diagram))
4. เขียนเสร็จ เอาติ๊ก **Draft** ออก แล้วกด **Publish** → commit + push ให้เอง เว็บอัปเดตภายใน ~1 นาที

### อย่างอื่นที่ทำได้ใน Editor

- **ลากเพื่อเรียงลำดับ** บทเรียนและ Blog ในรายการทางซ้าย ลากบทเรียนไปวางอีก section เพื่อย้ายได้ (Blog ที่ยังไม่เคยลากจะเรียงตามวันที่ กด "เรียงตามวันที่" เพื่อล้างลำดับที่ลากไว้)
- **รูปปก** ใส่ได้ทั้ง Blog และบทเรียน กด "เลือกรูป" เพื่อเลือกจากรูปที่อัปโหลดไว้แล้ว
- **คำอธิบายสั้นและรูปตอนแชร์ลิงก์** เว้นว่างได้ ระบบจะใช้ย่อหน้าแรกและรูปแรกของบทความ และโชว์ตัวอย่างให้ดูในข้อมูลบทความ
- **ป้าย "จุดต้องแก้"** บนแถบบทความ เตือนลิงก์ที่ลืม `https://` ลิงก์ไปหน้าที่ไม่มี และรูปหรือไฟล์ที่หาไม่เจอ กดแล้วกระโดดไปที่บรรทัดนั้น
- **แท็บ Sections** เพิ่ม ลบ แก้ชื่อ และลากเรียง section ของ Pwnbook (ลบได้เฉพาะ section ที่ไม่มีบทเรียน)
- **แท็บ ไฟล์/รูป** ดูไฟล์ทั้งหมด ไฟล์ไหนไม่ได้ใช้ คัดลอก Markdown อัปโหลด และลบ
- **แท็บ ตั้งค่าเว็บ** ชื่อเว็บ คำโปรย คำอธิบาย โปรไฟล์ ลิงก์โซเชียล เมนู และสีธีมเริ่มต้น (เก็บใน `src/settings.json`) ลิงก์โซเชียลเลือกไอคอนให้เองจาก URL เช่น GitHub, X, Discord, YouTube, LinkedIn, Hack The Box ส่วนอีเมลใช้ `mailto:`
- ปุ่มบนแถบบทความ: เปลี่ยน slug / ย้าย section, ทำสำเนา, ลบ

### เขียนเองด้วย VS Code / Obsidian

| เนื้อหา | ไฟล์ | URL |
| --- | --- | --- |
| บทความ / writeup | `src/content/posts/<slug>.md` | `/blog/<slug>/` |
| บทเรียน (Pwnbook) | `src/content/pwnbook/<section>/<slug>.md` | `/pwnbook/<section>/<slug>/` |
| Section ของ Pwnbook | `src/content/sections.yaml` | |
| รูป | `public/images/...` | `/images/...` |
| ไฟล์ดาวน์โหลด | `public/downloads/...` | `/downloads/...` |

Frontmatter บทความ:

```yaml
---
title: "HTB DevHub Writeup"
date: 2026-12-21
description: "สรุปสั้น ๆ โชว์ในการ์ดและ Google"   # ไม่ใส่ = ใช้ย่อหน้าแรก
category: Writeup          # Writeup / Article / Note / News / ...
tags: [htb, web, pwn]
cover: /images/posts/htb-devhub/cover.png   # ไม่ใส่ = การ์ดและลิงก์ที่แชร์ใช้รูปแรกในบทความ
draft: false
downloads:                 # ไม่ใส่ก็ได้
  - { name: chall.zip, url: /downloads/posts/htb-devhub/chall.zip }
credit:                    # ถ้าแปล/อ้างอิงจากที่อื่น
  title: "PAWNYABLE!"
  url: https://pawnyable.cafe/
  author: ptr-yudai
---
```

Frontmatter บทเรียน: `title`, `description`, `order` (เลขน้อยขึ้นก่อน), `cover`, `draft`, `downloads`, `credit`

Section ใหม่: เพิ่มใน `src/content/sections.yaml` (`id` = ชื่อโฟลเดอร์ใต้ `src/content/pwnbook/`) section ที่ยังไม่มีบทจะถูกซ่อนเอง

Code block รองรับ `c`, `python`, `bash`, `asm`/`x86asm` (gdb disassembly) ฯลฯ ใส่ชื่อไฟล์ได้ด้วย ```` ```c title="exploit.c" ````

### Diagram

วาด Stack / memory layout ได้โดยไม่ต้องพิมพ์ ASCII art หรือ HTML แค่เขียน code block ภาษา `stack` บรรทัดละช่อง ในรูปแบบ `address | ข้อมูล | หมายเหตุ` (address กับหมายเหตุไม่ใส่ก็ได้)

````md
```stack title="Stack ของ vuln()"
rsp+0x20 | buff[32]
...
rsp+0x40 | Saved rbp
! rsp+0x48 | Return Address | เขียนทับตรงนี้
```
````

กล่องที่ต่อกันด้วยลูกศร (linked list, pointer) ใช้ภาษา `chain` บรรทัดละเส้น `ชื่อ { ช่อง | ช่อง }` คือกล่อง ส่วนข้อความเปล่า ๆ คือป้าย

````md
```chain
fs:[0] -> play() { Next | Handler } -> main() { Next | Handler } -> 0xffffffff
```
````

ขั้นตอนหรือชั้นที่เรียงจากบนลงล่าง ใช้ภาษา `flow` เขียนเหมือน `stack` แต่จะมีลูกศรคั่นให้

````md
```flow
kernel32.dll | WriteFile()
ntdll.dll | NtWriteFile() | ชั้นสุดท้ายใน User space
--- syscall
Kernel | ntoskrnl.exe
```
````

- `--- ข้อความ` (ใน `stack` และ `flow`) = เส้นแบ่งเขต จะใส่ข้อความหรือไม่ใส่ก็ได้
- ขึ้นต้นบรรทัดหรือกล่องด้วย `!` = สีแดง, `*` = สีธีม, `+` = สีเขียว
- `...` ในบรรทัดเดี่ยว ๆ = ช่องที่ข้ามไป
- `title="..."` = คำอธิบายใต้รูป (ใน title ห้ามมี backtick เพราะ Markdown ไม่ยอม)
- ในช่องและหมายเหตุ ใช้ backtick ครอบเพื่อให้เป็น `code` ได้

## Deploy (Cloudflare Workers)

เว็บ deploy เป็น Worker แบบ static assets ตาม `wrangler.jsonc` (เสิร์ฟ `dist/` ไม่มีโค้ดฝั่ง server) ตั้งครั้งเดียว:

1. Cloudflare Dashboard → **Workers & Pages** → **Create** → **Import a repository** → เลือก `XCNXD/Pwnarealm`
2. Build command: `npm run build`, Deploy command: `npx wrangler deploy`, Build variable `NODE_VERSION` = `24`
3. Worker `pwnarealm` → **Settings** → **Domains & Routes** → **Add** → **Custom domain** → `pwnarealm.com` (DNS อยู่ที่ Cloudflare อยู่แล้ว ระบบตั้ง record ให้เอง)

หลังจากนั้นทุก push เข้า `main` = เว็บอัปเดต, ทุก Pull Request = ได้ preview URL ให้ดูก่อน merge

## คำสั่ง

```bash
npm run dev      # dev server + editor
npm run check    # type check
npm run build    # build + สร้าง search index (Pagefind) ลง dist/
npm run preview  # ดู dist/ ที่ build แล้ว (ทดสอบ search ได้ที่นี่)
```

## โค้ดเว็บเก่า

เว็บ Next.js + MongoDB เดิมอยู่ใน branch [`legacy-nextjs`](https://github.com/XCNXD/Pwnarealm/tree/legacy-nextjs)
