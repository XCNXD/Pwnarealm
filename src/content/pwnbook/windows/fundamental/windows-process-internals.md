---
title: Windows Process Internals
order: 16
draft: false
description: ตั้งแต่ดับเบิลคลิก .exe ไปจนถึง main() เกิดอะไรขึ้นบ้าง
cover: /images/pwnbook/windows/fundamental/windows-process-internals/teb-stack.png
downloads:
  - name: win-demo.zip
    url: /downloads/pwnbook/windows/win-demo.zip
author:
  name: Vicxyle
  url: https://github.com/accuratelyzVicxyle
date: 2026-12-23
---

# บทนำ

เคยสงสัยไหมครับว่า ตั้งแต่ตอนที่เราดับเบิลคลิกไฟล์ `.exe` ไปจนถึงตอนที่บรรทัดแรกของ `main()` เริ่มทำงาน มันเกิดอะไรขึ้นบ้าง ?

> "รู้ไปทำไม ก็แค่เขียน exploit ให้เด้ง calc ไม่ใช่หรอ ?"

ใช่ครับ 555 แต่เทคนิคเกือบทุกตัวที่เราจะได้เจอกัน มันก็คือการไปยุ่งกับของที่ Windows เตรียมไว้ให้ Process นี่แหละ ถ้ารู้ว่ามีอะไรวางอยู่ตรงไหน เวลาเจอเทคนิคใหม่ ๆ เราก็จะเข้าใจได้ทันทีว่ามันทำงานยังไง

บทนี้เราจะใช้ `demo.exe` ตัวเดิมจากบท [WinDbg Basics](/pwnbook/windows/fundamental/windbg-basics/) มาผ่าดูกันครับ

----
# จาก .exe ถึง main()

ภาพรวมคร่าว ๆ จะเป็นแบบนี้ครับ

1. มีคนเรียก `CreateProcess` → `Kernel` สร้าง Process เปล่า ๆ ขึ้นมา
2. `Kernel` เอาไฟล์ `.exe` กับ `ntdll.dll` มาวางใน memory แล้วสร้าง Thread แรก
3. Thread แรกเริ่มทำงานใน **`ntdll.dll`** ไม่ใช่ในโปรแกรมของเรา โค้ดส่วนนี้เรียกว่า **`Loader`**
4. `Loader` อ่าน `Import Table` ของ `.exe` แล้วไล่โหลด `DLL` ที่ต้องใช้ พร้อมเติม address ลงใน `IAT`
5. พอพร้อมแล้วก็กระโดดไปที่ `Entry Point` ของ `.exe` ซึ่งเป็นโค้ดของ `C Runtime`
6. `C Runtime` เตรียมของอีกนิดหน่อย แล้วค่อยเรียก **`main()`**

แค่ทฤษฎีเฉย ๆ อาจจะไม่เห็นภาพ เรามาดูของจริงกันดีกว่าครับ

จำได้ไหมครับว่าตอนเปิดโปรแกรมใน `WinDbg` มันจะหยุดให้เราก่อนเสมอ ถ้าเราดู Call Stack ตรงนั้นจะเห็นแบบนี้

```text title="WinDbg"
0:000> k
Child-SP          RetAddr           Call Site
00000047`49d7eca0 00007ffc`9e99781f ntdll!LdrpDoDebuggerBreak+0x30
00000047`49d7ece0 00007ffc`9e938a48 ntdll!LdrpInitializeProcess+0x1c1f
00000047`49d7f0b0 00007ffc`9e95e3ed ntdll!LdrpInitialize+0x16c
00000047`49d7f130 00007ffc`9e93884e ntdll!LdrpInitializeInternal+0xed
00000047`49d7f3b0 00000000`00000000 ntdll!LdrInitializeThunk+0xe
```

ทุกบรรทัดอยู่ใน `ntdll` หมดเลยครับ function ที่ขึ้นต้นด้วย `Ldr` พวกนี้แหละคือ `Loader` (ขั้นที่ 3 และ 4) ตอนนี้โค้ดของเรายังไม่ได้รันเลยสักบรรทัด

ทีนี้ลองวาง breakpoint ที่ `demo!add` แล้วดูอีกรอบ

```text title="WinDbg"
0:000> k
Child-SP          RetAddr           Call Site
00000047`49d7f7b8 00007ff7`78661080 demo!add
00000047`49d7f7c0 00007ff7`78661384 demo!main+0x40
(Inline Function) --------`-------- demo!invoke_main+0x22
00000047`49d7f820 00007ffc`9e224f80 demo!__scrt_common_main_seh+0x10c
00000047`49d7f860 00007ffc`9e93eddb KERNEL32!BaseThreadInitThunk+0x10
00000047`49d7f890 00000000`00000000 ntdll!RtlUserThreadStart+0x2b
```

Call Stack จะเรียงจากตัวล่าสุดขึ้นก่อนครับ ถ้าเรากลับหัวมันให้เป็นลำดับที่ถูกเรียกจริง ๆ จะได้แบบนี้

```flow title="เส้นทางจากจุดเริ่มต้นของ Thread ไปจนถึงโค้ดของเรา"
ntdll | RtlUserThreadStart | จุดเริ่มต้นของทุก Thread บน Windows
KERNEL32 | BaseThreadInitThunk
* demo | __scrt_common_main_seh | โค้ดของ C Runtime ที่ MSVC แถมมาให้ (ขั้นที่ 5)
+ demo | main | โค้ดของเราเอง
+ demo | add
```

> [!TIP]
> `__scrt_common_main_seh` ก็คือ `__libc_start_main` ของฝั่ง Windows นั่นแหละครับ \
> และ นี่ก็คือเหตุผลที่ตอนเรา overflow ใน `main` แล้ว `Return Address` ที่เราเขียนทับมันชี้กลับเข้าไปใน `C Runtime`

# ใน Process มีอะไรบ้าง

คำสั่ง `!address -summary` จะสรุปให้เราดูครับว่า memory ของ Process นี้ถูกใช้ทำอะไรไปบ้าง ผมหยิบตัวที่สำคัญมาวาดให้ดูง่าย ๆ แบบนี้

```stack title="memory ของ demo.exe แยกตามการใช้งาน (จาก !address -summary)"
12.0 MB | Image | ไฟล์ `.exe` และ `DLL` ทั้งหมดที่ถูกโหลดเข้ามา
4.9 MB | MappedFile | ไฟล์อื่น ๆ ที่ Windows map เข้ามาให้
* 3.0 MB | Stack | Stack ของแต่ละ Thread (Thread ละ 1 MB)
1.1 MB | Heap | memory ที่ได้จาก `malloc` / `HeapAlloc`
+ 24 kB | TEB | ข้อมูลประจำตัวของแต่ละ Thread
+ 4 kB | PEB | ข้อมูลประจำตัวของ Process มีแค่อันเดียว
---
128 TB | Free | ที่ว่างที่ยังไม่ได้ใช้
```

> [!NOTE]
> `Free` 127 TB คือที่ว่างใน `Address Space` ของ Process 64-bit ครับ ไม่ใช่ RAM จริง ๆ นะ 555 \
> ส่วน `Stack` 3 MB กับ `TEB` 3 อัน ก็เพราะว่าตอนนี้ Process มีอยู่ 3 Threads ครับ Windows แอบสร้าง Thread เพิ่มมาช่วยโหลด `DLL` ให้เราด้วย

ถ้าเอามาเรียงตาม address จริง ๆ ก็จะได้แผนที่ประมาณนี้ครับ (address ของ Stack และ Heap จะเปลี่ยนทุกครั้งที่รัน)

```stack title="แผนที่ memory ของ demo.exe (จาก tab Memory Map ของ x64dbg)"
0x7FFE0000 | KUSER_SHARED_DATA | `r--`
...
0xCB5AD58000 | PEB, TEB | `rw-`
0xCB5AEF8000 | Stack | `rw-` ไม่มี `x` = `DEP`
...
0x2239C200000 | Heap | `rw-`
...
--- demo.exe
0x7FF778660000 | PE Header | `r--`
* 0x7FF778661000 | .text | `r-x` โค้ดของเรา
0x7FF7786BE000 | .rdata | `r--`
0x7FF7786D0000 | .data | `rw-` ตัวแปร global
--- DLL
0x7FFC9BDF0000 | ucrtbase.dll
0x7FFC9E210000 | kernel32.dll
0x7FFC9E8C0000 | ntdll.dll | แต่ละตัวมี `.text`, `.data` ของตัวเองเหมือนกัน
```

# PEB: ข้อมูลของ Process

`PEB` (Process Environment Block) คือ struct ที่ Windows เก็บทุกอย่างเกี่ยวกับ Process นี้ไว้ครับ และ มันอยู่ใน **User space** ที่เราอ่านได้ตรง ๆ เลย

คำสั่ง `!peb` จะ dump ออกมาให้ดูทั้งหมดเลยครับ แต่มันยาวมาก ผมเลยสรุปเฉพาะ field ที่เราจะได้ใช้มาให้

```stack title="PEB ของ demo.exe (จาก !peb)"
BeingDebugged | Yes | มี debugger เกาะอยู่ไหม `IsDebuggerPresent()` ก็แค่มาอ่านค่านี้
ImageBaseAddress | 00007ff778660000 | Base Address ของ `.exe`
* Ldr | 00007ffc9ea35140 | รายชื่อ module ทั้งหมดที่ Loader โหลดเข้ามา
ProcessHeap | 0000023bd1f30000 | Heap หลักของ Process
ProcessParameters | 0000023bd1f336a0 | Command Line, Environment Variables และ อื่น ๆ
```

และ ถ้าไล่ตาม `Ldr` เข้าไป ก็จะเจอ module ต่อกันเป็น `Linked List` พร้อม Base Address ของแต่ละตัว

```chain title="รายชื่อ module ใน PEB->Ldr"
* Ldr -> demo.exe { 7ff778660000 } -> ntdll.dll { 7ffc9e8c0000 } -> KERNEL32.DLL { 7ffc9e210000 } -> KERNELBASE.dll { 7ffc9c450000 } -> ...
```

เห็น `Ldr` ไหมครับ นี่คือ **รายชื่อ `DLL` พร้อม Base Address ที่ `ASLR` สุ่มไว้** วางอยู่ให้เราอ่านได้ฟรี ๆ เลย

เพราะฉะนั้นแล้วถ้าเรารันโค้ดของตัวเองใน Process ได้เมื่อไหร่ `ASLR` ก็ไม่มีความหมายอีกต่อไป ซึ่งนี่แหละครับคือสิ่งที่ shellcode บน Windows ทุกตัวทำ เดี๋ยวเราจะได้เขียนกันจริง ๆ ในบท [Shellcoding](/pwnbook/windows/stack-based/shellcoding/)

# TEB: ข้อมูลของ Thread

ถ้า `PEB` เป็นของ Process ตัว `TEB` (Thread Environment Block) ก็เป็นของ Thread ครับ แต่ละ Thread มีของตัวเอง

![teb](/images/pwnbook/windows/fundamental/windows-process-internals/teb-stack.png "`!teb` และ ข้อมูลของ Stack จาก `!address rsp`")

| Field | คืออะไร |
|:---|:---|
| `ExceptionList` | หัวของ `SEH Chain` (ใช้เฉพาะ 32-bit) |
| `StackBase` / `StackLimit` | ขอบบน และ ขอบล่างของ Stack ที่ใช้งานอยู่ตอนนี้ |
| `ClientId` | Process ID และ Thread ID |
| `PEB Address` | pointer กลับไปหา `PEB` |

`StackBase` กับ `StackLimit` ตรงกับ `End Address` และ `Base Address` ที่ `!address rsp` บอกเป๊ะเลยครับ ถ้าโปรแกรมเขียนเลย `StackBase` ขึ้นไปก็จะเกิด `Access Violation` ทันที

> [!IMPORTANT] หา TEB ได้จากไหน ?
> Windows ตั้ง Segment Register ให้ชี้ไปที่ `TEB` ของ Thread ปัจจุบันเสมอครับ
> | | 64-bit | 32-bit |
> |:---|:---|:---|
> | `TEB` | `gs:[0x30]` | `fs:[0x18]` |
> | `PEB` | `gs:[0x60]` | `fs:[0x30]` |
> | `SEH Chain` | - | `fs:[0]` |
>
> เพราะฉะนั้นแล้วโค้ดแค่บรรทัดเดียวอย่าง `mov rax, gs:[0x60]` ก็ได้ address ของ `PEB` มาแล้ว โดยไม่ต้องเรียก API อะไรเลย

# IAT: เรียก function ใน DLL ยังไง

`demo.exe` ของเราเรียก `MessageBoxA` ซึ่งอยู่ใน `user32.dll` ครับ แต่ตอน compile ตัว compiler ไม่มีทางรู้เลยว่า `user32.dll` จะถูกโหลดไปไว้ที่ไหน

วิธีแก้ก็คือเว้นช่องว่างไว้ในตาราง **`IAT`** (Import Address Table) แล้วให้ `Loader` มาเติม address จริงให้ตอนโหลด

```text title="WinDbg"
0:000> x demo!_imp_*MessageBox*
00007ff7`786be2d0 demo!_imp_MessageBoxA = <no type information>
0:000> dps demo!_imp_MessageBoxA L1
00007ff7`786be2d0  00007ffc`9e0de6d0 USER32!MessageBoxA
0:000> u poi(demo!_imp_MessageBoxA) L2
USER32!MessageBoxA:
00007ffc`9e0de6d0 4883ec38        sub     rsp,38h
00007ffc`9e0de6d4 4533db          xor     r11d,r11d
```

ช่อง `_imp_MessageBoxA` ใน `demo.exe` เก็บ address ของ `USER32!MessageBoxA` ตัวจริงไว้ครับ เวลาโปรแกรมจะเรียกก็แค่ `call qword ptr [_imp_MessageBoxA]`

> [!TIP]
> `IAT` ก็คือ `GOT` ของฝั่ง Linux นั่นแหละครับ ต่างกันตรงที่ Windows **เติมให้ครบตั้งแต่ตอนโหลด** ไม่มี Lazy Binding แบบ `PLT` \
> และ เพราะว่าใน `IAT` มี address ของ `DLL` เก็บอยู่ ถ้าเราอ่านค่าในนั้นออกมาได้ ก็เท่ากับ leak Base ของ `DLL` ได้ครับ

# จาก API ลงไปถึง Kernel

สุดท้ายแล้วโปรแกรมก็ต้องขอให้ `Kernel` ทำงานให้อยู่ดีครับ เช่น เขียนไฟล์ หรือ เปิดหน้าต่าง บน Windows ทางเดินจะเป็นชั้น ๆ แบบนี้

```flow title="จาก printf ลงไปถึง Kernel"
demo.exe | printf("hello ...")
* kernel32.dll | WriteFile() | Win32 API ที่ Microsoft บอกให้เราใช้
ntdll.dll | NtWriteFile() | ชั้นสุดท้ายใน User space
--- syscall
! Kernel | ntoskrnl.exe
```

ถ้าเราไปดูข้างใน `ntdll!NtWriteFile` จะเจอ `syscall` ตัวเป็น ๆ เลยครับ

```text title="WinDbg"
0:000> u ntdll!NtWriteFile L8
ntdll!NtWriteFile:
00007ffc`9e960470 4c8bd1          mov     r10,rcx
00007ffc`9e960473 b808000000      mov     eax,8
00007ffc`9e960478 f604250803fe7f01 test    byte ptr [SharedUserData+0x308 (00000000`7ffe0308)],1
00007ffc`9e960480 7503            jne     ntdll!NtWriteFile+0x15 (00007ffc`9e960485)
00007ffc`9e960482 0f05            syscall
00007ffc`9e960484 c3              ret
00007ffc`9e960485 cd2e            int     2Eh
00007ffc`9e960487 c3              ret
```

หน้าตาคุ้น ๆ ไหมครับ ใส่เลข syscall ลงใน `eax` (ในที่นี้คือ `8`) แล้วก็ `syscall` เหมือน Linux เลย

> "อ้าว ก็เรียก `syscall` ตรง ๆ ได้นี่ ทำไมบทแรกบอกว่าไม่ได้ ?"

เรียกได้ครับ แต่ **เลขพวกนี้ Microsoft ไม่เคยสัญญาว่าจะไม่เปลี่ยน** Windows แต่ละ version เลข syscall ของ function เดียวกันอาจจะไม่เหมือนกันเลยก็ได้ สิ่งเดียวที่คงที่คือชื่อ function ใน `DLL`

เพราะฉะนั้นแล้วโปรแกรมปกติ (รวมถึง shellcode ของเราด้วย) เลยเลือกที่จะเรียกผ่าน `kernel32.dll` หรือ `ntdll.dll` แทนครับ

# แล้วมันเกี่ยวอะไรกับ Pwn

| ของที่เราเห็นในบทนี้ | จะได้ใช้ตอนไหน |
|:---|:---|
| Stack และ `Return Address` ที่กลับไป `C Runtime` | `Stack Buffer Overflow` |
| `PEB->Ldr` | shellcode ใช้หา Base ของ `kernel32.dll` |
| `IAT` | leak address ของ `DLL` เพื่อ bypass `ASLR` |
| `TEB->ExceptionList` (`fs:[0]`) | `SEH Overwrite` |
| `StackBase` | ทำให้โปรแกรมพังด้วยการเขียนทะลุ Stack |
| `ntdll.dll` ที่อยู่ในทุก Process | แหล่ง gadget ชั้นดีสำหรับ `ROP` |

เห็นไหมครับว่าทุกอย่างมันเชื่อมกันหมดเลย ^^

ประมาณนี้ครับ!
