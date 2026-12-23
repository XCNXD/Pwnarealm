---
title: Getting Started With Pwnable
description: Pwnable คืออะไร ต้องรู้อะไรบ้างก่อนเริ่ม
order: 10
updated: 2025-07-15
---

![Image description](/images/welcome.jpg)

## ยินดีต้องรับเข้าสู่โลกของ **pwnable** ครับ! ヾ(≧▽≦*)o 

ถ้าคุณเข้าเว็บนี้มาแล้ว แสดงว่าก็มีความสนใจใน"ด้าน"นี้ประมาณนี้ ใช่ไหมล่ะครับ? จะบอกว่าถอยตอนนี้ยังทันนะครับ 5555 

ถือว่าผมเตือนแล้วนะ ถ้าอย่างนั้น ก่อนที่เราจะเริ่มเนื้อหาทั้งหมด ผมมีคำถามครับ

>  คุณรู้จักกับคำว่า **`Pwnable`** มาแค่ไหนกันล่ะ?


## 📚 Pwnable คืออะไร

**"pwn"** เป็นคำที่เพี้ยนมาจาก **"own"** ที่เป็นว่า "เป็นเจ้าของ" \
เพราะฉนั้นคำว่า `pwn` จะใช้ในบริบทของการ **"เข้าควบคุม"** หรือ **"เข้าถึง"** บางอย่างได้ทั้งๆที่  **"มันไม่ควรจะเป็น"(Unexpected Behaviors)**

ยกตัวอย่างเช่น

- Remote Code Execution (RCE) - รันโค้ดไม่พึงประสงค์ (malicious) บนเครื่องเป้าหมาย
- Local Privilege Escalation (LPE) - ยกระดับสิทธิ์
- Authentication Bypass
- SQL Injection (SQLi)
- Insecure Direct Object Reference (IDOR) 

เป็นต้นครับ ^^

#### **`Pwnable`** เป็นศาสตร์หนึ่งใน Cyber Security ที่พูดถึงการเจาะ "ระบบ" หรือ "โปรแกรม" ในระดับ Binary หรือระบบปฏิบัติการ 
โดยเน้นไปที่ การควบคุมการทำงานของโปรแกรม(**Control Flow**) ผ่านช่องโหว่ (**Vulnerability**)\
เช่น 
- Buffer Overflow (BOF)
- Return Oriented Programming (ROP)
- String Format Vulnerability
- Memory Corruption

และอื่นๆ

โดยมีจุดประสงค์เพื่อ **`Pwn`** โปรแกรมนั้นๆให้ได้
- [Pwnable คืออะไร ? ต่างกับ Reverse Engineering ยังไง ?](https://medium.com/@netorika/pwnable-%E0%B8%84%E0%B8%B7%E0%B8%AD%E0%B8%AD%E0%B8%B0%E0%B9%84%E0%B8%A3-%E0%B8%95%E0%B9%88%E0%B8%B2%E0%B8%87%E0%B8%81%E0%B8%B1%E0%B8%9A-reverse-engineering-%E0%B8%A2%E0%B8%B1%E0%B8%87%E0%B9%84%E0%B8%87-f4168d5cf5df)

---

## 🛠️ Getting Started

### 📂 อะไรจำเป็นต่อการเรียนบ้าง?

```bash
~/pwnable/
├── Basic Linux Command
├── Basic C Programing (C-101)/
│   ├── Data Structure
│   ├── Function
│   ├── Pointer
├── Basic Understanding of Computer & Low Level
│   ├── Memory
│   ├── Architecture
│   ├── Assembly  # Low Level Programing
└── Tools/
    ├── Static Analysis Tools/ # Disassembler
    │  ├── IDA
    │  ├── Cutter
    │  └── Ghidra
    ├── Dynamic Analysis Tools/ # Debugger
    │  ├── gdb
    │  └── Brain # Actual Brain!
```
ความรู้ที่จำเป็น 3 หัวข้อใหญ่ และ Tools ต่าง ๆ ที่จำเป็น ก็คือ `IDA` หรือ `Ghidra` สำหรับ Disassembly เพื่อ Reverse Engineering และ อื่นๆ ~รวมถึง**สมอง**~ ครับ 😂
> [!NOTE]
> มีแค่นี้จริง ๆ ครับ! มันดูเหมือนจะเยอะนะ แต่ไม่เยอะเลย ๆ \
> เพราะส่วนอื่น ๆ จะเนื้อหาประยุกต์ที่เราจะสามารถเข้าใจได้โดยทันที หากมีพื้นฐานครับ !✨

---
###  🔧 Unexpected Behaviors - สิ่งที่มันไม่ควรจะเกิดขึ้น???

> [!WARNING] ปกติแล้วในการเรียนเขียนโปรแกรม เรามักจะถูกสอนมาว่า
*ต้องเขียนให้ optimize ที่สุด*\
*ต้องใช้ naming ที่สื่อความหมาย*\
*ต้องแยก function ให้เล็กและ reusable*\
*ต้องเขียนแบบนู้น ต้องเขียนแบบนี้*


**ทั้งหมด** ที่กล่าวมาถูกต้องทั้งหมดครับ แต่จะมีสิ่งนึงที่มักจะไม่ถูกสอน
> [!CAUTION] ต้องเขียนโค้ดอย่างไรถึงจะปลอดภัย


เมื่อโค้ดของเราไม่ปลอดภัย มันก็จะมี **"สิ่งที่ไม่ควรเกิดขึ้น"** เกิดตามมาโดยปริยาย 
แต่จะให้พูดอธิบายแบบนี้ก็ดูไม่เห็นภาพสักเท่าไหร🤔\
**ลองนึกภาพว่า**เรามีระบบที่ทำงานได้ปกติ รันผ่านทุกเทส ใช้ได้ไม่มีใครบ่น
แต่แล้ววันหนึ่งก็มี issue โผล่ขึ้นมาว่า

> "ทำไมผู้ใช้คนนึงถึงเห็นข้อมูลของผู้ใช้อีกคนได้?"

หรืออีกเคส :

> "API ตัวนี้ไม่มี auth แต่กลับดึงข้อมูลทั้งระบบออกมาได้"

พอเช็กโค้ดดูก็พบว่า... มันก็ไม่มีอะไรผิดนะ ใช้ library ตามมาตรฐาน ใช้ pattern ที่ถูกต้อง
แต่มัน **"ไม่ปลอดภัย" เพราะเราไม่ได้คิดถึงมุมของภัยคุกคามเลยตั้งแต่ต้น...**

*เพราะฉนั้นแล้วการเรียน pwnable จะช่วยให้คุณมองในมุมมองที่ Critical ต่อระบบได้มากขึ้นครับ* ^^

---

#### *Acknowledge your memory and Own the flow.*
> - [Natsuiro_XCN](https://medium.com/@netorika)

Happy pwning! 🎯
