# ร่วมเขียนกับ PwnArEalm

ขอบคุณที่อยากช่วยครับ ส่ง writeup, แก้คำผิด หรือเพิ่มบทเรียนได้ผ่าน Pull Request

## แก้เล็กน้อย

ท้ายทุกบทความมีลิงก์ **"แก้ไขหน้านี้บน GitHub"** กดแล้วแก้บนเว็บ GitHub → **Propose changes** → **Create pull request**

## เขียนบทความใหม่

1. Fork repo แล้ว clone ลงเครื่อง
2. `npm install && npm run dev` แล้วเปิด <http://localhost:4321/admin/> เพื่อเขียนด้วย editor (วางรูปด้วย Ctrl+V ได้) หรือสร้างไฟล์เองตามตารางใน [README](README.md#เขียนเองด้วย-vs-code--obsidian)
3. รูปจะถูกเก็บที่ `public/images/<posts|pwnbook>/<slug>/` ไฟล์โจทย์ที่ `public/downloads/...`
4. commit แล้วเปิด Pull Request เข้า `main` แล้ว Cloudflare จะคอมเมนต์ preview URL ให้ดูหน้าจริงก่อน merge และ GitHub Actions จะตรวจว่า build ผ่านและไม่มีลิงก์เสีย

## ข้อตกลง

- เขียนภาษาไทยเป็นหลัก ศัพท์เทคนิคใช้ภาษาอังกฤษได้
- writeup ของโจทย์ที่ยังแข่งอยู่/ยังไม่ retire ห้ามส่ง
- ใส่ชื่อคุณใน frontmatter ด้วย `author:` (เช่น `author: { name: ชื่อ, url: https://github.com/username }`) หน้านั้นจะขึ้นชื่อคุณเป็นผู้เขียน
- ถ้าแปลหรืออ้างอิงจากที่อื่น ใส่ `credit:` ใน frontmatter และต้องได้รับอนุญาตจากเจ้าของ
- ไม่ commit binary ใหญ่เกิน ~20 MB (Cloudflare Workers จำกัดไฟล์ละ 25 MiB)
- เนื้อหาที่ส่งเข้ามาใช้สัญญาอนุญาต CC BY-NC-SA 4.0 เหมือนทั้งเว็บ
