---
title: System Call
order: 50
draft: true
description: ประตูบานเดียวจาก User Mode เข้า Kernel ตามคำสั่ง syscall ตั้งแต่ stub ใน ntdll, MSR, KiSystemCall64, Trap Frame ไปจนถึง SSDT แล้วลองเรียก System Call เองโดยไม่ผ่าน ntdll
cover: /images/pwnbook/windows/internals/system-calls/sc.png
downloads:
  - name: win-internals.zip
    url: /downloads/pwnbook/windows/win-internals.zip
author:
  name: Vicxyle
  url: https://github.com/accuratelyzVicxyle
---

# บทนำ

โค้ดใน User Mode (`Ring 3`) ทำอะไรกับโลกภายนอกเองไม่ได้เลยครับ เปิดไฟล์ไม่ได้ ขอ memory ไม่ได้ พิมพ์ตัวอักษรขึ้นจอก็ไม่ได้ ทุกอย่างต้อง **ขอให้ `Kernel` ทำให้**

ช่องทางขอมีทางเดียวคือ **`System Call`** และ มันเป็นจุดที่เราเดินผ่านมาตลอดโดยไม่รู้ตัว

- `DeviceIoControl` ที่ใช้คุยกับ `HEVD` ทุกบท จบที่ System Call
- shellcode ใน `Kernel` ของเราต้อง "กลับ User Mode ให้เรียบร้อย" ก็คือการย้อนทางเดินของ System Call
- บัคใน `Kernel` ส่วนใหญ่เกิดที่ **ขอบ** ตรงนี้ ตอน `Kernel` รับข้อมูลจาก User แล้วเชื่อมากไป

บทนี้เราจะเดินตาม `WriteFile` 1 ครั้ง จากโปรแกรมของเราลงไปจนถึง function ใน `Kernel` ครับ

----
# ทางเดินทั้งหมด

```flow title="printf 1 ครั้ง"
sc.exe | `printf` → `C Runtime` → `WriteFile` | Win32 API
KERNELBASE.dll | `WriteFile` ตรวจ parameter แปลงรูปแบบ | ยังเป็น User Mode
ntdll.dll | `NtWriteFile` ใส่เลข `8` ใน `eax` แล้ว `syscall` | stub ยาว 24 byte
--- ข้ามจาก Ring 3 ไป Ring 0
* nt!KiSystemCall64 | สลับ Stack, เก็บ register ลง `Trap Frame` | ประตูทางเข้า
nt!KiServiceTable | เปิดตารางช่องที่ `8` | `SSDT`
+ nt!NtWriteFile | function ตัวจริงใน `Kernel` | ส่งต่อให้ `I/O Manager`
```

ผมตั้ง breakpoint ที่ `ntdll!NtWriteFile` แล้วดู Call Stack ตอน `printf` ทำงาน (ตัด frame ของ `C Runtime` ตรงกลางออก)

```text title="WinDbg" {3,4}
0:000> k
Child-SP          RetAddr           Call Site
00000018`ef6fdd98 00007ffe`0e94433b ntdll!NtWriteFile
00000018`ef6fdda0 00007ff6`da45ea71 KERNELBASE!WriteFile+0x7b
00000018`ef6fde10 00007ff6`da45f14e sc!write_text_ansi_nolock+0xb9
00000018`ef6ff280 00007ff6`da45eefb sc!_write_nolock+0x23e
...
00000018`ef6ffac0 00007ff6`da411381 sc!_vfprintf_l+0x3e
00000018`ef6ffb00 00007ff6`da411217 sc!printf+0x41
00000018`ef6ffb40 00007ff6`da411654 sc!main+0x117
```

# stub ใน ntdll

function ตระกูล `Nt...` ใน `ntdll.dll` ไม่มี logic อะไรเลยครับ ทุกตัวหน้าตาเหมือนกันหมด ต่างกันแค่ตัวเลขตัวเดียว

```asm title="WinDbg" {3,4,7}
0:000> u ntdll!NtWriteFile L9
ntdll!NtWriteFile:
00007ffe`10ec0470 4c8bd1          mov     r10,rcx
00007ffe`10ec0473 b808000000      mov     eax,8
00007ffe`10ec0478 f604250803fe7f01 test    byte ptr [SharedUserData+0x308 (00000000`7ffe0308)],1
00007ffe`10ec0480 7503            jne     ntdll!NtWriteFile+0x15 (00007ffe`10ec0485)
00007ffe`10ec0482 0f05            syscall
00007ffe`10ec0484 c3              ret
00007ffe`10ec0485 cd2e            int     2Eh
00007ffe`10ec0487 c3              ret
```

| บรรทัด | ทำอะไร |
|:---|:---|
| `mov r10, rcx` | ย้าย argument ตัวแรกไปไว้ที่ `r10` (เดี๋ยวจะรู้ว่าทำไม) |
| `mov eax, 8` | **System Call Number** ของ `NtWriteFile` |
| `test byte ptr [7ffe0308], 1` | เช็ค flag ใน `KUSER_SHARED_DATA` ว่าต้องใช้ทางเก่า (`int 2Eh`) ไหม บนเครื่อง Lab ค่านี้เป็น `0` |
| `syscall` | กระโดดเข้า `Kernel` |

argument ที่เหลือ (`rdx`, `r8`, `r9` และ บน Stack) ถูกปล่อยไว้ตามเดิมตาม calling convention ปกติ

## syscall ทำอะไร

`syscall` เป็นคำสั่งของ CPU ครับ ไม่ใช่ของ Windows มันทำ 4 อย่างในคำสั่งเดียว

1. เก็บ address ของคำสั่งถัดไปไว้ใน **`rcx`** (จะได้รู้ว่าต้องกลับมาที่ไหน)
2. เก็บ `rflags` ไว้ใน **`r11`**
3. เปลี่ยน `cs` และ `ss` เป็นของ `Ring 0`
4. กระโดดไปที่ address ที่เก็บอยู่ใน register พิเศษชื่อ **`LSTAR`**

ข้อ 1 คือคำตอบของ `mov r10, rcx` ครับ `syscall` **ทับ `rcx`** ซึ่งเป็น argument ตัวแรก เลยต้องย้ายหนีไป `r10` ก่อน

สังเกตว่า `syscall` **ไม่ได้เปลี่ยน `rsp`** และ ไม่ได้ push อะไรเลย ตอนเข้าไปถึง `Kernel` เรายังถือ Stack ของ User อยู่

## MSR

`LSTAR` เป็น register ประเภท `MSR` (Model Specific Register) อ่านเขียนได้เฉพาะจาก `Ring 0` ด้วยคำสั่ง `rdmsr` / `wrmsr`

```text title="WinDbg" {2,3,5,7}
lkd> rdmsr c0000082
msr[c0000082] = fffff801`1785f700
lkd> ln fffff801`1785f700
(fffff801`1785f700)   nt!KiSystemCall64
lkd> rdmsr c0000081
msr[c0000081] = 00230010`00000000
lkd> rdmsr c0000084
msr[c0000084] = 00000000`00004700
```

| `MSR` | เลข | ค่า | ความหมาย |
|:---|:---|:---|:---|
| `LSTAR` | `0xC0000082` | `nt!KiSystemCall64` | ที่ที่ `syscall` กระโดดไป |
| `STAR` | `0xC0000081` | `0023` / `0010` | ค่า `cs` / `ss` ของ 2 ฝั่ง: เข้า `Kernel` ใช้ `cs = 0x10` ส่วนขากลับใช้ `cs = 0x33`, `ss = 0x2b` |
| `SFMASK` | `0xC0000084` | `0x4700` | bit ของ `rflags` ที่ถูกปิดตอนเข้า รวมถึง `IF` (`0x200`) แปลว่า **interrupt ถูกปิด** ทันทีที่เข้า `Kernel` |

> [!NOTE]
> บนเครื่องที่เปิด `KVA Shadow` (mitigation ของ Meltdown) `LSTAR` จะชี้ไปที่ `nt!KiSystemCall64Shadow` แทน ซึ่งต้องสลับ `CR3` ก่อนถึงจะเห็น `Kernel` ทั้งตัว ส่วนเครื่อง Lab ของเราชี้ไปที่ `KiSystemCall64` ตรง ๆ ตามที่เคยดูกันในบท [Windows Kernel Mitigations](/pwnbook/windows/kernel-fundamental/windows-kernel-mitigations/)

# KiSystemCall64

นี่คือโค้ดบรรทัดแรก ๆ ที่รันใน `Ring 0` ครับ

```asm title="WinDbg" {3,4,5,6,7,8,9,10}
lkd> u nt!KiSystemCall64 L12
nt!KiSystemCall64:
fffff801`1785f700 0f01f8          swapgs
fffff801`1785f703 654889242510000000 mov   qword ptr gs:[10h],rsp
fffff801`1785f70c 65488b2425a8010000 mov   rsp,qword ptr gs:[1A8h]
fffff801`1785f715 6a2b            push    2Bh
fffff801`1785f717 65ff342510000000 push    qword ptr gs:[10h]
fffff801`1785f71f 4153            push    r11
fffff801`1785f721 6a33            push    33h
fffff801`1785f723 51              push    rcx
...
fffff801`1785f73e 498bca          mov     rcx,r10
fffff801`1785f741 4883ec08        sub     rsp,8
fffff801`1785f745 55              push    rbp
fffff801`1785f746 4881ec58010000  sub     rsp,158h
```

| คำสั่ง | ทำอะไร |
|:---|:---|
| `swapgs` | สลับ base ของ `gs` จาก `TEB` เป็น **`_KPCR`** (ข้อมูลประจำ CPU) |
| `mov gs:[10h], rsp` | ฝาก `rsp` ของ User ไว้ที่ `_KPCR.UserRsp` |
| `mov rsp, gs:[1A8h]` | โหลด **Kernel Stack** ของ thread นี้ (`_KPRCB.RspBase`) |
| `push 2Bh` ... `push rcx` | เก็บ `ss`, `rsp`, `rflags` (จาก `r11`), `cs`, `rip` (จาก `rcx`) ของฝั่ง User |
| `mov rcx, r10` | เอา argument ตัวแรกกลับมาไว้ที่เดิม |
| `sub rsp, 158h` | จองที่สำหรับ register ที่เหลือ |

offset `0x10` และ `0x1A8` เช็คได้จาก struct ครับ

```text title="WinDbg"
lkd> dt nt!_KPCR UserRsp Prcb
   +0x010 UserRsp : Uint8B
   +0x180 Prcb    : _KPRCB
lkd> dt nt!_KPRCB RspBase CurrentThread
   +0x008 CurrentThread : Ptr64 _KTHREAD
   +0x028 RspBase       : Uint8B
```

`0x180 + 0x28` = `0x1A8` พอดี

จุดนี้คือตอนที่ thread สลับจาก User Stack มาใช้ Kernel Stack ขนาด 28 KB ที่เราเจอในบท [Process และ Thread](/pwnbook/windows/internals/processes-and-threads/) ครับ

## Trap Frame

ของที่ถูก push ทั้งหมดรวมกันคือ struct ชื่อ **`_KTRAP_FRAME`** ขนาด `0x190` byte

```c
5 push (0x28) + sub 8 + push rbp (8) + sub 0x158 = 0x190
```

มันคือ **ภาพถ่ายของ thread ฝั่ง User** ณ วินาทีที่เข้า `Kernel` ผมไปดู Trap Frame ของ thread ที่กำลัง `Sleep` อยู่จากบทที่แล้ว

```text title="WinDbg"
lkd> dt nt!_KTRAP_FRAME ffffed83fde0f420 Rip Rsp SegCs SegSs EFlags Rax
   +0x030 Rax    : 0x34
   +0x168 Rip    : 0x00007fff`89580a04
   +0x170 SegCs  : 0x33
   +0x178 EFlags : 0x246
   +0x180 Rsp    : 0x000000a1`ba8ff738
   +0x188 SegSs  : 0x2b
```

```stack title="ท้าย Trap Frame บน Kernel Stack"
+0x188 | SegSs = 0x2b | `push 2Bh`
+0x180 | Rsp = 0xa1ba8ff738 | `rsp` ของ User
+0x178 | EFlags = 0x246 | จาก `r11`
+0x170 | SegCs = 0x33 | `push 33h`
* +0x168 | Rip = 0x7fff89580a04 | จาก `rcx` คือคำสั่ง `ret` ถัดจาก `syscall` ใน `ntdll`
+0x030 | Rax = 0x34 | System Call Number (`NtDelayExecution`)
```

`cs = 0x33` และ `ss = 0x2b` คือค่าของ `Ring 3` (2 bit ล่างเป็น `3`) ตรงกับที่ `STAR` บอก

ขากลับ `Kernel` ก็แค่ย้อนขั้นตอน: โหลด register คืนจาก Trap Frame, `swapgs` กลับ แล้วใช้คำสั่ง `sysret` ซึ่งเอา `rcx` ไปใส่ `rip` และ `r11` ไปใส่ `rflags`

> [!IMPORTANT] ทำไม shellcode ใน Kernel ต้องระวังขากลับ
> ถ้าเรายึด `rip` ใน `Kernel` ได้ (เช่นบท [HEVD Stack Buffer Overflow](/pwnbook/windows/kernel-stack-based/hevd-stack-buffer-overflow/)) หลังขโมย Token เสร็จ เราต้องพา thread กลับ User Mode ให้ได้โดยไม่ทำอะไรพัง ซึ่งก็คือ ต้องให้ `Kernel` เดินกลับมาใช้ Trap Frame นี้ตามปกติ หรือ ไม่ก็ทำแทนมันเองทั้งหมด (`swapgs` + `sysret` / `iretq`) ถ้าลืม `swapgs` สักตัว `gs` จะชี้ผิดที่ และ จอฟ้าในไม่กี่คำสั่ง

# SSDT

ได้เลข `8` มาแล้ว `Kernel` รู้ได้ยังไงว่าต้องเรียก function ไหน ? มันเปิดตารางชื่อ **`SSDT`** (System Service Descriptor Table)

```text title="WinDbg" {2,4,5}
lkd> dps nt!KeServiceDescriptorTable L4
fffff801`182188c0  fffff801`174db930 nt!KiServiceTable
fffff801`182188c8  00000000`00000000
fffff801`182188d0  00000000`000001de
fffff801`182188d8  fffff801`174dc0ac nt!KiArgumentTable
```

- `KiServiceTable` คือตัวตาราง
- `0x1de` คือจำนวน System Call ทั้งหมด (478 ตัว)

แต่ในตารางไม่ได้เก็บ pointer 8 byte ครับ มันเก็บเป็น **เลข 4 byte ที่เข้ารหัสไว้**

```text title="WinDbg" {2,4}
lkd> dd nt!KiServiceTable+8*4 L1
fffff801`174db950  05eabd05
lkd> ln nt!KiServiceTable+(dwo(nt!KiServiceTable+8*4)>>>4)
(fffff801`17ac6500)   nt!NtWriteFile
```

```c
entry    = 0x05eabd05
address  = KiServiceTable + (entry >> 4)     // 0x5eabd0 = ระยะห่างจากต้นตาราง
arg บน Stack = entry & 0xf                    // 5 ตัว
```

`NtWriteFile` รับ 9 argument ครับ 4 ตัวแรกมาทาง register อีก **5 ตัว** อยู่บน Stack ของ User ซึ่ง `Kernel` ต้อง copy ข้ามมาไว้บน Kernel Stack เอง 4 bit ล่างบอกว่าต้อง copy กี่ตัว

| เลข | entry | Function | arg บน Stack |
|:---|:---|:---|:---|
| `0x07` | `05d48c06` | `nt!NtDeviceIoControlFile` | 6 (ทั้งหมด 10) |
| `0x08` | `05eabd05` | `nt!NtWriteFile` | 5 (ทั้งหมด 9) |
| `0x0f` | `05cfce00` | `nt!NtClose` | 0 (ทั้งหมด 1) |
| `0x55` | `06348f07` | `nt!NtCreateFile` | 7 (ทั้งหมด 11) |

> [!TIP]
> มีตารางที่ 2 ด้วยครับ `KeServiceDescriptorTableShadow` มี entry เพิ่มอีกชุดสำหรับ `win32k.sys` (ระบบหน้าต่าง และ กราฟิก) ซึ่งบนเครื่องนี้มี `0x5b1` ตัว (1457 ตัว เยอะกว่าของ `nt` 3 เท่า) System Call ที่เลขตั้งแต่ `0x1000` ขึ้นไปจะไปลงตารางนั้น และ เพราะมันเยอะ และ เก่า `win32k` เลยเป็นแหล่งบัค `Kernel` อันดับต้น ๆ มาตลอด

## Hook ที่หายไป

สมัย Windows XP 32-bit โปรแกรม antivirus และ rootkit ชอบ **แก้ pointer ใน `SSDT`** ให้ชี้มาที่โค้ดของตัวเองครับ จะได้ดักทุก System Call ได้

บน x64 ทำแบบนั้นไม่ได้แล้ว เพราะ `PatchGuard` (Kernel Patch Protection) คอยตรวจตารางนี้เป็นระยะ ถ้าเจอว่าถูกแก้ก็จอฟ้าทันที (bugcheck `0x109`) ผู้ผลิต security product เลยต้องย้ายไปใช้ callback ที่ Windows เปิดให้ลงทะเบียนอย่างเป็นทางการแทน

# เรียก System Call เอง

ถ้า stub ใน `ntdll` มีแค่ 4 คำสั่ง เราก็เขียนเองได้สิ ?

ได้ครับ `sc.c` ทำ 2 อย่าง: อ่านเลข System Call ออกมาจาก stub ใน `ntdll` แล้วสร้าง stub ของตัวเองใน memory ที่ `VirtualAlloc` มา

```c title="sc.c" {12,20,44,45}
#include <windows.h>
#include <stdio.h>
#include <string.h>

typedef struct { union { LONG Status; PVOID Pointer; }; ULONG_PTR Information; } IO_STATUS;
typedef LONG (*NtWriteFile_t)(HANDLE, HANDLE, PVOID, PVOID, IO_STATUS *, PVOID, ULONG, PLARGE_INTEGER, PULONG);
typedef LONG (*NtClose_t)(HANDLE);

// เลข syscall อยู่ใน stub ของ ntdll : 4c 8b d1 b8 <เลข 4 byte>
DWORD number_of(const char *name) {
    unsigned char *p = (unsigned char *)GetProcAddress(GetModuleHandleA("ntdll.dll"), name);
    return *(DWORD *)(p + 4);
}

// stub ของเราเอง ไม่ผ่าน ntdll เลย
void *make_stub(DWORD number) {
    unsigned char code[] = {
        0x4c, 0x8b, 0xd1,               // mov r10, rcx
        0xb8, 0, 0, 0, 0,               // mov eax, <number>
        0x0f, 0x05,                     // syscall
        0xc3                            // ret
    };
    void *p = VirtualAlloc(NULL, 0x1000, MEM_COMMIT | MEM_RESERVE, PAGE_EXECUTE_READWRITE);
    memcpy(code + 4, &number, 4);
    memcpy(p, code, sizeof(code));
    return p;
}

int main(void) {
    const char *names[] = { "NtWriteFile", "NtClose", "NtCreateFile", "NtOpenProcess", "NtAllocateVirtualMemory",
                            "NtProtectVirtualMemory", "NtQuerySystemInformation", "NtDeviceIoControlFile" };
    char msg[] = "hello from a raw syscall\n";
    IO_STATUS io;
    NtWriteFile_t my_write;
    NtClose_t my_close;
    int i;
    setvbuf(stdout, NULL, _IONBF, 0);

    for (i = 0; i < 8; i++) printf("%-26s = %#lx\n", names[i], number_of(names[i]));

    my_write = (NtWriteFile_t)make_stub(number_of("NtWriteFile"));
    my_close = (NtClose_t)make_stub(number_of("NtClose"));

    printf("NtWriteFile -> %#lx\n", my_write(GetStdHandle(STD_OUTPUT_HANDLE), NULL, NULL, NULL, &io, msg, sizeof(msg) - 1, NULL, NULL));
    printf("NtClose(0x1234) -> %#lx\n", my_close((HANDLE)0x1234));
    return 0;
}
```

![sc](/images/pwnbook/windows/internals/system-calls/sc.png "เลข System Call ของ build 20348 และ ผลของการเรียกเองโดยไม่ผ่าน ntdll")

```text title="sc.exe" {9,10,11}
NtWriteFile                = 0x8
NtClose                    = 0xf
NtCreateFile               = 0x55
NtOpenProcess              = 0x26
NtAllocateVirtualMemory    = 0x18
NtProtectVirtualMemory     = 0x50
NtQuerySystemInformation   = 0x36
NtDeviceIoControlFile      = 0x7
hello from a raw syscall
NtWriteFile -> 0
NtClose(0x1234) -> 0xc0000008
```

ข้อความ `hello from a raw syscall` ขึ้นจอได้โดยไม่มี `kernel32`, `KERNELBASE` หรือ stub ของ `ntdll` เกี่ยวข้องเลยครับ ^^

> [!WARNING]
> **เลข System Call ไม่คงที่** มันเปลี่ยนได้ทุก build ของ Windows (Microsoft เพิ่ม function ใหม่แล้วเลขก็เลื่อน) ตัวเลขในตารางนี้ใช้ได้กับ build 20348 เท่านั้น นี่คือเหตุผลที่โปรแกรมปกติต้องเรียกผ่าน `ntdll` เสมอ และ เป็นเหตุผลที่ `sc.c` อ่านเลขจาก `ntdll` ตอนรัน แทนที่จะเขียนตายตัวไว้ในโค้ด

> [!TIP]
> เทคนิคนี้เรียกว่า **Direct Syscall** ครับ malware และ เครื่องมือ red team ใช้กันเยอะ เพราะ security product (`EDR`) ชอบวาง hook ไว้ที่ stub ใน `ntdll` เพื่อดูว่าโปรแกรมเรียกอะไร ถ้าเราไม่ผ่าน `ntdll` hook พวกนั้นก็ไม่เห็น ฝั่งป้องกันเลยหันไปตรวจจาก `Kernel` ว่า `syscall` ถูกเรียกมาจาก address ที่อยู่นอก `ntdll` หรือเปล่า

## NTSTATUS

ค่าที่ System Call คืนกลับมาเป็น **`NTSTATUS`** ครับ ไม่ใช่ error code แบบที่ `GetLastError()` ให้

| ค่า | ชื่อ | ความหมาย |
|:---|:---|:---|
| `0x00000000` | `STATUS_SUCCESS` | สำเร็จ |
| `0xC0000008` | `STATUS_INVALID_HANDLE` | handle `0x1234` ไม่มีอยู่จริง |
| `0xC0000005` | `STATUS_ACCESS_VIOLATION` | ตัวเดียวกับ exception code ที่เราเห็นประจำ |
| `0xC0000022` | `STATUS_ACCESS_DENIED` | ไม่มีสิทธิ์ |

2 bit บนสุดบอกความรุนแรง ถ้าขึ้นต้นด้วย `C` คือ error Win32 API อย่าง `WriteFile` จะแปลงค่านี้เป็น error code แบบ Win32 แล้วเก็บลง `TEB+0x68` ให้ `GetLastError()` อ่าน

# Nt กับ Zw

ใน `ntdll` function แต่ละตัวมี 2 ชื่อครับ

```text title="WinDbg"
0:000> x ntdll!NtWriteFile
00007fff`89580470 ntdll!NtWriteFile (NtWriteFile)
0:000> x ntdll!ZwWriteFile
00007fff`89580470 ntdll!ZwWriteFile (ZwWriteFile)
```

address เดียวกันเป๊ะ ใน User Mode 2 ชื่อนี้คือของอย่างเดียวกัน

แต่ **ใน `Kernel` มันต่างกัน** และ ความต่างนี้สำคัญมากสำหรับเรา

| เรียกจาก `Driver` | `PreviousMode` | ตรวจ pointer ไหม |
|:---|:---|:---|
| `NtWriteFile` | คงเดิม (ถ้า thread มาจาก User ก็ยังเป็น `UserMode`) | ตรวจ |
| `ZwWriteFile` | ถูกตั้งเป็น `KernelMode` | **ไม่ตรวจ** |

# ขอบที่ Kernel ต้องระวัง

argument ทุกตัวของ System Call มาจาก User ซึ่ง **เชื่อไม่ได้** ครับ pointer ที่ส่งมาอาจชี้ไปที่ไหนก็ได้ รวมถึง address ของ `Kernel` เอง

function ใน `Kernel` เลยต้องทำตามกติกานี้ทุกครั้ง

```c
if (PreviousMode == UserMode) {
    ProbeForRead(UserBuffer, Length, Alignment);     // address ต้องอยู่ใน User space
    ProbeForWrite(UserOutput, Length, Alignment);
}
__try {
    RtlCopyMemory(KernelBuffer, UserBuffer, Length);  // และ ต้องครอบด้วย try เผื่อ page หายไปกลางทาง
} __except (EXCEPTION_EXECUTE_HANDLER) { ... }
```

`ProbeForRead` / `ProbeForWrite` เช็คแค่ว่า address **ต่ำกว่าขอบของ User space** ไหม ถ้าไม่ก็ exception ทันที

บัคใน `HEVD` ที่เราเล่นกันมาหลายตัวคือการทำผิดกติกาข้อนี้ทั้งนั้นครับ

| บท | ผิดตรงไหน |
|:---|:---|
| [Arbitrary Write](/pwnbook/windows/kernel-data-only/hevd-arbitrary-write/) | เขียนลง pointer ที่ User ส่งมา **โดยไม่ `ProbeForWrite`** เราเลยส่ง address ของ `Kernel` ไปได้ |
| [Double Fetch](/pwnbook/windows/kernel-stack-based/hevd-double-fetch/) | อ่านค่าจาก memory ของ User **2 รอบ** รอบแรกเอาไปตรวจ รอบสองเอาไปใช้ |
| [Stack Buffer Overflow](/pwnbook/windows/kernel-stack-based/hevd-stack-buffer-overflow/) | เชื่อ **ขนาด** ที่ User บอกมา |

# แล้วมันเกี่ยวอะไรกับ Pwn

| ของในบทนี้ | ไปโผล่ที่ไหน |
|:---|:---|
| stub ใน `ntdll` | `ROP` chain บางตัวกระโดดไปที่คำสั่ง `syscall` ใน `ntdll` ตรง ๆ หลังตั้ง `eax` เอง |
| Direct Syscall | หลบ hook ของ `EDR` |
| Trap Frame, `swapgs`, `sysret` | พา thread กลับ User Mode หลัง shellcode ใน `Kernel` ทำงานเสร็จ |
| `LSTAR` | ถ้ามี primitive ที่เขียน `MSR` ได้ ก็เปลี่ยนที่ที่ `syscall` กระโดดไปได้ (แต่ `PatchGuard` เฝ้าอยู่) |
| `PreviousMode` และ `ProbeFor...` | ที่มาของบัคประเภท Arbitrary Write และ Double Fetch |
| `win32k` | attack surface ขนาดใหญ่ที่ sandbox ของ browser ต้องปิดทิ้ง |

# สรุป

- Win32 API เรียกลงไปถึง stub ใน `ntdll` ซึ่งใส่เลขใน `eax` แล้วใช้คำสั่ง `syscall`
- `syscall` เก็บ `rip` ลง `rcx`, `rflags` ลง `r11` แล้วกระโดดไปที่ `LSTAR` (`nt!KiSystemCall64`)
- `KiSystemCall64` ทำ `swapgs`, สลับไปใช้ Kernel Stack และ สร้าง `_KTRAP_FRAME` เก็บสถานะของฝั่ง User
- เลขใน `eax` ถูกใช้เป็น index ของ `KiServiceTable` ซึ่งแต่ละช่องเก็บ offset (หาร 16) และ จำนวน argument บน Stack
- เลข System Call เปลี่ยนตาม build และ `Kernel` ต้องตรวจ pointer ทุกตัวที่มาจาก User ถ้าลืมก็กลายเป็นช่องโหว่

# อ้างอิง

- *Windows Internals, 7th Edition, Part 2* บทที่ 8 หัวข้อ System service handling
- [Windows X86-64 System Call Table](https://j00ru.vexillium.org/syscalls/nt/64/) ของ j00ru (เลข System Call ของทุก build)
- [Using Nt and Zw Versions of the Native System Services Routines](https://learn.microsoft.com/en-us/windows-hardware/drivers/kernel/using-nt-and-zw-versions-of-the-native-system-services-routines) ใน Microsoft Learn
- Intel SDM Volume 2 คำสั่ง `SYSCALL` และ `SYSRET`

ประมาณนี้ครับ!
