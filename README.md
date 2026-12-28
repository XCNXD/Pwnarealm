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
3. เขียน Markdown ฝั่งซ้าย ดูผลจริงฝั่งขวา (autosave หลังหยุดพิมพ์ 1 วินาที ปิดได้)
   - **ใส่รูป:** Ctrl+V วางภาพจาก clipboard, ลากไฟล์มาวาง หรือกดปุ่มรูปบน toolbar แล้วตั้งชื่อไฟล์ โฟลเดอร์ และข้อความใต้รูปได้ก่อนอัปโหลด (กด Enter เพื่อใช้ค่าที่เสนอให้) รูปที่เคยอัปโหลดแล้วกดปุ่มคลังรูปเพื่อเลือกมาใส่ซ้ำได้
   - **แนบไฟล์โจทย์:** ลากไฟล์มาวาง หรือ "เพิ่มไฟล์" ในข้อมูลบทความ (โชว์เป็นปุ่มดาวน์โหลด)
   - **กล่องข้อความ:** ปุ่ม 💬 หรือพิมพ์ `> [!TIP]` / `[!NOTE]` / `[!WARNING]` / `[!IMPORTANT]` / `[!CAUTION]`
   - **Memory แบบขยับได้:** ปุ่มรูป RAM บน toolbar ใส่ code block ภาษา `memory` ให้ เขียน stack หรือ byte เป็นข้อความ แล้วเว็บวาดเป็นภาพที่กดดูทีละขั้นพร้อม animation ผูกกับ code block ด้านบน (`code: above` + `line:`) และอ้างจากข้อความด้วยลิงก์ `#id:ขั้น` ได้ (ไวยากรณ์ทั้งหมดอยู่ในโพสต์ "PwnArEalm โฉมใหม่")
   - **Block อื่น ๆ:** ปุ่ม **Block** บน toolbar ใส่โครงของ `payload`, `gdb`/`console`, `challenge` (มีช่องตรวจ flag), `quiz`, `bits` (byte ที่กด flip ทีละ bit ได้), `graph` (วาง assembly แล้วได้ graph แบบ IDA พร้อมเส้นทางของแต่ละกรณี และเปลี่ยนตาม `bits` ได้), `heap` (heap แถวละ 16 byte แบบ `x/gx` ชี้ที่ช่องไหนก็อธิบายช่องนั้นให้ถึงระดับ bit เดินทีละขั้นได้ และผูกกับ code block ด้านบนด้วย `code: above` กับ `line:` เหมือน `memory`), `checksec`, `vmmap`, `tree`, แท็บ และกล่องคำใบ้/เฉลยที่พับได้ เลือกข้อความที่คัดลอกจาก gdb แล้วกด "แปลงข้อความที่เลือก" เพื่อเปลี่ยนเป็น block ได้
   - **Diagram ภาพนิ่ง:** อยู่ในปุ่ม **Block** เช่นกัน หรือพิมพ์ code block ภาษา `stack` / `flow` / `chain` (ดูหัวข้อ [Diagram](#diagram))
4. เขียนเสร็จ เอาติ๊ก **Draft** ออก แล้วกด **Publish** → ดู diff ของแต่ละไฟล์ได้ก่อน แล้ว commit + push ให้เอง เว็บอัปเดตภายใน ~1 นาที
   - ส่งเฉพาะเนื้อหา โค้ดที่แก้ค้างหรือ `git add` ไว้จะไม่ติดไปด้วย
   - ถ้ามีไฟล์ที่ทำให้ build พังหรือลิงก์เสีย จะบอกไฟล์และบรรทัดให้แก้ก่อน
   - ถ้ามีคนแก้บน GitHub ไปแล้ว จะดึงมารวมให้ก่อน push ถ้าแก้บรรทัดเดียวกันจะหยุดและบอกว่าชนที่ไฟล์ไหน

### อย่างอื่นที่ทำได้ใน Editor

- **ลากเพื่อเรียงลำดับ** บทเรียนและ Blog ในรายการทางซ้าย ลากบทเรียนไปวางอีก section เพื่อย้ายได้ (Blog ที่ยังไม่เคยลากจะเรียงตามวันที่ กด "เรียงตามวันที่" เพื่อล้างลำดับที่ลากไว้)
- **รูปปก** ใส่ได้ทั้ง Blog และบทเรียน กด "เลือกรูป" เพื่อเลือกจากรูปที่อัปโหลดไว้แล้ว
- **คำอธิบายสั้นและรูปตอนแชร์ลิงก์** เว้นว่างได้ ระบบจะใช้ย่อหน้าแรกและรูปแรกของบทความ และโชว์ตัวอย่างให้ดูในข้อมูลบทความ
- **ป้าย "จุดต้องแก้"** บนแถบบทความ เตือนลิงก์ที่ลืม `https://` ลิงก์ไปหน้าที่ไม่มี และรูปหรือไฟล์ที่หาไม่เจอ กดแล้วกระโดดไปที่บรรทัดนั้น
- **แท็บ ตรวจทั้งเว็บ** รวมปัญหาของทุกบทความไว้ที่เดียว
- **แท็บ Sections** เพิ่ม ลบ แก้ชื่อ และลากเรียง section ของ Pwnbook (ลบได้เฉพาะ section ที่ไม่มีบทเรียน)
- **แท็บ ไฟล์/รูป** ดูไฟล์ทั้งหมด ไฟล์ไหนไม่ได้ใช้ คัดลอก Markdown อัปโหลด และลบ
- **แท็บ อภิธานศัพท์** เพิ่ม ลบ แก้คำศัพท์และความหมาย ใส่แค่คำกับความหมายก็พอ `id` ตั้งให้เอง ชื่ออื่นคั่นด้วย `,` บันทึกแล้วหน้า editor จะโหลดใหม่ครู่หนึ่ง เพราะทุกบทต้องวาดใหม่ด้วยคำชุดใหม่
- **แท็บ ตั้งค่าเว็บ** ชื่อเว็บ คำโปรย คำอธิบาย คำอธิบายใต้ชื่อของหน้าแรก Pwnbook Blog และอภิธานศัพท์ โปรไฟล์ ลิงก์โซเชียล เมนู และสีธีมเริ่มต้น (เก็บใน `src/settings.json`) ลิงก์โซเชียลเลือกไอคอนให้เองจาก URL เช่น GitHub, X, Discord, YouTube, LinkedIn, Hack The Box ส่วนอีเมลใช้ `mailto:`
- ปุ่มบนแถบบทความ: เปลี่ยน slug / ย้าย section, ทำสำเนา, ลบ ถ้าเปลี่ยน URL ของเรื่องที่ขึ้นเว็บแล้ว ลิงก์เก่าจะเด้งไปที่ใหม่ให้เอง (`public/_redirects`) และแก้ลิงก์ในเรื่องอื่นให้ด้วย
- **ถังขยะ** บทความและไฟล์ที่ลบกู้คืนได้จากท้ายแท็บ ไฟล์/รูป (เก็บ 100 รายการล่าสุดใน `.admin-trash/` เฉพาะในเครื่อง)
- ถ้าไฟล์ถูกแก้จากโปรแกรมอื่นระหว่างที่เปิดอยู่ จะถามก่อนว่าจะโหลดของใหม่หรือทับ
- อัปโหลดได้ไม่เกินไฟล์ละ 25 MiB (ข้อจำกัดของ Cloudflare) ไฟล์ใหญ่กว่านั้นให้ใช้ GitHub Releases
- ในช่องเขียน Tab คือย่อหน้า ถ้าจะใช้ Tab ออกจากช่อง กด Esc ก่อน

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
date: 2026-12-21           # วันที่โพสต์
updated: 2026-12-23        # ไม่ใส่ก็ได้ ถ้าใส่จะโชว์ "อัปเดต ..." ใต้ชื่อเรื่อง
description: "สรุปสั้น ๆ โชว์ในการ์ดและ Google"   # ไม่ใส่ = ใช้ย่อหน้าแรก
category: Writeup          # Writeup / Article / Note / News / ...
tags: [htb, web, pwn]
cover: /images/posts/htb-devhub/cover.png   # ไม่ใส่ = การ์ดและลิงก์ที่แชร์ใช้รูปแรกในบทความ
draft: false
downloads:                 # ไม่ใส่ก็ได้
  - { name: chall.zip, url: /downloads/posts/htb-devhub/chall.zip }
author:                    # ถ้าคนเขียนไม่ใช่เจ้าของเว็บ · เขียนสั้น ๆ ว่า `author: ชื่อ` ก็ได้
  name: ชื่อผู้เขียน
  url: https://github.com/username   # ไม่ใส่ก็ได้ ถ้าใส่ ชื่อจะเป็นลิงก์
credit:                    # ถ้าแปล/อ้างอิงจากที่อื่น
  title: "PAWNYABLE!"
  url: https://pawnyable.cafe/
  author: ptr-yudai
---
```

Frontmatter บทเรียน: `title`, `description`, `date` (วันที่โพสต์), `updated` (อัปเดตล่าสุด), `order` (เลขน้อยขึ้นก่อน), `cover`, `draft`, `downloads`, `author`, `credit` วันที่ทั้งสองไม่ใส่ก็ได้ ถ้าใส่จะโชว์ใต้ชื่อบท

`author` โชว์ใต้ชื่อเรื่องและท้ายหน้า ถ้าไม่ใส่ ท้ายหน้าจะเป็นชื่อเจ้าของเว็บ ใน Editor แก้ได้ที่ช่อง **ผู้เขียน** ในข้อมูลบทความ ชื่อที่เคยใส่ไว้ในหน้าอื่นจะขึ้นให้เลือกพร้อมลิงก์

คำศัพท์ที่ชี้แล้วเห็นความหมาย และหน้า `/glossary/` มาจาก `src/content/glossary.yaml` (แก้ได้จากแท็บ อภิธานศัพท์) ปิดเฉพาะหน้าได้ด้วย `glossary: false` ใน frontmatter

คำในบทความถูกหาให้เองไม่ว่าจะพิมพ์แบบไหน: ตัวเล็กตัวใหญ่ (`rop`, `Buffer Overflow`), คั่นคำด้วยเว้นวรรค ขีด หรือ `_` (`buffer-overflow`, `saved_rbp`), เลขติดหรือแยก (`ret 2 win`, `ring0`) และเติม s, es, ed, ing (`gadgets`, `canaries`, `leaked`) ยกเว้นตัวย่อที่ตัวเล็กแล้วเป็นคำอังกฤษทั่วไป (`GOT`, `PIE`) ซึ่งต้องพิมพ์ตัวใหญ่ คำที่เขียนติดกันกับแยกกัน (`userspace`, `user space`) ให้ใส่อีกแบบเป็นชื่ออื่น

Section ใหม่: เพิ่มใน `src/content/sections.yaml` (`id` = ชื่อโฟลเดอร์ใต้ `src/content/pwnbook/`) section ที่ยังไม่มีบทจะถูกซ่อนเอง ถ้ามีบทเรียนอยู่ในโฟลเดอร์ที่ไม่มีใน `sections.yaml` build จะหยุดและบอกชื่อไฟล์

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
- ขึ้นต้นบรรทัดหรือกล่องด้วย `!` = สีแดง, `*` = สีธีม, `+` = สีเขียว หรือลงท้ายด้วย `#red` `#gold` `#green` `#blue` `#dim` เหมือน block อื่น
- `...` ในบรรทัดเดี่ยว ๆ = ช่องที่ข้ามไป
- `title="..."` = คำอธิบายใต้รูป (ใน title ห้ามมี backtick เพราะ Markdown ไม่ยอม)
- ในช่อง หมายเหตุ และ title ใช้ `` `code` ``, `[ข้อความ](ลิงก์)` และ `[[คำศัพท์]]` ได้
- ใส่ `tab="ชื่อ"` เพื่อรวมเป็นแท็บกับ block ข้าง ๆ ได้ และ block ที่ว่างเปล่าจะขึ้นกล่องแดงบอกวิธีเขียน
- ภาพนิ่งภาพเดียวใช้ `stack` ถ้าค่าเปลี่ยนไปทีละขั้นใช้ `memory`

## Deploy (Cloudflare Workers)

เว็บ deploy เป็น Worker แบบ static assets ตาม `wrangler.jsonc` (เสิร์ฟ `dist/` ไม่มีโค้ดฝั่ง server) ตั้งครั้งเดียว:

1. Cloudflare Dashboard → **Workers & Pages** → **Create** → **Import a repository** → เลือก `XCNXD/Pwnarealm`
2. Build command: `npm run build`, Deploy command: `npx wrangler deploy`, Build variable `NODE_VERSION` = `24`
3. Worker `pwnarealm` → **Settings** → **Domains & Routes** → **Add** → **Custom domain** → `pwnarealm.com` (DNS อยู่ที่ Cloudflare อยู่แล้ว ระบบตั้ง record ให้เอง)

หลังจากนั้นทุก push เข้า `main` = เว็บอัปเดต, ทุก Pull Request = ได้ preview URL ให้ดูก่อน merge และ GitHub Actions (`.github/workflows/check.yml`) build กับตรวจลิงก์ให้

- `public/_headers`: cache และ security header
- `public/_redirects`: URL เก่าที่เด้งไปที่ใหม่

## คำสั่ง

```bash
npm run dev      # dev server + editor
npm run check    # type check
npm run build    # build + สร้าง search index (Pagefind) ลง dist/
npm run check:links  # หลัง build: หาลิงก์ รูป และ #หัวข้อ ที่ไม่มีจริงใน dist/
npm run preview  # ดู dist/ ที่ build แล้ว (ทดสอบ search ได้ที่นี่)
```
