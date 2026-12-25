---
title: Syscall และ Virtual Memory
order: 20
draft: true
description: โปรแกรมเราเข้าไปใน kernel ได้ยังไง และ address ที่เราเห็นกันมาตลอดกลายเป็น RAM จริงได้ยังไง
cover: /images/pwnbook/kernel/fundamental/syscall-and-virtual-memory/paging.png
date: 2026-12-25
---

# บทนำ

[บทที่แล้ว](/pwnbook/kernel/fundamental/introduction-to-kernel-exploitation/) เรารู้แล้วว่า `Kernel` คืออะไร อยู่ `Ring` ไหน และ เป้าหมายของ `Kernel Exploitation` ต่างกับฝั่ง `Userspace` ยังไง

แต่ยังมีสองคำถามที่ผมข้ามไปครับ

> 1. โปรแกรมฝั่ง `User` **เข้าไป**ทำงานในฝั่ง `Kernel` ได้ยังไง ?
> 2. ในเมื่อ `User` กับ `Kernel` อยู่ในเครื่องเดียวกัน ใช้ RAM ก้อนเดียวกัน แล้วอะไรเป็นตัว**กั้น**ไม่ให้ `User` ไปแตะ memory ของ `Kernel` ?

บทนี้เราจะตอบสองข้อนี้กันครับ

> [!NOTE]
> บทนี้ยังไม่มี exploit นะครับ แต่ทุกอย่างในบทนี้จะกลับมาให้เราใช้แน่นอน ตั้งแต่ระบบป้องกันในบทถัดไป จนถึงตอนที่เราต้อง "กลับออกมา" จาก kernel ให้ได้หลังยึด `rip` สำเร็จ

----
# Syscall: ทางเดียวที่จะเข้า Kernel

อย่างที่เล่าไปในบทที่แล้ว โปรแกรมฝั่ง `User` แตะ hardware เองไม่ได้ จะเปิดไฟล์ เขียนไฟล์ หรือส่งข้อมูลออก network ก็ต้องขอให้ `Kernel` ทำให้ และ วิธีขอมีอยู่ทางเดียวคือ `syscall`

"อ้าว แล้ว `Driver` ล่ะ ?" `Driver` ก็ใช้ `syscall` เหมือนกันครับ เวลาเราคุยกับ driver เราจะเรียก syscall ธรรมดาอย่าง `open`, `read`, `write` หรือ `ioctl` (Input/Output Control) ใส่ไฟล์ของ driver ตัวนั้น

> [!IMPORTANT]
> สิ่งที่ `User` ส่งเข้าไปได้มีแค่ **ตัวเลข** กับ **ข้อมูล** เท่านั้น เราส่ง "โค้ด" เข้าไปให้ `Kernel` รันตรง ๆ ไม่ได้ \
> เพราะฉะนั้นช่องโหว่ฝั่ง kernel เกือบทั้งหมดก็คือ kernel หรือ driver **เชื่อ**ตัวเลขกับข้อมูลพวกนี้มากเกินไปนั่นเอง

## ฝั่ง User

ทบทวนกันก่อนครับ บน `x86-64` เราเรียก `syscall` แบบนี้

![syscall abi](/images/pwnbook/kernel/fundamental/syscall-and-virtual-memory/syscall-abi.png "register ที่ใช้ตอนเรียก syscall บน x86-64")

| Register | ใช้ทำอะไร |
|:---|:---|
| `rax` | เลขของ syscall ที่จะเรียก เช่น `1` คือ `write` |
| `rdi` `rsi` `rdx` `r10` `r8` `r9` | argument ตัวที่ 1 ถึง 6 ตามลำดับ |
| `rax` (หลังกลับมา) | ค่าที่ return |
| `rcx` `r11` (หลังกลับมา) | โดนเขียนทับ ค่าเดิมหายไปแล้ว |

```asm
mov rax, 1          ; write
mov rdi, 1          ; fd = 1 (stdout)
lea rsi, [rel msg]  ; buf
mov rdx, 14         ; count
syscall
; ตรงนี้ rax = จำนวน byte ที่เขียนได้ ส่วน rcx กับ r11 ไม่ใช่ค่าเดิมแล้ว
```

> [!TIP]
> สังเกตไหมครับว่า argument ตัวที่ 4 เป็น `r10` ไม่ใช่ `rcx` เหมือนตอนเรียก function ปกติ \
> เหตุผลอยู่ในหัวข้อถัดไปเลยครับ เพราะ `rcx` โดนเอาไปใช้ทำอย่างอื่น

ในมุมของฝั่ง `User` เรื่องมันจบแค่นี้ครับ ตั้งค่า register, เรียก `syscall`, แล้วก็ได้คำตอบกลับมาใน `rax`

## ฝั่ง Kernel

ทีนี้มาดูกันว่า ระหว่างที่เรารอคำตอบอยู่ อีกฝั่งเกิดอะไรขึ้นบ้าง

![syscall entry](/images/pwnbook/kernel/fundamental/syscall-and-virtual-memory/syscall-entry.png "ซ้ายคือสิ่งที่ฝั่ง User เห็น ขวาคือสิ่งที่ Kernel ทำ")

```flow title="ตั้งแต่คำสั่ง syscall จนกลับมาที่ userspace"
CPU | `rip` → `rcx`, `rflags` → `r11` | เก็บไว้ใช้ตอนกลับ
CPU | กระโดดไป entry ของ kernel | เปลี่ยนเป็น Ring 0
--- จากตรงนี้คือโค้ดของ kernel
entry | `swapgs` | สลับ `gs` เป็นของ kernel
entry | สลับ `rsp` | ไปใช้ stack ของ kernel
entry | push `pt_regs` | เก็บ register ของ user
* do_syscall_64 | `sys_call_table[rax]()` | งานจริงอยู่ตรงนี้
entry | pop `pt_regs`, `swapgs` | คืนค่าของ user
CPU | `sysretq` หรือ `iretq` | กลับเป็น Ring 3
```

สองขั้นแรก CPU ทำเองทั้งหมดครับ มันเก็บ `rip` (บรรทัดถัดจาก `syscall`) ไว้ใน `rcx` และ เก็บ `rflags` ไว้ใน `r11` นี่คือเหตุผลที่สองตัวนี้โดนเขียนทับ และ argument ตัวที่ 4 ต้องย้ายไปอยู่ `r10` แทน \
ส่วน address ของ entry ที่จะกระโดดไป `Kernel` เขียนเตรียมไว้ตั้งแต่ตอน boot ใน register พิเศษ (MSR) ชื่อ `LSTAR` ฝั่ง `User` แก้ไม่ได้

หลังจากนั้น entry จะเตรียมทุกอย่างให้พร้อม แล้วเรียก `do_syscall_64` ซึ่งเอาเลขใน `rax` ไปเปิดตาราง `sys_call_table` เพื่อหา function ของ syscall ตัวนั้น พอทำงานเสร็จก็ทำทุกอย่างย้อนกลับ

มีสามจุดที่อยากให้จำครับ

- **`swapgs`** ฝั่ง kernel ใช้ register `gs` ชี้ไปหาข้อมูลประจำ CPU แต่ละ core (เช่น stack ของ kernel อยู่ที่ไหน ตอนนี้ process ไหนรันอยู่) ส่วนฝั่ง user ก็ใช้ `gs` ของตัวเอง คำสั่งนี้เลยมีไว้สลับสองค่านี้ตอนเข้าและตอนออก
- **Stack แยกกัน** `Kernel` ไม่ใช้ stack ของ `User` ต่อครับ มันมี stack ของตัวเอง เพราะ stack ฝั่ง user เป็นของที่เราแก้ได้ตามใจ ถ้า kernel เอา return address ของตัวเองไปวางไว้ตรงนั้นก็จบตั้งแต่ยังไม่เริ่ม
- **`pt_regs`** เพราะ kernel ก็คือโปรแกรมตัวนึงที่ต้องใช้ register เหมือนกัน มันเลยต้องเก็บค่าของฝั่ง user ไว้ก่อน พอทำงานเสร็จค่อยคืนให้ครบทุกตัว

> [!NOTE] ในรูปเขียน `(cr3)` ไว้ข้าง `swapgs`
> `swapgs` เองไม่ได้ยุ่งกับ `CR3` นะครับ แต่ถ้าเครื่องเปิดระบบป้องกันชื่อ `KPTI` อยู่ kernel จะสลับ `CR3` ในจังหวะเดียวกันนี้ด้วย (เดี๋ยวหัวข้อ `CR3` ด้านล่างจะบอกว่ามันคืออะไร และ บทถัดไปจะเล่าเรื่อง `KPTI`)

> "แล้วเราจะรู้ไปทำไม ? ปกติเราก็แค่เรียก `syscall` แล้วจบ"

เพราะใน `Kernel Exploitation` พอเรายึด `rip` ได้ เรากำลังยืนอยู่ **กลางทาง** ของ flow ข้างบนครับ \
`Kernel` ยังไม่ได้ทำขั้นตอนขากลับให้เรา ถ้าเราอยากกลับออกมาเปิด shell ในฐานะ `root` เราต้องทำขั้นตอนขากลับ **เอง** ทั้งหมด

```stack title="สิ่งที่ iretq จะ pop ออกจาก stack ตามลำดับ"
rsp+0x00 | RIP | จะกลับไปรันต่อที่ไหน #gold
rsp+0x08 | CS | code segment ของ user
rsp+0x10 | RFLAGS
rsp+0x18 | RSP | stack ของ user
rsp+0x20 | SS | stack segment ของ user
```

ห้าค่านี้เราต้องเตรียมไว้เอง และ ต้อง `swapgs` ก่อนด้วย ถ้าพลาดไปตัวเดียวเครื่องก็ `Kernel Panic` ครับ เดี๋ยวเราจะได้ทำจริงกันในบทที่เขียน exploit

----
# Memory Layout

มาที่คำถามข้อสองกันครับ อะไรกั้นระหว่าง `User` กับ `Kernel`

ตลอดที่ผ่านมาเวลาเราเปิด `vmmap` ใน gdb เราจะเห็น address ของ process จบแถว ๆ `0x7fff...` เสมอ เคยสงสัยไหมครับว่าเลยจากนั้นไปมีอะไร

![address space](/images/pwnbook/kernel/fundamental/syscall-and-virtual-memory/address-space.png "Address space ของ process: ส่วนของ User อยู่ด้านบน ส่วนของ Kernel อยู่ด้านล่าง")

address บน `x86-64` กว้าง 64 bit ก็จริง แต่เครื่องทั่วไป CPU ใช้จริงแค่ **48 bit** ครับ และ มันแบ่งครึ่งแบบนี้

```stack title="Virtual address space บน x86-64"
0x0000000000000000 - 0x00007fffffffffff | Userspace 128 TB | ของใครของมัน #blue
--- non-canonical hole ใช้ไม่ได้
0xffff800000000000 - 0xffffffffffffffff | Kernel space 128 TB | ใช้ร่วมกันทุก process #red
```

- **ครึ่งที่ address ต่ำ** เป็นของ `User` ทั้งหมด `.text`, heap, stack, libc ที่เราเล่นกันมาอยู่ในนี้
- **ครึ่งที่ address สูง** เป็นของ `Kernel` มีโค้ดของ kernel, heap ของ kernel, stack ของ kernel เหมือนกัน
- **ตรงกลาง** คือ `non-canonical hole` เป็นช่วงที่ CPU ไม่ยอมให้ใช้เลย ถ้าไปแตะจะพังทันที

> [!TIP]
> วิธีดูง่าย ๆ ครับ address ที่ขึ้นต้นด้วย `0x00007f...` หรือ `0x000055...` เป็นของ `User` ส่วน address ที่ขึ้นต้นด้วย `0xffff...` เป็นของ `Kernel` \
> ถ้า leak ได้ค่าหน้าตาแบบ `0xffffffff81...` มา ก็รู้ได้เลยว่านั่นคือ address ในฝั่ง kernel

## ในครึ่งของ Kernel มีอะไรบ้าง

![kernel layout](/images/pwnbook/kernel/fundamental/syscall-and-virtual-memory/kernel-layout.png "Layout คร่าว ๆ ของฝั่ง Kernel")

| เริ่มที่ (ถ้าไม่เปิด KASLR) | ชื่อ | เก็บอะไร |
|:---|:---|:---|
| `0xffff888000000000` | Direct map | RAM **ทั้งเครื่อง** ถูก map ไว้ตรงนี้เรียงกันตั้งแต่ byte แรก |
| `0xffffc90000000000` | vmalloc | memory ที่จองด้วย `vmalloc` รวมถึง stack ของ kernel |
| `0xffffea0000000000` | vmemmap | array ของ `struct page` ที่ kernel ใช้จดข้อมูลของ physical page ทุกหน้า |
| `0xffffffff80000000` | Kernel text | โค้ดและข้อมูลของตัว kernel เอง |
| `0xffffffffa0000000` | Modules | driver ที่โหลดเพิ่มเข้ามาทีหลัง โจทย์ CTF ส่วนใหญ่จะอยู่ตรงนี้ |

ยังไม่ต้องจำทั้งหมดก็ได้ครับ ตอนนี้ขอแค่สองตัวคือ `Direct map` กับ `Kernel text` เพราะเราจะได้เจอสองตัวนี้บ่อยที่สุด

----
# Virtual Address กับ Physical Address

ทีนี้ลองคิดดูครับ ถ้า address ตั้งแต่ `0` ถึง `0x00007fffffffffff` ใช้ได้จริงทั้งหมด แปลว่าเครื่องเราต้องมี RAM ถึง **128 TB** แค่ฝั่ง user อย่างเดียว

ซึ่งเราก็รู้กันอยู่ว่าคอมเรามี RAM กัน 8, 16 หรือ 32 GB ไม่ได้ใกล้เคียงเลย 555

คำตอบคือ address ทุกตัวที่เราเห็นกันมาตลอดใน gdb **ไม่ใช่ตำแหน่งจริงใน RAM** ครับ

- **`Virtual Address`** คือ address ที่โปรแกรมเห็นและใช้งาน
- **`Physical Address`** คือตำแหน่งจริงบน RAM

ระหว่างสองตัวนี้มีตัวแปลงอยู่ตรงกลาง เรียกว่า **`Page Table`** ทุกครั้งที่โปรแกรมแตะ memory CPU จะเอา `Virtual Address` ไปเปิด `Page Table` ก่อนเสมอว่าของจริงอยู่ตรงไหนของ RAM

นี่คือเหตุผลที่สอง process ใช้ address เลขเดียวกันได้โดยไม่ชนกัน (เช่น `0x555555554000` ที่เราเห็นประจำ) เพราะแต่ละ process มี `Page Table` คนละชุด เลขเดียวกันเลยแปลออกมาเป็นคนละที่ใน RAM

> [!NOTE] เรื่องชื่อ
> ในคลิปและในรูป ผมเรียก `Virtual Address` ว่า `VMA` (Virtual Memory Address) แต่ถ้าไปอ่าน source ของ Linux คำว่า `VMA` จะหมายถึง `Virtual Memory Area` ซึ่งเป็นคนละอย่างกัน (คือ "ช่วง" ของ memory ที่ process จองไว้ แบบที่เห็นเป็นแถว ๆ ใน `vmmap`) ในบทความนี้ผมเลยขอเรียกว่า `Virtual Address` แทนนะครับ จะได้ไม่สับสนทีหลัง

----
# Paging: CPU แปลง address ยังไง

memory ถูกแบ่งเป็นก้อนขนาดเท่ากันเรียกว่า **`Page`** โดย 1 page = **4 KB** หรือ `0x1000` byte ครับ และ การแปลง address ก็ทำกันทีละ page

![paging](/images/pwnbook/kernel/fundamental/syscall-and-virtual-memory/paging.png "CPU หั่น Virtual Address ออกเป็น 4 ส่วน ส่วนละ 9 bit แล้วตามด้วย offset 12 bit")

CPU จะหั่น `Virtual Address` 48 bit ออกเป็น 5 ส่วนแบบนี้

| bit | 47-39 | 38-30 | 29-21 | 20-12 | 11-0 |
|:---|:---|:---|:---|:---|:---|
| ขนาด | 9 bit | 9 bit | 9 bit | 9 bit | 12 bit |
| ใช้เป็น | index ใน `PML4` | index ใน `PDPT` | index ใน `PD` | index ใน `PT` | offset ใน page |

สี่ส่วนแรกคือ index ของตาราง 4 ชั้นที่ต่อกันเป็นทอด ๆ

| ชื่อย่อ | ชื่อเต็ม | ชี้ไปที่ |
|:---|:---|:---|
| `PML4` | Page Map Level 4 | `PDPT` |
| `PDPT` | Page Directory Pointer Table | `PD` |
| `PD` | Page Directory | `PT` |
| `PT` | Page Table | page ของจริงใน RAM |

วิธีแปลงก็คือเดินตามไปทีละชั้นครับ

1. เริ่มจาก register ชื่อ `CR3` ที่เก็บตำแหน่งของ `PML4`
2. เอา 9 bit แรกไปเปิด `PML4` จะได้ตำแหน่งของ `PDPT`
3. เอา 9 bit ถัดมาไปเปิด `PDPT` จะได้ตำแหน่งของ `PD`
4. เอา 9 bit ถัดมาไปเปิด `PD` จะได้ตำแหน่งของ `PT`
5. เอา 9 bit สุดท้ายไปเปิด `PT` จะได้ช่องที่เรียกว่า **`PTE`** (Page Table Entry) ซึ่งบอกว่า page นี้อยู่ตรงไหนของ RAM
6. เอาตำแหน่งของ page บวกกับ offset 12 bit ท้าย ก็ได้ `Physical Address`

> [!TIP]
> 9 bit นับได้ 512 ค่า แต่ละตารางเลยมี 512 ช่อง ช่องละ 8 byte รวมเป็น 4096 byte หรือ 1 page พอดี \
> ส่วน offset 12 bit นับได้ 4096 ค่า ก็คือชี้ได้ทุก byte ใน 1 page พอดีเหมือนกัน ตัวเลขพวกนี้ไม่ได้มาแบบบังเอิญครับ

> [!NOTE]
> ใน source ของ Linux ตารางสี่ชั้นนี้ใช้อีกชื่อนึงคือ `PGD`, `PUD`, `PMD` และ `PTE` ถ้าไปเจอก็คือของเดียวกันครับ

## Page Table Entry

`PTE` มีขนาด 8 byte นอกจากจะเก็บว่า page อยู่ตรงไหนแล้ว มันยังเก็บ **สิทธิ์** ของ page นั้นไว้ด้วย และ นี่แหละครับคือคำตอบของคำถามข้อสอง

| bit | ชื่อ | ถ้าเป็น `1` | ถ้าเป็น `0` |
|:---|:---|:---|:---|
| 0 | `P` (Present) | page นี้ใช้ได้ | ยังไม่มี page นี้ แตะแล้วเกิด `Page Fault` |
| 1 | `R/W` | เขียนได้ | อ่านได้อย่างเดียว |
| 2 | `U/S` (User/Supervisor) | เป็นของ `User` | เป็นของ `Kernel` โค้ดใน Ring 3 แตะไม่ได้ |
| 12-51 | `PFN` (Page Frame Number) | เลขของ physical page คูณ `0x1000` จะได้ address จริง | |
| 63 | `NX` (No-eXecute) | รันเป็นโค้ดไม่ได้ | รันได้ |

เห็นตัวที่คุ้น ๆ ไหมครับ `NX` ที่เราเรียนกันในฝั่ง `Userspace` ก็คือ bit ที่ 63 ของ `PTE` นี่เอง ส่วนสิทธิ์ `rwx` ที่เห็นใน `vmmap` ก็มาจาก bit พวกนี้ทั้งหมด

> [!IMPORTANT] ใจความสำคัญ
> สิ่งที่กั้น `User` ออกจาก `Kernel` ไม่ใช่กำแพงอะไรที่ซับซ้อนเลยครับ มันคือ **bit เดียว** ใน `PTE` ที่ชื่อ `U/S` \
> page ไหนที่ `U/S = 0` โค้ดฝั่ง `User` จะอ่าน เขียน หรือรัน ไม่ได้ทั้งนั้น และ ระบบป้องกันฝั่ง kernel ที่เราจะเรียนในบทถัดไปก็ต่อยอดมาจาก bit ตัวนี้

## CR3 และ Control Register

ตอนเรียน Assembly เรารู้จัก register ทั่วไปอย่าง `rax`, `rsp`, `rip` กันไปแล้ว แต่ CPU ยังมี register อีกกลุ่มที่เราข้ามไป เรียกว่า **`Control Register`** เป็นเหมือนสวิตช์ตั้งค่าของ CPU ครับ โค้ดใน Ring 0 เท่านั้นที่อ่านเขียนได้

| Register | หน้าที่ |
|:---|:---|
| `CR0` | สวิตช์หลักของ CPU ตัวที่น่าสนใจคือ bit 16 ชื่อ `WP` (Write Protect) |
| `CR2` | เก็บ address ที่ทำให้เกิด `Page Fault` ครั้งล่าสุด |
| `CR3` | เก็บตำแหน่งของ `PML4` ที่กำลังใช้อยู่ |
| `CR4` | สวิตช์เปิดปิดความสามารถต่าง ๆ รวมถึงระบบป้องกันอย่าง `SMEP` และ `SMAP` |

![cr3](/images/pwnbook/kernel/fundamental/syscall-and-virtual-memory/cr3.png "CR3 เก็บตำแหน่งของ PML4 ส่วน 12 bit ล่างใช้เก็บ PCID")

ตัวที่เกี่ยวกับเรื่องนี้ตรง ๆ คือ `CR3` ครับ

- แต่ละ process มี `PML4` ของตัวเอง การสลับ process ก็คือการเปลี่ยนค่าใน `CR3` ให้ชี้ไป `PML4` ของอีก process นึง
- การเดินตาราง 4 ชั้นทุกครั้งมันช้า CPU เลยจำผลการแปลงล่าสุดไว้ในที่ที่เรียกว่า **`TLB`** ส่วน `PCID` (bit 0 ถึง 11 ของ `CR3`) เป็นป้ายบอกว่าผลที่จำไว้เป็นของ process ไหน จะได้ไม่ต้องล้างทิ้งทุกครั้งที่สลับ

> [!TIP] `WP` ใน `CR0`
> ปกติแล้วต่อให้เป็นโค้ดใน Ring 0 ก็เขียนทับ page ที่เป็น read-only ไม่ได้ครับ แต่ถ้า bit `WP` ถูกปิด `Kernel` จะเขียนทับ page ที่เป็น read-only ได้ทั้งหมด ถ้าวันไหนเรารันโค้ดใน kernel ได้แล้วอยากแก้ของที่เป็น read-only ก็ตัวนี้แหละครับ

----
# ลองแปลงเองดู

พูดไปก็อาจจะยังไม่เห็นภาพ เรามาลองแปลง address ของจริงกันดีกว่าครับ

Linux มีไฟล์ `/proc/self/pagemap` ที่ให้เราถามได้ว่า `Virtual Address` นี้ของ process เราอยู่ที่ physical page ไหน

```c title="main.c"
// แปลง virtual address → physical address ผ่าน /proc/self/pagemap (ต้องเป็น root ถึงจะเห็น PFN)
#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <fcntl.h>
#include <unistd.h>

int main(void) {
    char *p = malloc(4096);
    strcpy(p, "hello");                        // แตะ page ก่อน ไม่งั้นยังไม่มี physical page
    uint64_t va = (uint64_t)p, entry;
    int fd = open("/proc/self/pagemap", O_RDONLY);
    pread(fd, &entry, 8, (va / 4096) * 8);
    uint64_t pfn = entry & ((1ULL << 55) - 1);
    printf("VA  = 0x%lx\n", va);
    printf("present=%lu  PFN=0x%lx\n", entry >> 63, pfn);
    printf("PA  = 0x%lx   (PFN*0x1000 + offset 0x%lx)\n", pfn * 4096 + (va & 0xfff), va & 0xfff);
    printf("index: PML4=%lu PDPT=%lu PD=%lu PT=%lu offset=0x%lx\n",
           (va >> 39) & 511, (va >> 30) & 511, (va >> 21) & 511, (va >> 12) & 511, va & 0xfff);
    return 0;
}
```

compile ด้วย `gcc main.c` แล้วลองรันสองแบบครับ

```console title="รันด้วย root และรันแบบธรรมดา"
$ sudo ./a.out
VA  = 0x55deb923d010
present=1  PFN=0x283826
PA  = 0x283826010   (PFN*0x1000 + offset 0x10)
index: PML4=171 PDPT=378 PD=457 PT=61 offset=0x10
$ ./a.out
VA  = 0x558945c29010
present=1  PFN=0x0
PA  = 0x10   (PFN*0x1000 + offset 0x10)
index: PML4=171 PDPT=37 PD=46 PT=41 offset=0x10
```

มาไล่ดูรอบแรกกันครับ

- `VA = 0x55deb923d010` คือ address ที่ `malloc` คืนมา ตัวที่เราเห็นกันประจำใน gdb
- `index` คือ `VA` ตัวเดิมที่ถูกหั่นเป็น 4 ส่วน CPU จะเปิดช่องที่ 171 ของ `PML4`, ช่องที่ 378 ของ `PDPT`, ช่องที่ 457 ของ `PD` และ ช่องที่ 61 ของ `PT`
- ใน `PTE` ช่องนั้น bit `P` เป็น `1` และ `PFN = 0x283826`
- `PA = 0x283826 * 0x1000 + 0x10 = 0x283826010` นี่คือตำแหน่งจริงของคำว่า `hello` บน RAM

ส่วนรอบที่สองที่ไม่ได้ใช้ `sudo` จะเห็นว่า `PFN` กลายเป็น `0` ครับ เพราะ `Kernel` ไม่ยอมบอก `Physical Address` กับ user ธรรมดา ตำแหน่งจริงบน RAM ถือเป็นข้อมูลที่คนโจมตีอยากได้

> [!NOTE]
> pwndbg มีคำสั่ง `pagewalk` ที่เดินตาราง 4 ชั้นนี้ให้ดูได้เลย แต่ใช้ได้เฉพาะตอน debug ตัว kernel ผ่าน QEMU เท่านั้น ถ้าลองกับโปรแกรมธรรมดาจะขึ้นว่า `This command may only be run when debugging the Linux kernel in QEMU.` เดี๋ยวเราจะได้ใช้กันตอนตั้ง environment ครับ

```quiz
id: kernel-paging-offset
`Virtual Address` คือ `0x7ffd1234abcd` offset ใน page เป็นเท่าไหร่ ?
answer: 0xbcd | bcd
? offset คือ 12 bit ท้าย หรือเลขฐานสิบหก 3 ตัวสุดท้าย
```

```quiz
id: kernel-paging-pa
`PTE` บอกว่า `PFN = 0x1a2b3` และ offset ใน page คือ `0x7f0` `Physical Address` คือเท่าไหร่ ?
answer: 0x1a2b37f0 | 1a2b37f0
? `PFN * 0x1000 + offset` คือ `0x1a2b3000 + 0x7f0`
```

----
# Page Fault: ที่มาของ SIGSEGV

ในโค้ดเมื่อกี้มีบรรทัดนึงที่ดูไม่จำเป็นครับ คือ `strcpy(p, "hello")` ที่ comment ไว้ว่า "แตะ page ก่อน ไม่งั้นยังไม่มี physical page"

เพราะตอนเรา `malloc` หรือ `mmap` เนี่ย `Kernel` แค่ **จด** ไว้ว่า address ช่วงนี้เป็นของเราแล้วนะ แต่ยังไม่ได้หา RAM จริงมาให้ `PTE` ของ page นั้นยังมี `P = 0` อยู่เลย

แล้วพอเราแตะมันครั้งแรกจะเกิดอะไรขึ้น ?

![page fault](/images/pwnbook/kernel/fundamental/syscall-and-virtual-memory/page-fault.png "mov rax, [rax] ที่แตะ address ซึ่งยังไม่มี PTE")

```flow title="เมื่อ CPU แปลง address ไม่ได้"
CPU | เจอ `P = 0` หรือสิทธิ์ไม่พอ | ตอนเปิด Page Table
CPU | โยน `#PF` | เก็บ address นั้นไว้ใน `CR2`
--- เข้า kernel
kernel | อ่าน `CR2` แล้วเช็ค | process จอง address นี้ไว้ไหม
--- ถ้าจองไว้และมีสิทธิ์
+ kernel | ใส่ page ให้ แล้วรันซ้ำ | โปรแกรมไม่รู้ตัวด้วยซ้ำ
--- ถ้าไม่ได้จอง หรือไม่มีสิทธิ์
! kernel | ส่ง `SIGSEGV` | Segmentation fault
```

`#PF` (Page Fault) เป็น exception ชนิดนึงของ CPU ครับ พอเกิดขึ้น CPU จะหยุดโปรแกรมไว้แล้วกระโดดเข้า `Kernel` ให้มาดูว่าจะเอายังไงต่อ \
ถ้า address นั้นเป็นของที่ process จองไว้จริง `Kernel` ก็แค่หา physical page มาใส่ใน `PTE` แล้วให้ CPU รันคำสั่งเดิมซ้ำอีกรอบ รอบนี้ก็จะผ่าน

นี่คือที่มาของ `Segmentation fault` ที่เราเห็นกันมาตั้งแต่บทแรกครับ มันคือ `Page Fault` ที่ `Kernel` แก้ให้ไม่ได้

![segv](/images/pwnbook/kernel/fundamental/syscall-and-virtual-memory/segv.png "SIGSEGV มาได้สองทาง แต่ทั้งคู่เริ่มจาก #PF เหมือนกัน")

ซึ่งมันมาได้สองแบบ

- **ไม่มี page ตรงนั้น** เช่น dereference address `0` หรือ address มั่ว ๆ อย่าง `0x4141414141414141`
- **มี page แต่สิทธิ์ไม่พอ** เช่น เขียนลง page ที่เป็น read-only, รันโค้ดบน page ที่เป็น `NX` หรือ โค้ดฝั่ง `User` ไปแตะ page ที่ `U/S = 0`

> [!CAUTION]
> ทั้งหมดนี้คือกรณีที่คนทำพังเป็นโปรแกรมฝั่ง `User` นะครับ ถ้าเป็นโค้ดของ `Kernel` เองที่ไปแตะ address ที่แปลงไม่ได้ จะไม่มีใครมาส่ง `SIGSEGV` ให้ สิ่งที่ได้คือ `Kernel Oops` หรือ `Kernel Panic` แบบที่เล่าไปท้ายบทที่แล้ว

----
# Page เดียว สอง Address

ย้อนกลับไปที่ตาราง layout ของ kernel ครับ ผมบอกว่า `Direct map` คือที่ที่ `Kernel` map RAM **ทั้งเครื่อง** เอาไว้เรียงกันตั้งแต่ byte แรก

แปลว่าถ้าเรารู้ `Physical Address` เราจะรู้ address ฝั่ง kernel ของมันทันที

> `address ใน Direct map` = `จุดเริ่มของ Direct map` + `Physical Address`

![two addresses](/images/pwnbook/kernel/fundamental/syscall-and-virtual-memory/two-addresses.png "Physical page เดียวกัน มองเห็นได้จากสอง address (ตัวเลขในรูปเป็นเลขสมมติ)")

ลองเอาตัวเลขจากที่เรารันเมื่อกี้มาคิดดูครับ

| มองจาก | Address |
|:---|:---|
| RAM (`Physical Address`) | `0x283826010` |
| ฝั่ง `User` | `0x55deb923d010` |
| ฝั่ง `Kernel` ผ่าน `Direct map` | `0xffff888000000000 + 0x283826010 = 0xffff888283826010` |

คำว่า `hello` ก้อนเดียวกันบน RAM มี address ที่ใช้เข้าถึงได้ **สองตัว** ตัวนึงเป็นของ `User` อีกตัวเป็นของ `Kernel`

ฟังดูเหมือนเรื่องเล็ก ๆ แต่มันหมายความว่า ข้อมูลอะไรก็ตามที่เราวางไว้ใน memory ฝั่ง user ตัว `Kernel` เองก็มองเห็นมันผ่าน address ฝั่ง kernel ได้ด้วย เก็บเรื่องนี้ไว้ในใจก่อนครับ เดี๋ยวบทถัดไปจะเห็นว่ามันสำคัญยังไง

> [!NOTE]
> จุดเริ่มของ `Direct map` จะเป็น `0xffff888000000000` เฉพาะตอนที่ไม่ได้เปิด `KASLR` เท่านั้น ถ้าเปิดอยู่ค่านี้จะถูกสุ่มใหม่ทุกครั้งที่ boot เราเลยต้องหาทาง leak มันออกมาก่อน เหมือนที่ต้อง leak base address ในฝั่ง `Userspace`

----
# สรุป

- ทางเดียวที่ `User` จะเข้า `Kernel` ได้คือ `syscall` และ สิ่งที่ส่งเข้าไปได้มีแค่ตัวเลขกับข้อมูล
- ตอนเข้า kernel จะมีการ `swapgs`, สลับ stack และ เก็บ register ของ user ไว้ ขากลับต้องทำย้อนกลับให้ครบแล้วจบด้วย `iretq` หรือ `sysretq`
- address ที่เราเห็นทั้งหมดเป็น `Virtual Address` ครึ่งที่ address ต่ำเป็นของ `User` ครึ่งที่ address สูงเป็นของ `Kernel`
- CPU แปลง `Virtual Address` เป็น `Physical Address` ด้วยตาราง 4 ชั้น โดยเริ่มจาก `CR3`
- `PTE` เก็บทั้งตำแหน่งของ page และ สิทธิ์ของมัน bit `U/S` คือตัวที่กั้น `User` ออกจาก `Kernel`
- แปลง address ไม่ได้เมื่อไหร่จะเกิด `Page Fault` ถ้า `Kernel` แก้ให้ไม่ได้ก็กลายเป็น `SIGSEGV`
- RAM ทั้งเครื่องถูก map ไว้ใน `Direct map` ของ kernel physical page เดียวกันเลยมีได้สอง address

```quiz
id: kernel-us-bit
โค้ดใน Ring 3 พยายามอ่าน address `0xffffffff81000000` จะเกิดอะไรขึ้น ?
( ) อ่านได้ เพราะเป็น address ที่ถูกต้อง :: address ถูกต้องก็จริง แต่ page นั้นเป็นของ kernel
(x) เกิด Page Fault แล้ว process โดน `SIGSEGV`
( ) เครื่อง Kernel Panic :: Panic จะเกิดเมื่อโค้ดของ kernel เองเป็นคนทำพัง
? page ของ kernel มี `U/S = 0` โค้ดใน Ring 3 แตะแล้ว CPU จะโยน `#PF` และ kernel จะส่ง `SIGSEGV` ให้ process นั้น
```

บทถัดไปเราจะมาดูกันว่า ในเมื่อ `User` แตะ memory ของ `Kernel` ไม่ได้ แล้วกลับกันล่ะ ? `Kernel` แตะ memory ของ `User` ได้ไหม และ มันกลายเป็นระบบป้องกันอย่าง `SMEP`, `SMAP`, `KPTI` และ `KASLR` ได้ยังไงครับ
