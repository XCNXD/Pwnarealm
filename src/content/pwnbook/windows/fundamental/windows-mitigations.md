---
title: Windows Mitigations
order: 20
draft: false
description: กำแพงแต่ละชั้นที่ Windows เอามาขวางเราไว้
cover: /images/pwnbook/windows/fundamental/windows-mitigations/checksec.png
author:
  name: Vicxyle
  url: https://github.com/accuratelyzVicxyle
date: 2026-12-23
---

# บทนำ

บทที่แล้วผมแปะตาราง `Mitigation` ของ Windows ไว้ให้ดูผ่าน ๆ ไปแล้วรอบนึงนะครับ บทนี้เราจะมาไล่ดูกันทีละตัวเลยว่ามัน **ป้องกันอะไร**, **ทำงานยังไง** และ **หน้าตาจริง ๆ เป็นแบบไหน**

> "ทำไมต้องรู้ด้วยล่ะ ก็แค่ bypass ไปก็จบ ?"

ก็เพราะว่าเราจะ bypass อะไรไม่ได้เลยครับ ถ้าไม่รู้ว่ามันกันอะไรอยู่ 555

> [!NOTE]
> บทนี้ยังไม่มีการ exploit จริงจังนะครับ เป็นการทำความรู้จักกับกำแพงแต่ละชั้นก่อน ส่วนวิธีข้ามกำแพงผมจะบอกแค่ idea ไว้ แล้วไปลงมือกันในบทเรียนถัด ๆ ไป ^^
>
> ภาพทั้งหมดมาจาก `Windows Server 2022` (build 20348) และ `MSVC 19.44` เหมือนเดิมครับ

----
# checksec ของฝั่ง Windows

ฝั่ง Linux เรามี `pwn checksec` ให้ใช้ใช่ไหมครับ แต่บน Windows มันไม่มีมาให้ เพราะฉะนั้นแล้วผมเลยเขียน `checksec` ขึ้นมาใช้เองแบบง่าย ๆ ด้วย `dumpbin` ที่ติดมากับ `Visual Studio` ครับ

```bat title="checksec.bat"
@echo off
echo [*] %1
dumpbin /headers %1 | findstr /c:"Dynamic base" /c:"NX compatible" /c:"High Entropy" /c:"Control Flow Guard"
echo.
```

มันก็แค่ไปอ่าน field `DLL Characteristics` ใน `Optional Header` ที่เราเห็นกันใน `PE-bear` เมื่อบทที่แล้วนั่นแหละครับ

![checksec](/images/pwnbook/windows/fundamental/windows-mitigations/checksec.png "เทียบ 3 โปรแกรมที่ compile ด้วย flag ไม่เหมือนกัน")

| โปรแกรม | Compile ด้วย |
|:---|:---|
| `vuln.exe` | `/GS- /DYNAMICBASE:NO /FIXED` (ปิดทุกอย่างที่ปิดได้) |
| `vuln_safe.exe` | ไม่ใส่อะไรเลย (default) |
| `fp_cfg.exe` | `/guard:cf` |

> [!WARNING]
> สังเกตไหมครับว่า `/GS` (Stack Cookie) **ไม่มีอยู่ในนี้** \
> เพราะมันไม่ได้เป็น flag ใน header ครับ มันคือโค้ดที่ compiler แทรกเข้าไปในแต่ละ function เพราะฉะนั้นแล้วถ้าอยากรู้ว่ามีไหม ต้องเปิด Assembly ดูเอาเอง (เดี๋ยวได้เห็นกันข้างล่างครับ)

# ASLR

| | |
|:---|:---|
| ป้องกัน | การ hardcode address ลงไปใน payload |
| Flag | `/DYNAMICBASE` (เปิดเป็น default), `/HIGHENTROPYVA` |
| ฝั่ง Linux | `ASLR` + `PIE` |

`ASLR` ทำหน้าที่สุ่ม `Base Address` ของ `.exe`, `DLL`, `Stack` และ `Heap` เหมือนกับฝั่ง Linux เลยครับ แต่อย่างที่เราเห็นกันไปในบทที่แล้ว มันมีนิสัยที่ต่างออกไปอยู่เรื่องนึง

![aslr-before](/images/pwnbook/windows/fundamental/windows-mitigations/aslr-before.png "ก่อน Reboot")

![aslr-after](/images/pwnbook/windows/fundamental/windows-mitigations/aslr-after.png "หลัง Reboot")

ตัว `DLL` ของระบบจะถูกสุ่มแค่ **ครั้งเดียวตอน Boot** แล้วทุก Process ก็ใช้ address เดียวกันไปจนกว่าจะปิดเครื่องครับ

> [!TIP] idea ในการ bypass
> - หา `Info Leak` สักตัวนึง leak ทีเดียวใช้ได้ยาวจนกว่าเครื่องจะ reboot
> - หา module ที่ **ไม่ได้เปิด `ASLR`** (compile ด้วย `/DYNAMICBASE:NO`) แล้วไปหา gadget ในนั้นแทน โปรแกรมเก่า ๆ หรือ DLL ของ third-party ยังมีให้เห็นอยู่เรื่อย ๆ ครับ

# DEP

| | |
|:---|:---|
| ป้องกัน | การรัน shellcode บน `Stack` / `Heap` |
| Flag | `/NXCOMPAT` (เปิดเป็น default) |
| ฝั่ง Linux | `NX` |

`DEP` หรือ `Data Execution Prevention` ก็คือ `NX` ของฝั่ง Linux นั่นแหละครับ idea เดียวกันเป๊ะ คือ memory ส่วนที่เอาไว้เก็บ "ข้อมูล" จะต้องรัน "โค้ด" ไม่ได้

เรามาลองถาม `WinDbg` ดูกันครับว่า `Stack` กับ `.text` มี Permission อะไรบ้าง

![vprot](/images/pwnbook/windows/fundamental/windows-mitigations/vprot.png "`!vprot` ดู Permission ของ memory")

- [1] `rsp` (Stack) เป็น `PAGE_READWRITE` อ่านได้ เขียนได้ แต่ **รันไม่ได้**
- [2] ฟังก์ชัน `vuln` (อยู่ใน `.text`) เป็น `PAGE_EXECUTE_READ` อ่านได้ รันได้ แต่ **เขียนไม่ได้**

เพราะฉะนั้นแล้วเทคนิค `ret2shellcode` ที่เอา shellcode ไปวางไว้บน Stack แล้วกระโดดไปรัน ก็ใช้ไม่ได้ครับ

> [!TIP] idea ในการ bypass
> เหมือนฝั่ง Linux เลยครับ คือใช้ `ROP` \
> แต่แทนที่จะเรียก `mprotect` เราจะ `ROP` ไปเรียก **`VirtualProtect`** (เปลี่ยน Permission ของ memory) หรือ **`VirtualAlloc`** (ขอ memory ก้อนใหม่ที่รันได้) แล้วค่อยกระโดดไปหา shellcode ของเราแทน

# /GS (Stack Cookie)

| | |
|:---|:---|
| ป้องกัน | การเขียนทับ `Return Address` ด้วย `Stack Buffer Overflow` |
| Flag | `/GS` (เปิดเป็น default) |
| ฝั่ง Linux | `Stack Canary` |

ตัวนี้คือ `Stack Canary` ในชื่อของ Microsoft ครับ เรามาดู `vuln` ตัวเดิมที่ compile แบบ default กัน

![gs](/images/pwnbook/windows/fundamental/windows-mitigations/gs-cookie.png "`vuln` ที่มี `/GS`")

จะเห็นว่ามีโค้ดงอกขึ้นมาทั้งตอนต้น และ ตอนท้ายของ function เลย

- [1] `mov rax, [__security_cookie]` หยิบ cookie ที่เป็นค่าสุ่มมาจาก `.data`
- [2] `xor rax, rsp` เอาไป `XOR` กับ `rsp` ก่อน
- [3] `mov [rsp+40h], rax` แล้วค่อยวางไว้บน Stack ระหว่าง `buff` กับ `Return Address`
- [4] ก่อน `ret` ก็หยิบกลับมา `XOR` กับ `rsp` อีกรอบ แล้วส่งให้ `__security_check_cookie` ตรวจ

```stack title="Stack ของ vuln() เมื่อเปิด /GS"
rsp+0x00 | Shadow Space (0x20)
rsp+0x20 | buff[32]
* rsp+0x40 | Stack Cookie | `__security_cookie ^ rsp`
rsp+0x48 | (padding)
rsp+0x58 | Return Address
```

ถ้าเรา overflow จาก `buff` ไปให้ถึง `Return Address` ก็ต้องเหยียบ cookie ไปด้วยแน่นอน และ ถ้าค่ามันไม่ตรง โปรแกรมก็จะถูกปิดทิ้งทันทีครับ

![crash](/images/pwnbook/windows/fundamental/windows-mitigations/console-crash.png "`vuln.exe` (ไม่มี `/GS`) กับ `vuln_safe.exe` (มี `/GS`)")

`-1073740791` หรือ `0xC0000409` (`STATUS_STACK_BUFFER_OVERRUN`) ก็คือ `*** stack smashing detected ***` ของฝั่ง Windows นั่นเองครับ

> [!IMPORTANT] ต่างกับ Canary ของ Linux ตรงไหน ?
> | | Linux (`gcc`) | Windows (`/GS`) |
> |:---|:---|:---|
> | ค่าต้นทางเก็บที่ | `fs:0x28` (ของแต่ละ thread) | `__security_cookie` ใน `.data` ของแต่ละ module |
> | ค่าที่วางบน Stack | ค่าเดียวกันทุก function | `cookie ^ rsp` เพราะฉะนั้น **แต่ละ function ไม่เหมือนกัน** |
> | byte แรก | เป็น `\x00` เสมอ | ไม่จำเป็น |
>
> หมายความว่าต่อให้เรา leak cookie บน Stack ของ function นึงมาได้ ก็เอาไปใช้กับอีก function ตรง ๆ ไม่ได้นะครับ ต้องรู้ `rsp` ของมันด้วย

> [!TIP] idea ในการ bypass
> - leak cookie ออกมาก่อน (พร้อมกับ address ของ Stack) แล้วเขียนค่าที่ถูกต้องกลับเข้าไป
> - ไม่ไปยุ่งกับ `Return Address` เลย แต่ไปเขียนทับอย่างอื่นที่อยู่ **ก่อนถึง** cookie แทน เช่น ตัวแปรอื่น หรือ `Function Pointer`

# CFG (Control Flow Guard)

| | |
|:---|:---|
| ป้องกัน | การเขียนทับ `Function Pointer` / `vtable` แล้วกระโดดไปที่ที่ไม่ควรไป |
| Flag | `/guard:cf` (ต้องเปิดเอง) |
| ฝั่ง Linux | `CFI` (เช่น `clang -fsanitize=cfi`) |

จาก idea ข้างบน ถ้า `/GS` กันแค่ `Return Address` งั้นเราก็ไปเขียนทับ `Function Pointer` แทนสิ ?

แค่ทฤษฎีเฉย ๆ อาจจะไม่เห็นภาพ ผมเลยเขียนโปรแกรมเล็ก ๆ ขึ้นมาอีกตัวนึงครับ

```c {8,25,26}
// fp.c
#define _CRT_SECURE_NO_WARNINGS
#include <stdio.h>
#include <windows.h>

struct user {
    char name[16];
    void (*greet)(char *);
};

void hello(char *name) {
    printf("hello %s\n", name);
}

void win(char *name) {
    puts("hijacked!");
    ExitProcess(0);
}

int main() {
    struct user u;
    u.greet = hello;
    setvbuf(stdout, NULL, _IONBF, 0);
    printf("name? ");
    scanf("%s", u.name);
    u.greet(u.name);
    return 0;
}
```

`name` มีที่แค่ 16 bytes และ ถัดไปก็เป็น `greet` ที่เป็น `Function Pointer` พอดีเลย เพราะฉะนั้นแล้วถ้าเราใส่ `A` 16 ตัว ตามด้วย address ของ `win` เราก็เปลี่ยนปลายทางของ `u.greet()` ได้ โดยที่ไม่ต้องแตะ cookie หรือ `Return Address` เลยครับ

ผม compile ออกมา 2 ตัว คือ `fp.exe` (default) กับ `fp_cfg.exe` (เพิ่ม `/guard:cf`) แล้วลองโจมตีทั้งคู่ดู

![cfg](/images/pwnbook/windows/fundamental/windows-mitigations/cfg.png "`fp.exe` โดน hijack แต่ `fp_cfg.exe` โดนปิดทิ้ง")

`fp.exe` โดน `hijacked!` ไปเรียบร้อย ทั้ง ๆ ที่เปิดทั้ง `ASLR`, `DEP` และ `/GS` ครบเลยนะครับ \
แต่ `fp_cfg.exe` เงียบ แล้วจบด้วย `-1073740791` (`0xC0000409`) เหมือนตอนโดน `/GS` จับได้เลย

> [!NOTE] แล้วรู้ address ของ `win` ได้ยังไง ในเมื่อเปิด `ASLR` อยู่ ?
> จำได้ไหมครับว่า Base ของ `.exe` ไม่เปลี่ยนจนกว่าจะ reboot ผมก็เลยเปิด `WinDbg` ถาม `x fp!win` เอาตรง ๆ เลย 555 \
> (ในโลกจริงเราก็ต้องหา `Info Leak` มาใช้แทนนะครับ)

> 🤔 แล้ว CFG มันรู้ได้ยังไงว่าเรากระโดดไปผิดที่ ?

เรามาดู Assembly ตรงที่เรียก `u.greet()` เทียบกันครับ

```asm showLineNumbers=false {2,7}
; fp.exe
call    qword ptr [rsp+30h]

; fp_cfg.exe
mov     rax,qword ptr [rsp+20h]
lea     rcx,[rsp+28h]
call    qword ptr [fp_cfg!__guard_dispatch_icall_fptr]
```

`fp.exe` ก็ `call` ไปที่ pointer ตรง ๆ เลย แต่ `fp_cfg.exe` จะเอาปลายทางใส่ไว้ใน `rax` แล้วส่งให้ `__guard_dispatch_icall` ตรวจก่อนครับ

ตอน compile ตัว compiler จะจดรายชื่อ **"function ที่อนุญาตให้ถูกเรียกแบบ indirect ได้"** ใส่ไว้ในไฟล์ (หลัก ๆ คือ function ที่เคยถูกเอา address ไปใช้) แล้วตอนรัน Windows จะเอารายชื่อนี้ไปสร้างเป็น bitmap ไว้ ถ้าปลายทางใน `rax` ไม่ได้อยู่ในรายชื่อ โปรแกรมก็จะถูกปิดทิ้งทันที

ในโปรแกรมของเรา `hello` ถูกเอา address ไปใส่ใน `u.greet` เลยอยู่ในรายชื่อ แต่ `win` ไม่เคยมีใครเอา address ไปใช้เลยครับ เพราะฉะนั้นแล้วเลยโดนจับได้

> [!TIP] idea ในการ bypass
> - `CFG` เช็คแค่ว่าปลายทาง "อยู่ในรายชื่อไหม" ไม่ได้เช็คว่า "ใช่ตัวที่ควรจะเรียกรึเปล่า" เพราะฉะนั้นแล้วเรายังกระโดดไปหา function **ตัวอื่นที่อยู่ในรายชื่อ** ได้อยู่
> - `CFG` ดูแลแค่ `call` / `jmp` แบบ indirect (เรียกว่า `Forward Edge`) ไม่ได้ดูแล `ret` เลย ถ้าเรามีวิธีเขียนทับ `Return Address` ได้ `CFG` ก็ไม่ช่วยอะไรครับ

# CET Shadow Stack

| | |
|:---|:---|
| ป้องกัน | การเขียนทับ `Return Address` และ `ROP` |
| Flag | `/CETCOMPAT` (ต้องเปิดเอง และ CPU ต้องรองรับ) |
| ฝั่ง Linux | `Shadow Stack` (`-fcf-protection`) |

จาก idea ข้างบน `CFG` ไม่ได้ดูแล `ret` ใช่ไหมครับ ตัวที่มาปิดช่องนี้ก็คือ `CET Shadow Stack` (Microsoft เรียกว่า `Hardware-enforced Stack Protection`)

idea คือ CPU จะมี Stack **อีกอันนึง** ที่โปรแกรมเขียนเองไม่ได้ เอาไว้เก็บ `Return Address` โดยเฉพาะ

1. ทุกครั้งที่ `call` ตัว CPU จะ push `Return Address` ลงทั้ง Stack ปกติ และ `Shadow Stack`
2. ทุกครั้งที่ `ret` ก็จะเอาค่าจากทั้ง 2 ที่มาเทียบกัน
3. ถ้าไม่ตรงกัน (เพราะเราไป overflow ทับตัวบน Stack ปกติ) โปรแกรมก็จะถูกปิดทิ้ง

เพราะฉะนั้นแล้วทั้ง `ret2win` และ `ROP` ที่อาศัยการเขียนทับ `Return Address` ก็จะใช้ไม่ได้เลยครับ

> [!NOTE]
> ตัวนี้ผมไม่มีรูปให้ดูนะครับ เพราะมันต้องใช้ CPU ที่รองรับ `CET` (Intel Gen 11 / AMD Zen 3 ขึ้นไป) ซึ่งเครื่องที่ผมใช้เขียนบทนี้ไม่มี 😭

# Mitigation อื่น ๆ

นอกจากตัวหลัก ๆ ข้างบนแล้ว ก็ยังมีอีกหลายตัวที่เราจะได้ยินชื่อกันบ่อย ๆ ครับ

| ชื่อ | ทำอะไร |
|:---|:---|
| `SafeSEH` / `SEHOP` | ป้องกันการเขียนทับ `Exception Handler` บน Stack ซึ่งเป็นเทคนิคยอดฮิตบน 32-bit (บน x64 ตัว handler ไม่ได้อยู่บน Stack แล้ว) |
| `ACG` (Arbitrary Code Guard) | ห้าม Process สร้าง memory ที่รันได้ขึ้นมาใหม่ หรือ เปลี่ยน Permission ให้รันได้ ทำให้ `VirtualProtect` trick ใช้ไม่ได้ |
| `CIG` (Code Integrity Guard) | อนุญาตให้โหลดเฉพาะ `DLL` ที่ถูก sign โดย Microsoft |
| `Heap Hardening` | เข้ารหัส header ของ chunk, สุ่มลำดับการ allocate ใน `LFH` และ อื่น ๆ (เดี๋ยวได้เจอกันตอนเรียน Heap ครับ) |

> [!NOTE]
> `ACG` กับ `CIG` เป็น mitigation แบบ "ราย Process" ครับ โปรแกรมต้องขอเปิดเอง ซึ่งเรามักจะเจอใน Browser อย่าง `Edge` หรือ `Chrome`

# สรุป

| Mitigation | ฝั่ง Linux | ป้องกันอะไร | idea ในการ bypass |
|:---|:---|:---|:---|
| `ASLR` | `ASLR` / `PIE` | hardcode address | `Info Leak`, module ที่ไม่มี ASLR |
| `DEP` | `NX` | รัน shellcode บน Stack / Heap | `ROP` → `VirtualProtect` / `VirtualAlloc` |
| `/GS` | `Stack Canary` | เขียนทับ `Return Address` | leak cookie, เขียนทับอย่างอื่นแทน |
| `CFG` | `CFI` | เขียนทับ `Function Pointer` | เรียก function ที่อยู่ในรายชื่อ, ไปเล่น `Return Address` |
| `CET` | `Shadow Stack` | เขียนทับ `Return Address` / `ROP` | (ยากแล้วครับ 555) |

จะเห็นว่าแต่ละตัวมันกันคนละจุดกัน และ ถูกออกแบบมาให้ **อุดช่องของกันและกัน** ครับ เพราะฉะนั้นแล้ว Exploit บน Windows สมัยนี้เลยแทบไม่มีทางจบได้ด้วย bug ตัวเดียว

ประมาณนี้ครับ! เดี๋ยวเราจะได้ค่อย ๆ ข้ามกำแพงพวกนี้ไปทีละชั้นในบทเรียนถัด ๆ ไปนะครับ 555
