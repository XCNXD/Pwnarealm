---
title: Kernel Security Mechanisms
order: 30
draft: true
description: SMEP, SMAP, KPTI และ KASLR ระบบป้องกันฝั่ง kernel ที่ต้องรู้จักก่อนเขียน exploit
cover: /images/pwnbook/kernel/fundamental/kernel-security-mechanisms/us-bit-smep-smap.png
date: 2026-12-25
---

# บทนำ

ฝั่ง `Userspace` เรามี `NX`, `Canary`, `PIE` และ `ASLR` คอยกวนใจเรากันมาตลอด ฝั่ง `Kernel` ก็มีระบบป้องกันของมันเหมือนกันครับ และ มีมากกว่าด้วย

บทนี้เราจะมาทำความรู้จักกับ 4 ตัวหลักที่จะเจอในโจทย์ kernel แทบทุกข้อ

| ชื่อ | กันอะไร |
|:---|:---|
| `SMEP` | `Kernel` **รัน**โค้ดที่อยู่ใน memory ของ `User` |
| `SMAP` | `Kernel` **อ่านหรือเขียน** memory ของ `User` |
| `KPTI` | `User` แอบอ่าน memory ของ `Kernel` ผ่านช่องโหว่ของ CPU |
| `KASLR` | คนโจมตีรู้ address ของ `Kernel` ล่วงหน้า |

แทนที่จะท่องทีละตัว ผมจะเล่าตามลำดับที่มันเกิดขึ้นมาครับ ว่าคนโจมตีทำอะไร แล้วคนป้องกันแก้เกมยังไง จะเข้าใจง่ายกว่าเยอะ

> [!NOTE]
> บทนี้ต่อจากเรื่อง `Page Table` และ bit `U/S` ใน[บทที่แล้ว](/pwnbook/kernel/fundamental/syscall-and-virtual-memory/) ถ้ายังไม่ได้อ่านแนะนำให้กลับไปอ่านก่อนนะครับ

----
# จุดเริ่มต้น: bit U/S

ทบทวนนิดนึงครับ ใน `PTE` ของทุก page จะมี bit ชื่อ `U/S` อยู่

- `U/S = 0` page นี้เป็นของ `Kernel` (Supervisor)
- `U/S = 1` page นี้เป็นของ `User`

![us bit, ret2usr, smep, smap](/images/pwnbook/kernel/fundamental/kernel-security-mechanisms/us-bit-smep-smap.png "ภาพรวมของสามหัวข้อถัดไป: ret2usr ทางซ้าย, การย้าย stack ไปฝั่ง user ทางขวา และ SMEP กับ SMAP ที่ออกมากัน")

ถ้าโค้ดฝั่ง `User` ไปแตะ page ที่ `U/S = 0` จะเกิด `Page Fault` แล้วโดน `SIGSEGV` อันนี้เรารู้กันแล้ว

แต่คำถามที่น่าสนใจกว่าคือ **กลับกันล่ะ ?** ถ้าโค้ดของ `Kernel` ไปแตะ page ที่ `U/S = 1` จะเกิดอะไรขึ้น

คำตอบในสมัยก่อนคือ **ไม่เกิดอะไรเลย** ครับ `Kernel` อยู่ Ring 0 มีสิทธิ์สูงสุด จะแตะ memory ของใครก็ได้ และ เรื่องทั้งหมดก็เริ่มจากตรงนี้

----
# ret2usr

สมมติว่าเราเจอช่องโหว่ใน driver ที่ทำให้คุม `rip` ของ `Kernel` ได้ คำถามเดียวกับตอนทำ `ret2win` เลยครับ **จะให้มันกระโดดไปไหนดี ?**

ในเมื่อ `Kernel` รันโค้ดจาก page ของ `User` ได้ เราก็ไม่ต้องไปหาอะไรในฝั่ง kernel ให้เหนื่อยเลย

```flow title="ret2usr"
User | `mmap` page ที่เป็น `rwx` | page นี้ `U/S = 1`
User | วางโค้ดของเราลงไป | เช่น โค้ดเปลี่ยนสิทธิ์เป็น `root`
User | trigger ช่องโหว่ใน driver
--- เข้า kernel
! Kernel | `rip` = address ของ page นั้น
! Kernel | รันโค้ดของเราใน Ring 0 | จบ
```

เทคนิคนี้เรียกว่า `ret2usr` (Return to User) ครับ ทั้งง่าย ทั้งไม่ต้อง leak อะไรเลย เพราะ page นั้นเราสร้างเอง address เท่าไหร่เรารู้อยู่แล้ว

> [!TIP]
> ถ้ามองดี ๆ มันคือ `ret2shellcode` ของฝั่ง kernel นั่นแหละครับ ต่างกันแค่ shellcode ไม่ได้อยู่บน stack แต่อยู่ใน memory ของโปรแกรมเราเอง

----
# SMEP

พอโดนแบบนี้เข้าไปเยอะ ๆ ก็เลยมีการเพิ่มกฎใหม่เข้าไปใน CPU ครับ

**`SMEP`** (Supervisor Mode Execution Prevention) ถ้า CPU กำลังอยู่ใน Ring 0 แล้วพยายาม **รัน** โค้ดจาก page ที่ `U/S = 1` จะเกิด `Page Fault` ทันที

- เปิดปิดด้วย bit 20 ของ register `CR4`
- `ret2usr` แบบตรง ๆ ใช้ไม่ได้อีกต่อไป

คุ้น ๆ ไหมครับ มันคือเรื่องเดียวกับ `NX` ในฝั่ง `Userspace` เลย พอรัน shellcode ไม่ได้ เราก็เปลี่ยนไปใช้ `ROP` แทน ฝั่ง kernel ก็เหมือนกัน เราจะเอา gadget จากโค้ดของ `Kernel` เองมาต่อกัน (บางคนเรียกว่า `kROP`)

> [!NOTE]
> ในเมื่อ `SMEP` เป็นแค่ bit เดียวใน `CR4` สมัยก่อนเลยมีท่าใช้ `ROP` เขียนค่าใหม่ลง `CR4` เพื่อปิดมันแล้วค่อย `ret2usr` ต่อ \
> แต่ตั้งแต่ Linux 5.3 เป็นต้นมา `Kernel` จะเช็คทุกครั้งที่มีการเขียน `CR4` ว่า bit พวกนี้โดนปิดไหม ท่านี้เลยใช้กับ kernel ใหม่ ๆ ไม่ได้แล้วครับ

----
# ย้าย stack ไปฝั่ง User

`SMEP` ห้ามแค่การ **รัน** ครับ ไม่ได้ห้ามการ **อ่าน** คนโจมตีเลยมองเห็นช่องว่างทันที

ปัญหาของการทำ `ROP` ในฝั่ง kernel คือ บ่อยครั้งเราคุมได้แค่ `rip` ตัวเดียว ไม่มีที่บน stack ของ kernel ให้วาง ROP chain ยาว ๆ

แต่ `ROP chain` เป็นแค่ **ข้อมูล** ไม่ใช่โค้ด เพราะฉะนั้น

```flow title="Stack pivot ไปฝั่ง User"
User | เตรียม ROP chain ไว้ใน memory | เป็นแค่ข้อมูล `rw-` ก็พอ
User | trigger ช่องโหว่ใน driver
--- เข้า kernel
! Kernel | `rip` = gadget ที่ย้าย `rsp` | เช่น `leave; ret`
! Kernel | `rsp` ชี้ไป memory ของ user
! Kernel | `ret` อ่าน chain ของเรา | gadget เป็นโค้ดของ kernel
```

gadget ทุกตัวที่ถูกรันอยู่ในโค้ดของ `Kernel` ทั้งหมด `SMEP` เลยไม่ว่าอะไร

นี่คือ `Stack Pivot` แบบเดียวกับที่ใช้ในฝั่ง `Userspace` ครับ `Kernel` รันแต่โค้ดของตัวเองก็จริง แต่ **ลำดับ** ของโค้ดที่รัน มันอ่านมาจาก memory ของเรา

----
# SMAP

ก็เลยต้องมีกฎข้อที่สองตามมาครับ

**`SMAP`** (Supervisor Mode Access Prevention) ถ้า CPU กำลังอยู่ใน Ring 0 แล้วพยายาม **อ่านหรือเขียน** page ที่ `U/S = 1` จะเกิด `Page Fault` ทันที

- เปิดปิดด้วย bit 21 ของ register `CR4`
- ROP chain, struct ปลอม หรือข้อมูลอะไรก็ตามที่เราอยากให้ `Kernel` ใช้ ต้องเอาไปวางไว้ใน **memory ของ kernel** ให้ได้ก่อน

| CPU อยู่ใน | ทำอะไร | กับ page ที่ | ผล |
|:---|:---|:---|:---|
| Ring 3 | อ่าน เขียน หรือรัน | `U/S = 0` | `Page Fault` (มีมาตั้งแต่แรก) |
| Ring 0 | รัน | `U/S = 1` | `Page Fault` เพราะ `SMEP` |
| Ring 0 | อ่านหรือเขียน | `U/S = 1` | `Page Fault` เพราะ `SMAP` |

> "อ้าว แล้วแบบนี้ `read` กับ `write` จะทำงานยังไง ? `Kernel` ก็ต้องอ่าน buffer ที่เราส่งเข้าไปไม่ใช่เหรอ"

ถูกต้องครับ `Kernel` ยังจำเป็นต้องแตะ memory ของ `User` อยู่ มันเลยมีประตูที่อนุญาตไว้โดยเฉพาะ คือ function กลุ่มนี้

```c
copy_from_user(kernel_buf, user_ptr, size);   // User → Kernel
copy_to_user(user_ptr, kernel_buf, size);     // Kernel → User
```

ข้างในสอง function นี้จะปิด `SMAP` ชั่วคราวด้วยคำสั่ง `stac` ก่อน copy และ เปิดกลับด้วยคำสั่ง `clac` ทันทีที่ copy เสร็จ โค้ดส่วนอื่นของ `Kernel` ที่ไป dereference pointer ของ `User` ตรง ๆ จะพังหมด

> [!IMPORTANT]
> จำชื่อ `copy_from_user` กับ `copy_to_user` ไว้ให้ดีครับ เวลา reverse driver ในโจทย์ สองตัวนี้คือจุดที่ข้อมูลของเราวิ่งเข้าออก kernel ช่องโหว่ส่วนใหญ่จะอยู่รอบ ๆ สองตัวนี้แหละ เช่น ส่ง `size` ที่ใหญ่เกิน buffer เข้าไป

> [!NOTE] จำเรื่อง "page เดียว สอง address" ได้ไหมครับ
> `SMAP` เช็คจาก bit `U/S` ของ address ที่ `Kernel` **ใช้** เข้าถึง แต่ข้อมูลที่เราวางไว้ในฝั่ง user มันมีอีก address นึงอยู่ใน `Direct map` ของ kernel ซึ่ง `U/S = 0` \
> ถ้าเรารู้ address ตัวนั้น `Kernel` ก็อ่านข้อมูลของเราได้โดยที่ `SMAP` ไม่ว่าอะไรเลย เทคนิคนี้มีชื่อว่า `ret2dir` ครับ ตอนนี้รู้ไว้แค่ว่ามันมีอยู่ก็พอ

----
# KPTI

ตัวถัดมาไม่ได้เกิดจากเทคนิคของคนเขียน exploit ครับ แต่เกิดจากช่องโหว่ของ **ตัว CPU เอง**

ต้นปี 2018 มีการเปิดเผยช่องโหว่ชื่อ `Meltdown` ซึ่งทำให้โปรแกรมฝั่ง `User` แอบ **อ่าน** memory ของ `Kernel` ได้ ทั้งที่ bit `U/S` ห้ามไว้

เล่าแบบสั้น ๆ คือ CPU สมัยใหม่จะแอบรันคำสั่งถัด ๆ ไปล่วงหน้าก่อนที่จะเช็คสิทธิ์เสร็จ พอเช็คแล้วไม่ผ่านมันก็ยกเลิกผลทิ้ง แต่ร่องรอยของสิ่งที่แอบอ่านยังค้างอยู่ใน cache ให้ตามเก็บได้

และ ที่มันอ่านได้ก็เพราะตอนนั้น memory ของ `Kernel` ทั้งหมดถูก map อยู่ใน `Page Table` เดียวกันกับของ `User` ตลอดเวลา (แค่ตั้ง `U/S = 0` ไว้)

![meltdown และ kpti](/images/pwnbook/kernel/fundamental/kernel-security-mechanisms/kpti.png "ก่อน KPTI ทั้ง User และ Kernel อยู่ใน Page Table ชุดเดียว หลัง KPTI แยกเป็นสองชุดแล้วสลับด้วย CR3")

วิธีแก้เลยตรงไปตรงมามากครับ ในเมื่อ bit `U/S` ไว้ใจไม่ได้ ก็ **ไม่ต้อง map ให้เห็นเลย**

**`KPTI`** (Kernel Page Table Isolation) ให้ทุก process มี `Page Table` **สองชุด**

| ชุด | ใช้ตอน | มองเห็นอะไร |
|:---|:---|:---|
| ของ `User` | CPU อยู่ใน Ring 3 | memory ของ `User` กับส่วนเล็ก ๆ ของ `Kernel` ที่จำเป็นสำหรับทางเข้าออก |
| ของ `Kernel` | CPU อยู่ใน Ring 0 | ทุกอย่าง แต่ memory ของ `User` จะถูกตั้งเป็น `NX` |

และ การสลับชุดก็คือการเปลี่ยนค่าใน `CR3` ทุกครั้งที่เข้าและออกจาก kernel นี่คือ `(cr3)` ที่เขียนไว้ข้าง `swapgs` ในรูปของบทที่แล้วนั่นเองครับ

## แล้วมันเกี่ยวกับเรายังไง

`KPTI` ไม่ได้ออกแบบมากันช่องโหว่แบบ memory corruption ที่เราเล่นกันก็จริง แต่มันส่งผลกับ exploit ของเราสองเรื่อง

- **`ret2usr` ตายสนิท** ต่อให้ไม่มี `SMEP` ก็ตาม เพราะใน `Page Table` ชุดของ `Kernel` memory ของ `User` เป็น `NX` ทั้งหมด
- **ขากลับยากขึ้น** จำได้ไหมครับว่าหลังยึด `rip` ได้ เราต้อง `swapgs` แล้ว `iretq` กลับออกมาเอง ถ้าเครื่องเปิด `KPTI` อยู่ เราต้องสลับ `CR3` กลับเป็นชุดของ `User` ด้วย

ถ้าลืมสลับจะเกิดอะไรขึ้น ? เราจะกลับมาถึง Ring 3 สำเร็จครับ แต่ CPU ยังใช้ `Page Table` ชุดของ `Kernel` อยู่ ซึ่งโค้ดของเราเป็น `NX` ผลคือ `SIGSEGV` ทันทีที่คำสั่งแรก ทั้งที่ตอนนั้นเราเป็น `root` ไปแล้ว 555

> [!TIP]
> ไม่ต้องเขียนโค้ดสลับ `CR3` เองนะครับ ใน `Kernel` มีโค้ดขากลับที่ทำให้ครบทุกอย่างอยู่แล้ว (สลับ `CR3`, `swapgs` และ `iretq`) คนส่วนใหญ่เรียกกันว่า `KPTI trampoline` เราแค่ให้ ROP chain ไปจบที่ตรงนั้นก็พอ ชื่อจริงของมันใน kernel คือ
>
> ```c
> swapgs_restore_regs_and_return_to_usermode
> ```

----
# KASLR

ตัวสุดท้ายเป็นตัวที่คุ้นเคยที่สุดครับ **`KASLR`** (Kernel Address Space Layout Randomization) ก็คือ `ASLR` ของฝั่ง `Kernel` นั่นเอง

ถ้าไม่เปิด `KASLR` โค้ดของ `Kernel` จะเริ่มที่ `0xffffffff81000000` ทุกครั้ง gadget ทุกตัว function ทุกตัว อยู่ที่เดิมตลอด พอเปิดแล้ว ตำแหน่งนี้จะถูกสุ่มใหม่ตอนเปิดเครื่อง

![kaslr](/images/pwnbook/kernel/fundamental/kernel-security-mechanisms/kaslr.png "ส่วนหน้าของ address เป็น f เสมอ ส่วนท้ายคงที่ ที่ถูกสุ่มจริง ๆ มีแค่ตรงกลาง")

แต่มันต่างจาก `ASLR` ที่เรารู้จักอยู่สามเรื่องครับ และ ทั้งสามเรื่องเป็นข่าวดีของเรา

**1. สุ่มน้อยกว่ามาก**

โค้ดของ `Kernel` จะอยู่ระหว่าง `0xffffffff80000000` ถึง `0xffffffffc0000000` เท่านั้น และ ต้องเริ่มที่ตำแหน่งที่หารด้วย `0x200000` (2 MB) ลงตัว นับดูแล้วมีตำแหน่งให้เลือกได้แค่ประมาณ **500 แบบ** หรือราว ๆ 9 bit เทียบกับ `ASLR` ฝั่ง user ที่สุ่มกัน 28 bit ถือว่าน้อยมาก

```stack title="Address ของโค้ด kernel ตอนเปิด KASLR"
bit 63-30 | คงที่ | address เลยขึ้นต้นด้วย `0xffffffff8` ถึง `0xffffffffb` เสมอ #dim
bit 29-21 | ส่วนที่ถูกสุ่ม | ประมาณ 9 bit #gold
bit 20-0 | offset ในโค้ดของ kernel | คงที่เสมอ #green
```

**2. Leak ตัวเดียวได้ทั้งหมด**

เหมือน `PIE` เลยครับ โค้ดทั้งก้อนถูกเลื่อนไปพร้อมกัน ระยะห่างระหว่าง function ไม่เปลี่ยน ถ้า leak address ของอะไรก็ได้ในโค้ดของ kernel มาได้ตัวเดียว ก็ลบ offset ออกแล้วได้ base ทันที

**3. สุ่มครั้งเดียวตอน boot**

`ASLR` ฝั่ง user สุ่มใหม่ทุกครั้งที่รันโปรแกรม แต่ `Kernel` ถูกโหลดแค่ครั้งเดียวตอนเปิดเครื่อง address ที่ leak มาได้เลยใช้ได้ไปจนกว่าจะ reboot และ ใช้ได้กับทุก process ด้วย

> [!CAUTION]
> ข่าวร้ายก็มีครับ `KASLR` ไม่ได้สุ่มแค่โค้ด จุดเริ่มของ `Direct map`, `vmalloc` และ `vmemmap` ในตาราง layout ของบทที่แล้วก็ถูกสุ่มด้วย และ สุ่ม **แยกกัน** กับโค้ด \
> แปลว่า leak address ของโค้ดมาได้ ก็ยังไม่รู้ว่า heap ของ kernel อยู่ตรงไหน ต้อง leak อีกตัวนึงแยกต่างหาก

```quiz
id: kernel-kaslr-base
leak address ของ function ตัวนึงใน kernel มาได้เป็น `0xffffffff9c6a1b20` และ รู้ว่า function นี้อยู่ห่างจากจุดเริ่มของโค้ด kernel `0x2a1b20` จุดเริ่มของโค้ด kernel อยู่ที่ไหน ?
( ) `0xffffffff81000000` :: นี่คือค่าตอนไม่เปิด KASLR
(x) `0xffffffff9c400000`
( ) `0xffffffff9c6a0000` :: แค่ปัดเศษทิ้งไม่ได้ ต้องลบ offset ของ function นั้นออก
? `0xffffffff9c6a1b20 - 0x2a1b20 = 0xffffffff9c400000` สังเกตว่าหารด้วย `0x200000` ลงตัวพอดี ถ้าคำนวณแล้วได้เลขที่ไม่ลงตัว แปลว่า offset น่าจะผิด
```

----
# ดูว่าโจทย์เปิดอะไรไว้บ้าง

ฝั่ง `Userspace` เรามี `checksec` ฝั่ง kernel ไม่มีคำสั่งเดียวจบแบบนั้นครับ แต่ดูได้จากสองที่

**ดูจากเครื่องที่รันอยู่**

```bash
cat /proc/cmdline                                        # option ที่ใส่ให้ kernel ตอน boot
grep -o -w -E 'smep|smap|pti' /proc/cpuinfo | sort -u    # ตัวไหนเปิดอยู่จะมีชื่อขึ้นมา
cat /sys/devices/system/cpu/vulnerabilities/meltdown     # ถ้าเปิด KPTI จะเขียนว่า Mitigation: PTI
```

**ดูจาก script ที่ใช้รัน QEMU**

โจทย์ kernel ใน CTF มักจะให้ script สำหรับเปิด QEMU มาด้วย ซึ่งบอกทุกอย่างไว้ในนั้นแล้วครับ

```bash title="ตัวอย่างบางส่วนของ run.sh"
qemu-system-x86_64 \
    -kernel bzImage \
    -initrd rootfs.cpio \
    -cpu kvm64,+smep,+smap \
    -append "console=ttyS0 kaslr pti=on"
```

| ระบบป้องกัน | เปิด | ปิด |
|:---|:---|:---|
| `SMEP` | มี `+smep` ใน `-cpu` | ไม่มี `+smep` (kernel รุ่นเก่าใช้ `nosmep` ใน `-append` ได้ด้วย) |
| `SMAP` | มี `+smap` ใน `-cpu` | ไม่มี `+smap` (kernel รุ่นเก่าใช้ `nosmap` ใน `-append` ได้ด้วย) |
| `KPTI` | `pti=on` | `pti=off` หรือ `nopti` |
| `KASLR` | `kaslr` | `nokaslr` |

> [!TIP]
> ตอนเริ่มหัดเขียน exploit แนะนำให้แก้ script ปิดทุกตัวก่อนครับ ทำให้ exploit ผ่านแบบไม่มีอะไรกัน แล้วค่อยเปิดกลับทีละตัว จะรู้เลยว่าแต่ละตัวทำให้เราต้องแก้ exploit ตรงไหน

----
# สรุป

| ระบบป้องกัน | เทียบกับฝั่ง Userspace | กัน | เราต้องทำยังไง |
|:---|:---|:---|:---|
| `SMEP` | `NX` | รันโค้ดใน memory ของ user | ใช้ `ROP` จากโค้ดของ kernel |
| `SMAP` | ไม่มี | อ่านเขียน memory ของ user | วาง ROP chain และข้อมูลไว้ใน memory ของ kernel |
| `KPTI` | ไม่มี | อ่าน memory ของ kernel จากฝั่ง user | ขากลับต้องสลับ `CR3` ด้วย (ใช้ `KPTI trampoline`) |
| `KASLR` | `ASLR` + `PIE` | รู้ address ล่วงหน้า | leak address ของ kernel ให้ได้ก่อน |

จะเห็นว่าทุกตัวไม่ได้ทำให้ exploit เป็นไปไม่ได้ครับ มันแค่บังคับให้เราต้องมี **ของเพิ่ม** เช่น leak หรือ ที่วางข้อมูลในฝั่ง kernel เหมือนกับที่ `NX` บังคับให้เราเปลี่ยนจาก shellcode ไปใช้ `ROP` นั่นแหละ

```quiz
id: kernel-mitigation-pivot
โจทย์เปิด `SMEP` แต่ไม่เปิด `SMAP` เราคุม `rip` ของ kernel ได้ แต่ไม่มีที่บน stack ของ kernel ให้วาง ROP chain ท่าไหนใช้ได้ ?
( ) วาง shellcode ไว้ใน memory ของ user แล้วกระโดดไปรัน :: นั่นคือ ret2usr ซึ่ง `SMEP` กันไว้
(x) วาง ROP chain ไว้ใน memory ของ user แล้วย้าย `rsp` ไปหา
( ) ทำอะไรไม่ได้เลย :: `SMEP` ห้ามแค่การรัน ไม่ได้ห้ามการอ่าน
? ROP chain เป็นข้อมูล ไม่ใช่โค้ด เมื่อไม่มี `SMAP` kernel ก็อ่านมันจาก memory ของ user ได้ ส่วน gadget ที่รันจริงอยู่ในโค้ดของ kernel ทั้งหมด
```

```quiz
id: kernel-mitigation-kpti
exploit ทำงานถูกทุกอย่าง process กลายเป็น `root` แล้ว แต่พอ `iretq` กลับมาที่ฝั่ง user กลับโดน `SIGSEGV` ทันที น่าจะลืมอะไร ?
( ) ลืมปิด `SMEP` :: `SMEP` มีผลเฉพาะตอน CPU อยู่ใน Ring 0
(x) ลืมสลับ `CR3` กลับเป็น Page Table ของ user
( ) ลืม leak address ของ kernel :: ถ้า address ผิด exploit จะพังตั้งแต่ก่อนได้ `root` แล้ว
? เครื่องเปิด `KPTI` อยู่ ใน Page Table ชุดของ kernel memory ของ user เป็น `NX` ทั้งหมด ต้องกลับผ่าน `KPTI trampoline` ที่สลับ `CR3` ให้ด้วย
```

ถึงตรงนี้เรารู้แล้วว่ามีอะไรขวางเราอยู่บ้างครับ บทถัดไปเราจะมาดูเรื่องสุดท้ายก่อนลงมือจริง คือ `Kernel` จัดการ memory บน heap ของมันยังไง
