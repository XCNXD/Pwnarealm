---
title: Windows Kernel Mitigations
order: 30
draft: true
description: SMEP, SMAP, KASLR, KVA Shadow, kCFG, HVCI แต่ละตัวกันอะไร กันไม่ได้อะไร และ เครื่องเราเปิดตัวไหนอยู่บ้าง
cover: /images/pwnbook/windows/kernel-fundamental/windows-kernel-mitigations/cover.png
author:
  name: Vicxyle
  url: https://github.com/accuratelyzVicxyle
---

# บทนำ

ในบท [Introduction to Windows Kernel Exploitation](/pwnbook/windows/kernel-fundamental/introduction-to-windows-kernel-exploitation/) ผมแปะตาราง mitigation ไว้แล้วบอกว่า "ไม่ต้องจำตอนนี้ก็ได้ เดี๋ยวเจอทีละตัว"

ถ้าทำบท `HEVD` มาถึงตรงนี้ เราเจอมันมาหลายตัวแล้วครับ `SMEP` ทำเราจอฟ้า `0xFC` `Stack Cookie` ทำเราจอฟ้า `0xF7` บทนี้เลยจะมารวบรวมให้ครบทีเดียว ว่าแต่ละตัว **ทำงานยังไง** **เราผ่านมันมาด้วยท่าไหน** และ **ตัวไหนที่ Lab ของเราปิดไว้** (ซึ่งแปลว่าถ้าเอา exploit ของเราไปรันบนเครื่องจริงจะเจออะไร)

ฝั่ง User เรามี [Windows Mitigations](/pwnbook/windows/fundamental/windows-mitigations/) ไปแล้ว หลายตัวในบทนี้คือญาติของมันครับ

| ฝั่ง User | ฝั่ง Kernel |
|:---|:---|
| `DEP` | `NonPagedPoolNx` + `SMEP` |
| `ASLR` | `KASLR` |
| `/GS` | `/GS` (ตัวเดียวกันเลย) |
| `CFG` | `kCFG` |
| - | `SMAP`, `KVA Shadow`, `PatchGuard`, `DSE`, `HVCI` |

----
# SMEP

**`Supervisor Mode Execution Prevention`** เป็นความสามารถของ CPU ครับ ไม่ใช่ของ Windows ถ้าเปิดไว้ CPU ที่อยู่ใน `Ring 0` จะ **ไม่ยอมรัน instruction ที่อยู่ใน page ของ User**

สวิตช์ของมันคือ bit ที่ 20 ของ register `CR4`

```memory
id: cr4
title: CR4 บนเครื่องของผม
caption: `CR4` = `0x3506f8` เก็บแบบ little endian ก็คือ `f8 06 35 00` bit ที่ 20 (`SMEP`) กับ bit ที่ 21 (`SMAP`) อยู่ใน byte ที่ 3 ทั้งคู่
[CR4] bytes
CR4 | f8 06 35 00
--- byte ที่ 3 คือ `0x35` = `0011 0101` ในเลขฐานสอง bit ที่ 4 ของ byte นี้คือ `SMEP` และ bit ที่ 5 คือ `SMAP`
CR4 #gold
--- `ROP` chain ของเรา (`pop rcx ; ret` → `mov cr4, rcx ; ret`) เขียน `0x2506f8` ลงไป ต่างจากเดิมแค่ bit เดียว
CR4 = f8 06 25 00 #red
--- shellcode ทำงานเสร็จแล้วก็เขียน `0x3506f8` กลับ เพราะ `PatchGuard` คอยเช็ค `CR4` อยู่
CR4 = f8 06 35 00 #green
```

| | |
|:---|:---|
| กันอะไร | `ret2usr` คือการให้ `Kernel` กระโดดมารัน shellcode ใน memory ของเรา |
| ถ้าโดน | จอฟ้า `ATTEMPTED_EXECUTE_OF_NOEXECUTE_MEMORY` (`0xFC`) |
| เราผ่านมายังไง | `ROP` ปิด bit 20 ของ `CR4` ([Stack Buffer Overflow](/pwnbook/windows/kernel-stack-based/hevd-stack-buffer-overflow/)) หรือ ไม่รัน shellcode เลย ([Arbitrary Write](/pwnbook/windows/kernel-data-only/hevd-arbitrary-write/)) |

> [!NOTE]
> ค่า `CR4` ผมอ่านมาจาก crash dump ครับ ใน `WinDbg` แบบ local (`kd -kl`) สั่ง `r cr4` แล้วมันตอบว่า `Bad register error`

# SMAP

**`Supervisor Mode Access Prevention`** คือพี่น้องของ `SMEP` ครับ `SMEP` ห้าม **รัน** ส่วน `SMAP` ห้าม **อ่าน และ เขียน** page ของ User จาก `Ring 0` สวิตช์คือ bit ที่ 21 ของ `CR4`

> 🤔 "เดี๋ยวนะ `CR4` ของเราคือ `0x3506f8` bit 21 ก็เปิดอยู่นี่ แล้วทำไมบท Type Confusion เราย้าย stack ไปอยู่ใน memory ของ User ได้ ?"

สังเกตดีครับ 555 ถ้า `SMAP` ทำงานเต็มที่ `ret` ตัวแรกหลัง pivot ต้องจอฟ้าไปแล้ว เพราะมันต้อง **อ่าน** stack ปลอมที่อยู่ใน page ของ User

คำตอบอยู่ที่ flag อีกตัวหนึ่งครับ ชื่อ `AC` (bit ที่ 18 ของ `RFLAGS`) CPU ออกแบบมาว่า **ถ้า `AC` = 1 `SMAP` จะหยุดทำงานชั่วคราว** เพราะ `Kernel` เองก็ต้องอ่าน buffer ของ User เป็นเรื่องปกติ (เช่นตอน `memcpy` ข้อมูลจาก `DeviceIoControl`)

```text title="WinDbg (crash dump 0xFC จากบท Stack Buffer Overflow)" "efl=00040206"
rip=fffff80772242b50 rsp=fffff38c99596c58 rbp=ffffdf8f8be230c0
iopl=0         nv up ei pl nz na po nc
cs=0010  ss=0018  ds=002b  es=002b  fs=0053  gs=002b             efl=00040206
```

`efl` = `0x40206` และ `0x40000` ก็คือ bit ที่ 18 พอดี dump นี้คือตอนที่เครื่องจอฟ้า `0xFC` ระหว่าง `IOCTL` ของเราครับ เพราะฉะนั้นแล้ว ณ ตอนนั้น `AC` เป็น 1 และ `SMAP` ไม่ได้กันอะไรเลย

| | |
|:---|:---|
| กันอะไร | `Kernel` อ่าน/เขียนข้อมูลใน memory ของ User โดยไม่ตั้งใจ (เช่น stack ปลอม, object ปลอม) |
| บน Lab ของเรา | bit เปิดอยู่ แต่ `AC` = 1 ระหว่างที่ `HEVD` ทำงาน เลยไม่มีผลกับ exploit ของเราเลยสักบท |

> [!NOTE]
> ผมยืนยันได้แค่สิ่งที่เห็นบนเครื่องตัวเองนะครับ คือ `CR4` bit 21 เปิด, `AC` = 1 ใน dump และ `Stack Pivot` ไป User ทำงานได้ ส่วน Windows จะบังคับ `SMAP` จริงจังในสถานการณ์ไหนบ้าง ผมไม่ได้ทดลองครับ

# KASLR

เหมือน `ASLR` ฝั่ง User ครับ ทุกครั้งที่ boot `ntoskrnl.exe` และ `Driver` ทุกตัวจะถูกวางที่ address ใหม่

ดูจาก exploit ของเราเองก็ได้ครับ ผมรันบทต่าง ๆ มาหลายรอบ base ของ `nt` ไม่เคยซ้ำกันเลย

| boot ครั้งที่ | `nt` | `HEVD.sys` |
|:---|:---|:---|
| 1 | `fffff80256a1b000` | `fffff8025d140000` |
| 2 | `fffff8054be1c000` | `fffff8056b270000` |
| 3 | `fffff80650c19000` | `fffff80656d90000` |

แต่ที่ผ่านมาเราไม่เคยต้องเหนื่อยกับมันเลย เพราะ Windows มี API ที่ **บอก base ของ `Kernel` ให้ตรง ๆ**

```c
EnumDeviceDrivers(drivers, sizeof(drivers), &needed);
u64 nt = (u64)drivers[0];
```

> 🤔 "ต้องเป็น Administrator หรือเปล่า ?"

ไม่ต้องครับ ผมสร้าง user ธรรมดาชื่อ `student` ขึ้นมา (ไม่ได้อยู่ใน group `Administrators`) แล้วรัน exploit ของบท [Arbitrary Write](/pwnbook/windows/kernel-data-only/hevd-arbitrary-write/) ดู

```text title="cmd (login เป็น student)" {1,3,5,10}
C:\pwn\hevd> whoami
ec2amaz-ah2ed2b\student

C:\pwn\hevd> whoami /groups | findstr Label
Mandatory Label\Medium Mandatory Level Label            S-1-16-8192

C:\pwn\hevd> exploit.exe whoami
[+] nt base                = fffff80650c19000
[+] PsInitialSystemProcess = nt + 0xd117e0
...
[+] token replaced
nt authority\system
```

user ธรรมดา (`Medium Integrity Level`) ก็ได้ base ของ `nt` และ ได้ `SYSTEM` เหมือนกันครับ

| | |
|:---|:---|
| กันอะไร | การเดา address ของ gadget, function และ ตัวแปร global ใน `Kernel` |
| ใครโดนกันจริง ๆ | Process ที่เป็น `Low Integrity Level` เช่น sandbox ของ browser API พวกนี้จะไม่ตอบ address ให้ |
| เราผ่านมายังไง | ถามตรง ๆ ด้วย `EnumDeviceDrivers` |

> [!WARNING] Windows 11 24H2
> Microsoft ประกาศว่าตั้งแต่ Windows 11 `24H2` API พวกนี้จะตอบ address ให้เฉพาะ Process ที่มี `SeDebugPrivilege` ครับ (ผมไม่มีเครื่อง `24H2` ให้ลอง) ถ้าเป็นแบบนั้นจริง exploit จาก user ธรรมดาต้องหา **Information Leak** จากบัคเอาเอง เหมือนที่เราทำในบท [Memory Disclosure](/pwnbook/windows/kernel-data-only/hevd-memory-disclosure/)

# KVA Shadow

ตัวนี้ผม **ปิดไว้** ใน Lab ครับ เลยต้องเล่าให้ฟังว่ามันคืออะไร

**`Kernel Virtual Address Shadow`** (ฝั่ง Linux เรียก `KPTI`) ถูกสร้างมาเพื่อกันช่องโหว่ `Meltdown` ของ CPU โดยแยก page table ออกเป็น 2 ชุด

| page table | ใช้ตอน | เห็นอะไรบ้าง |
|:---|:---|:---|
| ของ User | Process กำลังรันโค้ดตัวเอง | memory ของ User + `Kernel` แค่ส่วนเล็ก ๆ ที่ใช้เข้า/ออก `syscall` |
| ของ Kernel | อยู่ใน `Ring 0` | ทุกอย่าง แต่ **page ของ User ถูกตั้งเป็นรันไม่ได้** |

บรรทัดล่างคือสิ่งที่กระทบเราครับ ต่อให้ปิด `SMEP` ด้วย `ROP` ได้แล้ว page ของ shellcode เราก็ยัง **รันไม่ได้** อยู่ดี เพราะคนที่ห้ามไม่ใช่ `CR4` แล้ว แต่เป็น bit `NX` ใน page table

```flow title="shellcode ใน User space ต้องผ่านอะไรบ้าง"
! SMEP | `CR4` bit 20 | ผ่านได้ด้วย `ROP` เขียน `CR4`
! KVA Shadow | `NX` ใน page table ของ Kernel | ต้องแก้ page table ของ shellcode เอง (ต้องมี Arbitrary Write) ดูหลักการในบท PTE Overwrite
+ shellcode | Token Stealing |
```

| | |
|:---|:---|
| กันอะไร | `Meltdown` และ ผลพลอยได้คือ `ret2usr` ยากขึ้นอีกชั้น |
| บน Lab ของเรา | ปิดไว้ (ผมตั้ง `FeatureSettingsOverride` = `3` ใน registry ตอนเตรียม Lab) |
| บนเครื่องจริง | ขึ้นกับ CPU ครับ CPU รุ่นใหม่ที่ไม่มีช่องโหว่ `Meltdown` แล้ว Windows จะไม่เปิดให้ |

> [!CAUTION]
> exploit ทุกตัวในบท `Code Execution` ที่รัน shellcode ใน memory ของ User **ผมไม่ได้ทดสอบตอนเปิด `KVA Shadow`** นะครับ ถ้าเครื่องของคุณเปิดอยู่แล้วเจอจอฟ้า `0xFC` ทั้งที่ปิด `SMEP` แล้ว สาเหตุน่าจะเป็นตัวนี้ ส่วนท่า data-only ในบท `Arbitrary Read/Write` ไม่ได้รัน shellcode เลยไม่เกี่ยว

# Stack Cookie (/GS)

ตัวนี้เราทำไปเต็ม ๆ แล้วในบท [Stack Buffer Overflow (GS)](/pwnbook/windows/kernel-data-only/hevd-stack-buffer-overflow-gs/) ครับ

| | |
|:---|:---|
| กันอะไร | overflow บน stack ที่ทับ `Return Address` |
| ถ้าโดน | จอฟ้า `DRIVER_OVERRAN_STACK_BUFFER` (`0xF7`) |
| เราผ่านมายังไง | leak `__security_cookie` และ `rsp` แล้วเขียนค่าเดิมกลับ |

# NonPagedPoolNx

ญาติของ `DEP` ครับ สมัยก่อน `NonPagedPool` เป็น memory ที่ **รันได้** exploit เลยวาง shellcode ไว้ใน `Pool` แล้วกระโดดไปได้เลย (ไม่ติด `SMEP` ด้วยเพราะมันเป็น page ของ `Kernel`)

เราเห็นของจริงไปแล้วในบท [Introduction to Kernel Pool](/pwnbook/windows/kernel-fundamental/introduction-to-kernel-pool/) ว่า object ของ `HEVD` ที่ขอด้วย `NonPagedPool` แบบเก่า อยู่ใน page ที่มีสิทธิ์รัน ส่วน object ของ Windows เองอยู่ใน page ที่รันไม่ได้

| | |
|:---|:---|
| กันอะไร | การรัน shellcode ที่วางไว้ใน `Pool` |
| `Driver` สมัยใหม่ | ใช้ `NonPagedPoolNx` หรือ `ExAllocatePool2` ซึ่งรันไม่ได้เป็นค่าเริ่มต้น |

# kCFG

**`Kernel Control Flow Guard`** คือ `CFG` ฝั่ง `Kernel` ครับ ทุกครั้งที่จะ `call` ผ่าน pointer compiler จะแทรกโค้ดเช็คก่อนว่าปลายทางเป็น **ต้น function ที่ถูกต้อง** หรือเปล่า

ลองดูว่า `HEVD` เรียก `Callback` ยังไง

```asm title="WinDbg : HEVD!TriggerUninitializedMemoryStack"
    mov     rax,qword ptr [rsp+28h]
    test    rax,rax
    je      HEVD!TriggerUninitializedMemoryStack+0xd8
    call    rax                                     ; call ตรง ๆ ไม่มีการเช็คอะไรเลย
```

`call rax` เฉย ๆ เลยครับ เพราะ `HEVD` ไม่ได้ compile ด้วย `CFG` ถ้า compile ด้วย `CFG` เราจะเห็น `call` ไปที่ function เช็คของ `Kernel` แทน

| | |
|:---|:---|
| กันอะไร | การเปลี่ยน function pointer ให้ชี้ไปที่ gadget กลาง function (เช่น gadget pivot `mov esp, ... ; ret` ของเรา ซึ่งอยู่กลาง `MiObtainDynamicVa`) |
| กันไม่ได้อะไร | `ROP` ผ่าน `Return Address` (มันเช็คแค่ `call` กับ `jmp` ไม่ได้เช็ค `ret`) และ การชี้ไปที่ต้น function ตัวอื่นที่ถูกต้อง |
| กระทบบทไหน | [Type Confusion](/pwnbook/windows/kernel-stack-based/hevd-type-confusion/), [Use After Free](/pwnbook/windows/kernel-stack-based/hevd-use-after-free/), `Uninitialized Variable` ทั้ง 2 บท ถ้า `Driver` เป้าหมาย compile ด้วย `CFG` |

> [!NOTE]
> ผมไม่ได้ลอง compile `HEVD` ใหม่ด้วย `CFG` นะครับ ส่วนนี้มาจากเอกสารของ Microsoft ซึ่งบอกด้วยว่า `kCFG` จะบังคับเต็มรูปแบบก็ต่อเมื่อเปิด `HVCI`

# DSE และ PatchGuard

2 ตัวนี้ไม่ได้กันบัค แต่กัน **สิ่งที่คนโจมตีจะทำหลังจากนั้น** ครับ

| | DSE | PatchGuard (KPP) |
|:---|:---|:---|
| ชื่อเต็ม | `Driver Signature Enforcement` | `Kernel Patch Protection` |
| ทำอะไร | โหลดได้เฉพาะ `Driver` ที่มี signature ที่ Windows เชื่อ | สุ่มตรวจเป็นระยะว่า struct และ โค้ดสำคัญของ `Kernel` โดนแก้หรือเปล่า ถ้าเจอก็จอฟ้า `CRITICAL_STRUCTURE_CORRUPTION` (`0x109`) |
| กระทบเรายังไง | เราโหลด `HEVD.sys` ได้เพราะเปิด `Test Signing` ไว้ใน Lab | เป็นเหตุผลที่ shellcode ของเราต้องเขียน `CR4` กลับเป็นค่าเดิม |

> 🤔 "แล้วทำไม `Token Stealing` ถึงไม่โดน `PatchGuard` จับ ?"

เพราะ `Token` ของ Process เปลี่ยนได้เป็นเรื่องปกติของระบบอยู่แล้วครับ `PatchGuard` ดูของที่ **ไม่ควรเปลี่ยนเลย** เช่น โค้ดของ `Kernel`, ตาราง `syscall`, `IDT`, `MSR` บางตัว มันไม่ได้ (และ ไม่สามารถ) ตรวจทุก field ของทุก object

# HVCI และ VBS

ตัวสุดท้าย และ เป็นตัวที่เปลี่ยนเกมมากที่สุดครับ

ปกติ `Ring 0` คือสิทธิ์สูงสุด ใครได้รันโค้ดใน `Kernel` ก็ทำได้ทุกอย่าง **`Virtualization Based Security`** (`VBS`) เปลี่ยนกติกานี้โดยเอา hypervisor (`Hyper-V`) มาอยู่ **ใต้** `Kernel` อีกชั้น

```flow title="เมื่อเปิด VBS"
User | โปรแกรมทั่วไป | `Ring 3`
--- syscall
Kernel | ntoskrnl.exe และ Driver | `Ring 0` แต่ไม่ได้เป็นคนคุม page table ชั้นล่างสุดแล้ว
--- hypercall
+ Hypervisor | Hyper-V | คุมว่า page ไหนเขียนได้ page ไหนรันได้
```

**`Hypervisor-protected Code Integrity`** (`HVCI` หรือชื่อในหน้า Settings คือ `Memory Integrity`) ใช้ hypervisor ตัวนี้บังคับกฎ 2 ข้อ

1. page ของ `Kernel` จะ **เขียนได้ และ รันได้ พร้อมกันไม่ได้**
2. page จะรันได้ก็ต่อเมื่อโค้ดในนั้นผ่านการตรวจ signature แล้ว

และ เพราะคนบังคับคือ hypervisor ต่อให้เรามี Arbitrary Write ใน `Kernel` ก็ไปแก้กฎนี้ไม่ได้

| ท่าของเรา | เมื่อเปิด HVCI |
|:---|:---|
| shellcode ใน memory ของ User | รันไม่ได้ page นั้นไม่เคยผ่านการตรวจ signature |
| แก้ page table ให้ shellcode รันได้ | ไม่ได้ hypervisor ถือ page table อีกชุดที่เราแก้ไม่ถึง |
| `ROP` | ยังได้ (ใช้โค้ดที่มีอยู่แล้ว) แต่ถ้าเปิด `kCFG` ด้วย จุดเริ่มต้นจะหายากขึ้น |
| data-only (`Token Stealing` ผ่าน Arbitrary Write, แก้ `Privileges`) | **ยังได้** เพราะไม่ได้รันโค้ดใหม่เลย |

นี่คือเหตุผลที่ exploit สมัยใหม่พยายามจบแบบ data-only ครับ และ เป็นเหตุผลที่ผมแยกบท [Arbitrary Write](/pwnbook/windows/kernel-data-only/hevd-arbitrary-write/) กับ [Token Privileges](/pwnbook/windows/kernel-data-only/hevd-token-privileges/) ออกมาเป็น section ของตัวเอง

> [!NOTE]
> Lab ของเราไม่ได้เปิด `VBS` ครับ ตารางด้านบนผมสรุปจากหลักการทำงานของมัน ไม่ได้มาจากการทดลอง

# เช็คเครื่องตัวเอง

แค่ทฤษฎีเฉย ๆ อาจจะไม่เห็นภาพ เรามาดูของจริงกันดีกว่าครับ ว่าเครื่อง Lab ของผมเปิดอะไรอยู่บ้าง

**`VBS` / `HVCI`**

```powershell title="PowerShell"
PS> Get-CimInstance -ClassName Win32_DeviceGuard -Namespace root\Microsoft\Windows\DeviceGuard | fl VirtualizationBasedSecurityStatus,SecurityServicesRunning

VirtualizationBasedSecurityStatus    : 0
SecurityServicesRunning              : {0}
```

`VirtualizationBasedSecurityStatus` = `0` คือปิด (`2` คือกำลังทำงาน) และ ถ้า `HVCI` ทำงานอยู่ ใน `SecurityServicesRunning` จะมีเลข `2`

**`KVA Shadow`**

```text title="cmd"
C:\> reg query "HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management" /v FeatureSettingsOverride

    FeatureSettingsOverride    REG_DWORD    0x3
```

ค่า `3` คือผมสั่งปิดเอง ถ้าไม่มี value นี้เลย แปลว่า Windows ตัดสินใจเองตาม CPU

**`Kernel` debugger**

```text title="cmd"
C:\> bcdedit /enum {current} | findstr /i debug
debug                   Yes
```

**`SMEP` / `SMAP`** ดูจาก `CR4` ใน crash dump (ถ้าเคยจอฟ้ามาแล้ว เปิดไฟล์ใน `C:\Windows\Minidump` ด้วย `WinDbg` แล้วสั่ง `r cr4`)

สรุป Lab ของเราครับ

| Mitigation | Lab ของเรา | หมายเหตุ |
|:---|:---|:---|
| `SMEP` | เปิด | ผ่านด้วย `ROP` |
| `SMAP` | bit เปิด แต่ `AC` = 1 | ไม่มีผลกับเรา |
| `KASLR` | เปิด | ถามจาก `EnumDeviceDrivers` |
| `KVA Shadow` | **ปิด** (ผมปิดเอง) | เครื่องจริงอาจเปิด |
| `/GS` | เปิด (เฉพาะ function ที่ compiler ใส่ให้) | ผ่านด้วย leak |
| `kCFG` | `HEVD` ไม่ได้ compile ด้วย `CFG` | `Driver` จริงรุ่นใหม่มักเปิด |
| `DSE` | **ปิด** (`Test Signing`) | จำเป็นสำหรับโหลด `HEVD` |
| `PatchGuard` | เปิด | เราคืนค่า `CR4` ทุกครั้ง |
| `VBS` / `HVCI` | **ปิด** | Windows 11 เครื่องใหม่ ๆ เปิดเป็นค่าเริ่มต้น |

# สรุป

- Mitigation ของ `Kernel` แบ่งได้เป็น 3 กลุ่ม: **กันไม่ให้รู้ address** (`KASLR`), **กันไม่ให้คุม flow** (`/GS`, `kCFG`) และ **กันไม่ให้รันโค้ดของเรา** (`SMEP`, `KVA Shadow`, `NonPagedPoolNx`, `HVCI`)
- เกือบทุกตัวในกลุ่มที่ 3 ผ่านได้ด้วยการ **ไม่รันโค้ดของเราเลย** คือจบแบบ data-only
- Lab ของเราปิด `KVA Shadow`, `DSE` และ `VBS` เพื่อให้เรียนทีละเรื่องได้ง่าย exploit ในบทเรียนเลยไม่ได้ใช้ได้กับทุกเครื่องนะครับ
- สิ่งที่เหลือรอดเสมอคือ **บัคที่ให้อ่าน และ เขียน memory ของ `Kernel`** กับ **Information Leak** สองอย่างนี้คือของมีค่าที่สุดใน exploit สมัยใหม่

ประมาณนี้ครับ!
