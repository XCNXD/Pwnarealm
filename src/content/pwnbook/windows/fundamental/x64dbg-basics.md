---
title: x64dbg Basics
order: 14
draft: false
description: debugger อีกตัวที่หน้าตาเป็นมิตรกว่า WinDbg เห็น register, stack และ memory พร้อมกันในจอเดียว
cover: /images/pwnbook/windows/fundamental/x64dbg-basics/x64dbg-bp.png
downloads:
  - name: win-demo.zip
    url: /downloads/pwnbook/windows/win-demo.zip
author:
  name: Vicxyle
  url: https://github.com/accuratelyzVicxyle
date: 2026-12-23
---

# บทนำ

บทที่แล้วเราใช้ `WinDbg` กันไปแล้วใช่ไหมครับ มันเก่งมากก็จริง แต่หน้าตามันก็... ค่อนข้างย้อนยุค 555 ทุกอย่างต้องพิมพ์คำสั่งเอาเองหมด

ถ้าใครมาจาก `pwndbg` แล้วคิดถึงหน้าจอที่โชว์ register, disassembly และ stack ให้ดูพร้อมกันทุกครั้งที่หยุด ผมขอแนะนำให้รู้จักกับ **`x64dbg`** ครับ

`x64dbg` เป็น debugger แบบ open source ที่ใช้เมาส์คลิกได้เกือบทุกอย่าง และ โชว์ทุกอย่างที่เราอยากรู้ไว้ในจอเดียว

> [!NOTE] แล้วควรใช้ตัวไหน ?
> ใช้ได้ทั้งคู่เลยครับ ใน PwnBook ผมจะยังใช้ `WinDbg` เป็นหลัก เพราะมันอ่าน symbol ของ Windows ได้ครบ และ มีคำสั่งอย่าง `!peb`, `!heap`, `dt` ที่ `x64dbg` ไม่มี \
> แต่ถ้าแค่อยากไล่โค้ดทีละบรรทัด ดู stack ตอนโปรแกรมพัง หรือ หา offset ผมว่า `x64dbg` สบายตากว่าเยอะ ^^

----
# ติดตั้ง

โหลดได้จาก [x64dbg.com](https://x64dbg.com) ครับ เป็นไฟล์ zip แตกแล้วใช้ได้เลย ไม่ต้องติดตั้ง

ข้างในจะมีโปรแกรมอยู่ 3 ตัว

| ไฟล์ | ใช้กับ |
|:---|:---|
| `x64dbg.exe` | โปรแกรม 64-bit |
| `x32dbg.exe` | โปรแกรม 32-bit |
| **`x96dbg.exe`** | ตัวเลือกให้อัตโนมัติ (32 + 64 = 96 ไงครับ 555) |

เพราะฉะนั้นแล้วเปิด `x96dbg.exe` ตัวเดียวก็พอครับ มันจะดูให้เองว่าโปรแกรมของเราเป็นกี่ bit แล้วเปิดตัวที่ถูกให้

> [!WARNING]
> ถ้าเอาโปรแกรม 32-bit ไปเปิดใน `x64dbg.exe` ตรง ๆ (หรือ กลับกัน) มันจะเปิดไม่ได้นะครับ บท `SEH Overwrite` และ `Egghunter` ที่เป็น 32-bit ต้องใช้ `x32dbg.exe`

# หน้าจอหลัก

ผมจะใช้ `demo.exe` ตัวเดิมจากบท [WinDbg Basics](/pwnbook/windows/fundamental/windbg-basics/) นะครับ เปิดด้วย `File → Open` (หรือ กด `F3`) หรือ จะลากไฟล์มาวางในหน้าต่างเลยก็ได้

![open](/images/pwnbook/windows/fundamental/x64dbg-basics/x64dbg-open.png "เปิดโปรแกรมขึ้นมาครั้งแรก")

หน้า `CPU` แบ่งออกเป็น 5 ส่วนครับ

| ตำแหน่ง | คืออะไร | เทียบกับ `WinDbg` |
|:---|:---|:---|
| ซ้ายบน | **Disassembly** โค้ดที่กำลังจะรัน (`RIP` ชี้อยู่ที่บรรทัดไหน) | `u` |
| ขวาบน | **Registers** ตัวที่เพิ่งเปลี่ยนค่าจะเป็นสีแดง | `r` |
| ขวากลาง | **Arguments** ของ function ตาม Calling Convention (`rcx`, `rdx`, `r8`, `r9`) | - |
| ซ้ายล่าง | **Dump** ดู memory เป็น hex | `db` |
| ขวาล่าง | **Stack** พร้อมบอกให้ด้วยว่าค่าไหนคือ Return Address | `dps rsp` |

ส่วนล่างสุดคือช่อง `Command` สำหรับพิมพ์คำสั่ง และ แถบสถานะที่บอกว่าตอนนี้โปรแกรม `Paused` หรือ `Running` อยู่

สังเกตไหมครับว่าตอนนี้เรายังอยู่ใน `ntdll.dll` อยู่เลย (ดูที่ title bar `Module: ntdll.dll`) เหมือนกับ `WinDbg` เป๊ะ มันคือ `System breakpoint` ที่หยุดให้ตั้งแต่ตอน Loader กำลังเตรียม Process ครับ

# การควบคุมโปรแกรม

| ปุ่ม | ทำอะไร | `WinDbg` |
|:---|:---|:---|
| `F9` | รันต่อ | `g` |
| `F7` | Step Into (เข้าไปใน `call`) | `t` |
| `F8` | Step Over (ข้าม `call`) | `p` |
| `Ctrl+F9` | รันจนถึง `ret` ของ function นี้ | `pt` |
| `Alt+F9` | รันจนกลับมาที่โค้ดของโปรแกรมเรา (ออกจาก DLL ของระบบ) | - |
| `F2` | วาง / ลบ breakpoint ที่บรรทัดที่เลือกอยู่ | `bp` / `bc` |
| `Ctrl+G` | กระโดดไปดู address หรือ ชื่อ function | - |
| `Ctrl+F2` | เริ่มโปรแกรมใหม่ | `.restart` |

# Breakpoint

วิธีที่ง่ายที่สุดคือคลิกที่บรรทัดที่ต้องการแล้วกด `F2` ครับ แต่จะพิมพ์ในช่อง `Command` ก็ได้เหมือนกัน

```text title="x64dbg Command"
bp main
```

แถบสถานะจะตอบกลับมาว่า `Breakpoint at 00007FF778661040 set!`

ทีนี้ผมอยากหยุดที่ function `add` ด้วย ก็พิมพ์แบบเดิม

```text title="x64dbg Command"
bp add
```

```text
Error setting breakpoint at 0000000000000ADD! (memread)
```

อ้าว 😭 ทำไมไปวางที่ address `0xADD` ล่ะ ?

> [!CAUTION] ทุกอย่างเป็นเลขฐาน 16
> `x64dbg` มองทุกอย่างที่เราพิมพ์เป็น **เลขฐาน 16 ก่อนเสมอ** ครับ และ คำว่า `add` ก็ดันเป็นเลขฐาน 16 ที่ถูกต้องพอดี (`0xADD`) มันเลยไม่ไปหา function ให้เรา \
> ชื่ออื่น ๆ ที่ประกอบด้วย `a` - `f` ล้วน ๆ อย่าง `feed`, `dead`, `face` ก็โดนเหมือนกันหมด

วิธีแก้คือบอกเป็น offset จาก Base ของ module แทนครับ ซึ่งเป็นวิธีที่เราจะได้ใช้บ่อยมากตอนเขียน exploit อยู่แล้ว

```text title="x64dbg Command"
bp demo+1000
bp demo:$1000
```

เขียนได้ 2 แบบ ความหมายเดียวกันคือ "Base ของ `demo.exe` บวก `0x1000`" (ตัวเลข `$1000` นี้ `x64dbg` ก็โชว์ให้ดูอยู่ใต้หน้า Disassembly ตลอดครับ เช่น `demo.exe:$1000`)

กด `F9` ไปเรื่อย ๆ (ผ่าน Entry Point และ `main`) จนโปรแกรมมาหยุดที่ `add`

![bp](/images/pwnbook/windows/fundamental/x64dbg-basics/x64dbg-bp.png "หยุดที่ `add`")

เห็นไหมครับว่าเราไม่ต้องพิมพ์อะไรเลย แต่ได้ข้อมูลมาครบ

- **Disassembly** → `RIP` อยู่ที่บรรทัดแรกของ `add` และ ด้านขวาบอกด้วยว่าตรงกับ `demo.c` บรรทัดที่เท่าไหร่ (เพราะเรามีไฟล์ `.pdb`) ส่วนจุดสีแดงคือ breakpoint ของเรา
- **Registers** → `RCX = 0x41 'A'` และ `RDX = 0x42 'B'` คือ argument ทั้งสองตัวของ `add(0x41, 0x42)`
- **Stack** → บนสุดคือ `return to demo.main+40` นี่แหละครับ **Return Address** ที่เราจะไปเขียนทับกันในบท `Stack Buffer Overflow`
- **แถบสถานะ** → `INT3 breakpoint at <demo.add>`

ทีนี้กด `F8` ไปเรื่อย ๆ หรือ กด `Ctrl+F9` ทีเดียวเพื่อไปที่ `ret`

![step](/images/pwnbook/windows/fundamental/x64dbg-basics/x64dbg-step.png "มาถึง `ret` แล้ว")

`RAX` กลายเป็น `0x83` และ เป็นสีแดงเพราะเพิ่งถูกเปลี่ยนค่าครับ (`0x41 + 0x42 = 0x83`) ซึ่งก็คือค่าที่ `add` กำลังจะ return กลับไป

breakpoint ทั้งหมดดูได้ที่ tab `Breakpoints` (`Alt+B`) พร้อมจำนวนครั้งที่โดนไปแล้ว

![bps](/images/pwnbook/windows/fundamental/x64dbg-basics/x64dbg-bps.png "tab `Breakpoints`")

# ดู Memory

อยากดู memory ตรงไหนให้พิมพ์ `dump` ตามด้วย address หรือ register ครับ

```text title="x64dbg Command"
dump rsp
```

![dump](/images/pwnbook/windows/fundamental/x64dbg-basics/x64dbg-dump.png "`dump rsp` ใน `main`")

หน้า `Dump` ด้านซ้ายจะกระโดดไปที่ `rsp` ให้ และ เราเห็น string `pwnareal...` ที่ `main` เก็บไว้บน Stack อยู่ในฝั่ง ASCII ด้วย

อีกวิธีที่ผมใช้บ่อยกว่าคือ **คลิกขวา** ครับ คลิกขวาที่ register หรือ ค่าบน Stack แล้วเลือก `Follow in Dump` ก็ได้ผลเหมือนกัน (หรือ `Follow in Disassembler` ถ้าอยากดูเป็นโค้ด)

> [!TIP]
> ในหน้า `Dump` และ `Stack` เราแก้ค่าได้ตรง ๆ เลยนะครับ ดับเบิลคลิกที่ค่าใน Stack หรือ เลือก byte แล้วกด `Ctrl+E` เหมาะมากเวลาอยากลองว่า "ถ้า Return Address เป็นค่านี้จะเกิดอะไรขึ้น" โดยยังไม่ต้องเขียน exploit

# Memory Map

tab ที่ผมชอบที่สุดคือ `Memory Map` (`Alt+M`) ครับ มันคือ `vmmap` ของ `pwndbg` นั่นเอง

![memmap](/images/pwnbook/windows/fundamental/x64dbg-basics/x64dbg-memmap.png "tab `Memory Map`")

ทุกอย่างที่เราเรียนกันในบท [Windows Process Internals](/pwnbook/windows/fundamental/windows-process-internals/) อยู่ในนี้หมดเลย

- `PEB, TEB (...)` และ `Stack (...)` ของแต่ละ Thread
- `Heap (ID 0)`, `Heap (ID 1)`
- `demo.exe` พร้อม section `.text`, `.rdata`, `.data` และ DLL ทุกตัว
- คอลัมน์ `Protection` บอก Permission ปัจจุบัน เช่น `.text` เป็น `ER---` (Execute + Read) ส่วน Stack เป็น `-RW-G` ที่ **ไม่มี `E`** ซึ่งก็คือ `DEP` นั่นเองครับ

# Tab อื่น ๆ ที่ควรรู้จัก

| Tab | ปุ่มลัด | ใช้ทำอะไร |
|:---|:---|:---|
| `Call Stack` | `Alt+K` | ใครเรียกใครมาบ้าง (`k` ของ `WinDbg`) |
| `Symbols` | `Alt+E` | รายชื่อ module ทั้งหมดพร้อม Base และ function ข้างใน |
| `SEH` | - | `SEH Chain` ของ Thread ปัจจุบัน (ได้ใช้ในบท `SEH Overwrite`) |
| `Log` | `Alt+L` | ข้อความจาก debugger เช่น DLL ที่ถูกโหลด และ exception ที่เกิดขึ้น |

# ตอนโปรแกรมพัง

เวลา exploit ของเราทำโปรแกรมพัง `x64dbg` จะหยุดให้ทันทีพร้อมบอกในแถบสถานะว่าเป็น exception แบบไหน (เช่น `EXCEPTION_ACCESS_VIOLATION`) แล้วเราก็ดู `RIP`, register และ Stack ได้จากหน้าจอเดิมเลยครับ

ถ้ากด `F9` ต่อ มันจะหยุดซ้ำที่เดิมอีกรอบ ถ้าอยากส่ง exception นั้นกลับไปให้โปรแกรมจัดการเอง (เช่น ตอนเล่น `SEH`) ให้กด **`Shift+F9`** แทนครับ ซึ่งก็คือ `gn` ของ `WinDbg`

# สรุป: WinDbg vs x64dbg

| อยากทำอะไร | `WinDbg` | `x64dbg` |
|:---|:---|:---|
| รันต่อ | `g` | `F9` |
| Step Into / Over | `t` / `p` | `F7` / `F8` |
| รันจนถึง `ret` | `pt` | `Ctrl+F9` |
| วาง breakpoint | `bp demo!add` | `F2` หรือ `bp demo+1000` |
| ดู register | `r` | เห็นอยู่แล้ว |
| ดู Stack | `dps rsp` | เห็นอยู่แล้ว |
| ดู memory | `db` / `dq` | `dump <address>` |
| Call Stack | `k` | `Alt+K` |
| Module ทั้งหมด | `lm` | `Alt+E` |
| Memory layout | `!address` | `Alt+M` |
| ส่ง exception ต่อให้โปรแกรม | `gn` | `Shift+F9` |
| `!peb`, `!teb`, `!heap`, `dt` | ✅ | ❌ |

ประมาณนี้ครับ! เลือกใช้ตัวที่ถนัดได้เลย ส่วนตัวผมเปิดไว้ทั้งคู่ 555
