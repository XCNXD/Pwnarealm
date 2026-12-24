---
title: Process และ Thread
order: 40
draft: true
description: Process ไม่ได้รันโค้ด Thread ต่างหากที่รัน มาดูทั้งคู่จาก 2 ฝั่ง ฝั่ง User ผ่าน TEB และ ฝั่ง Kernel ผ่าน EPROCESS, ETHREAD และ Kernel Stack
cover: /images/pwnbook/windows/internals/processes-and-threads/pt.png
downloads:
  - name: win-internals.zip
    url: /downloads/pwnbook/windows/win-internals.zip
author:
  name: Vicxyle
  url: https://github.com/accuratelyzVicxyle
---

# บทนำ

ในบท [Windows Process Internals](/pwnbook/windows/fundamental/windows-process-internals/) เรารู้จัก `PEB` และ `TEB` กันไปแล้วครับ และ ในบท `Kernel` เราใช้ `_EPROCESS` ขโมย Token กันจนชิน

แต่ถ้าถามว่า

- Process กับ Thread ต่างกันยังไงกันแน่ ?
- thread 3 ตัวใน Process เดียวกัน แชร์อะไรกัน และ ไม่แชร์อะไร ?
- ตอน thread เข้าไปใน `Kernel` มันใช้ Stack ที่ไหน ?
- `GetLastError()` รู้ได้ยังไงว่า error เป็นของ thread ไหน ?

บทนี้เราจะตอบทั้งหมดด้วยการดูของจริงจากทั้ง 2 ฝั่งครับ

----
# Process คือกล่อง Thread คือคนทำงาน

**Process ไม่ได้รันโค้ดครับ** มันเป็นแค่ **กล่อง** ที่เก็บทรัพยากร ส่วนสิ่งที่ CPU รันจริง ๆ คือ **Thread**

| | Process | Thread |
|:---|:---|:---|
| คืออะไร | กล่องเก็บทรัพยากร | ลำดับการทำงาน 1 สาย |
| เป็นเจ้าของ | Address Space, Handle Table, Token | register, Stack, `TEB` |
| struct ใน `Kernel` | `_EPROCESS` | `_ETHREAD` |
| struct ใน User | `PEB` | `TEB` |
| ระบุด้วย | `PID` | `TID` |

thread ทุกตัวใน Process เดียวกัน **เห็น memory เดียวกันหมด** (Heap, global, โค้ด) สิ่งที่แต่ละตัวมีเป็นของตัวเองคือ **Stack** และ **`TEB`**

struct ใน `Kernel` แบ่งเป็น 2 ชั้นซ้อนกันครับ

```stack title="_EPROCESS (0xbc0 byte)"
* +0x000 | Pcb : _KPROCESS (0x438 byte) | ส่วนที่ scheduler ใช้ เช่น `DirectoryTableBase` (`CR3`)
+0x440 | UniqueProcessId | `PID`
+0x448 | ActiveProcessLinks | linked list ของทุก Process
+0x4b8 | Token | สิทธิ์
+0x540 | InheritedFromUniqueProcessId | `PID` ของ parent
+0x550 | Peb | pointer ไป `PEB` ใน User space
+0x570 | ObjectTable | Handle Table
+0x5a8 | ImageFileName | ชื่อ (ไม่เกิน 15 ตัวอักษร)
+0x5e0 | ThreadListHead | linked list ของ thread ใน Process นี้
+0x7d8 | VadRoot | แผนที่ memory (บท [Virtual Memory](/pwnbook/windows/internals/virtual-memory/))
+0x87a | Protection | ระดับการป้องกัน (`PPL`)
```

`_ETHREAD` (`0x8f0` byte) ก็เหมือนกัน เริ่มต้นด้วย `_KTHREAD` (`0x480` byte) ชื่อที่ขึ้นด้วย `K` คือส่วนของ kernel core (scheduler) ส่วน `E` คือส่วนของ Executive ที่ห่ออยู่ข้างนอก

# ฝั่ง User: TEB

โปรแกรมตัวอย่างคือ `pt.c` ครับ มันสร้าง thread เพิ่ม 2 ตัว แล้วให้ทั้ง 3 ตัวรัน function เดียวกันที่พิมพ์ข้อมูลจาก `TEB` ของตัวเอง

```c title="pt.c" {12,13,35,36}
#include <windows.h>
#include <stdio.h>
#include <intrin.h>

DWORD slot;
CRITICAL_SECTION cs;

DWORD WINAPI worker(LPVOID arg) {
    char *teb = (char *)NtCurrentTeb();
    int local;

    TlsSetValue(slot, (LPVOID)(0x1111 * (ULONG_PTR)arg));
    SetLastError(0x1330 + (DWORD)(ULONG_PTR)arg);

    EnterCriticalSection(&cs);
    printf("thread %llu: tid = %lu\n", (ULONG_PTR)arg, GetCurrentThreadId());
    printf("  TEB (gs:[0x30])        = %p\n", (void *)__readgsqword(0x30));
    printf("  TEB+0x08 StackBase     = %p\n", *(void **)(teb + 0x08));
    printf("  TEB+0x10 StackLimit    = %p   &local = %p\n", *(void **)(teb + 0x10), &local);
    printf("  TEB+0x40 ClientId      = pid %llu, tid %llu\n", *(ULONG_PTR *)(teb + 0x40), *(ULONG_PTR *)(teb + 0x48));
    printf("  TEB+0x60 PEB           = %p\n", *(void **)(teb + 0x60));
    printf("  TEB+0x68 LastError     = %#lx\n", *(DWORD *)(teb + 0x68));
    printf("  TEB+0x1480 TlsSlots[%lu] = %p\n", slot, *(void **)(teb + 0x1480 + slot * 8));
    LeaveCriticalSection(&cs);
    if (arg) Sleep(INFINITE);
    return 0;
}

int main(int argc, char **argv) {
    setvbuf(stdout, NULL, _IONBF, 0);
    InitializeCriticalSection(&cs);
    slot = TlsAlloc();
    printf("pid = %lu   PEB (gs:[0x60]) = %p   TLS slot = %lu\n", GetCurrentProcessId(), (void *)__readgsqword(0x60), slot);
    worker((LPVOID)0);
    CreateThread(NULL, 0, worker, (LPVOID)1, 0, NULL);
    CreateThread(NULL, 0x10000, worker, (LPVOID)2, 0, NULL);
    Sleep(argc > 1 ? INFINITE : 500);
    return 0;
}
```

![pt](/images/pwnbook/windows/internals/processes-and-threads/pt.png "thread 3 ตัว รัน function เดียวกัน แต่ได้ค่าไม่เหมือนกัน")

```text title="pt.exe"
pid = 2912   PEB (gs:[0x60]) = 000000A1BA71E000   TLS slot = 1
thread 0: tid = 424
  TEB (gs:[0x30])        = 000000A1BA71F000
  TEB+0x08 StackBase     = 000000A1BA900000
  TEB+0x10 StackLimit    = 000000A1BA8FD000   &local = 000000A1BA8FF7E0
  TEB+0x40 ClientId      = pid 2912, tid 424
  TEB+0x60 PEB           = 000000A1BA71E000
  TEB+0x68 LastError     = 0x1330
  TEB+0x1480 TlsSlots[1] = 0000000000000000
thread 1: tid = 996
  TEB (gs:[0x30])        = 000000A1BA721000
  TEB+0x08 StackBase     = 000000A1BAA00000
  TEB+0x10 StackLimit    = 000000A1BA9FD000   &local = 000000A1BA9FF920
  TEB+0x40 ClientId      = pid 2912, tid 996
  TEB+0x60 PEB           = 000000A1BA71E000
  TEB+0x68 LastError     = 0x1331
  TEB+0x1480 TlsSlots[1] = 0000000000001111
thread 2: tid = 3664
  TEB (gs:[0x30])        = 000000A1BA723000
  TEB+0x08 StackBase     = 000000A1BAB00000
  TEB+0x10 StackLimit    = 000000A1BAAF0000   &local = 000000A1BAAFF7A0
  TEB+0x40 ClientId      = pid 2912, tid 3664
  TEB+0x60 PEB           = 000000A1BA71E000
  TEB+0x68 LastError     = 0x1332
  TEB+0x1480 TlsSlots[1] = 0000000000002222
```

ไล่ดูทีละเรื่องครับ

## TEB คนละตัว PEB ตัวเดียวกัน

| | thread 0 | thread 1 | thread 2 |
|:---|:---|:---|:---|
| `TEB` | `...A71F000` | `...A721000` | `...A723000` |
| `PEB` (`TEB+0x60`) | `...A71E000` | `...A71E000` | `...A71E000` |

`TEB` ห่างกันตัวละ `0x2000` และ วางต่อจาก `PEB` เลย ส่วน `PEB` เป็นตัวเดียวกันทั้ง 3 thread เพราะมันเป็นของ **Process**

register `gs` ของแต่ละ thread ชี้ไปที่ `TEB` ของตัวเองครับ โค้ดเดียวกัน (`gs:[0x30]`) เลยได้คำตอบไม่เหมือนกันขึ้นอยู่กับว่า thread ไหนรัน ตอนสลับ thread `Kernel` จะเปลี่ยนค่า base ของ `gs` ให้

## Stack คนละก้อน

ตัวแปร `local` ตัวเดียวกันในโค้ด อยู่คนละ address ในแต่ละ thread และ อยู่ระหว่าง `StackLimit` กับ `StackBase` ของ thread นั้นพอดี

| | StackBase | StackLimit | ส่วนที่ commit แล้ว |
|:---|:---|:---|:---|
| thread 0 | `...BA900000` | `...BA8FD000` | `0x3000` |
| thread 1 | `...BAA00000` | `...BA9FD000` | `0x3000` |
| thread 2 | `...BAB00000` | `...BAAF0000` | **`0x10000`** |

Stack แต่ละก้อนห่างกัน `0x100000` (1 MB ตามค่า `SizeOfStackReserve`) ส่วน thread 2 ผมสร้างด้วย `CreateThread(NULL, 0x10000, ...)` ตัวเลขนั้นคือขนาดที่ **commit ตั้งแต่ต้น** มันเลยได้ `0x10000` มาตั้งแต่เริ่ม

> [!TIP]
> ในบท Stack ทั้งหมดเราเล่นกับโปรแกรมที่มี thread เดียว แต่ server จริง ๆ มักจะสร้าง thread ใหม่ต่อ 1 connection ครับ Stack ของ thread ใหม่อยู่คนละที่กับ thread หลัก และ อาจถูกใช้ซ้ำหลัง thread เก่าตาย ถ้า leak address ของ Stack มาจาก thread หนึ่ง ต้องเช็คให้ดีว่าเป็นของ thread เดียวกับที่เราจะเขียนทับ

## GetLastError คือการอ่าน TEB

```c
SetLastError(0x1330 + arg);
...
printf("%#lx", *(DWORD *)(teb + 0x68));    // 0x1330, 0x1331, 0x1332
```

แต่ละ thread ตั้งค่า error ไม่เหมือนกัน แล้วอ่าน `TEB+0x68` ตรง ๆ ก็ได้ค่าของตัวเองกลับมา `GetLastError()` ทั้ง function มีแค่นี้ครับ

```asm title="kernelbase!GetLastError"
mov rax, gs:[0x30]      ; TEB
mov eax, [rax + 0x68]   ; LastErrorValue
ret
```

นี่คือเหตุผลที่ thread หนึ่งเรียก API พลาด แล้วไม่ไปทับ error ของ thread อื่น

## Thread Local Storage

`TlsAlloc()` คืนเลข **slot** มา (ในที่นี้ได้ `1`) แต่ละ thread เก็บค่าของตัวเองใน slot เดียวกันได้ ซึ่งข้างในก็คือ array ที่ `TEB+0x1480` นั่นเอง

```text
thread 1 : TEB+0x1480 TlsSlots[1] = 0000000000001111
thread 2 : TEB+0x1480 TlsSlots[1] = 0000000000002222
```

ตัวแปรที่ประกาศด้วย `__declspec(thread)` ใน C ก็ใช้กลไกตระกูลเดียวกัน (ผ่าน `TLS` directory ที่เราเจอในบท [Windows Loader](/pwnbook/windows/internals/windows-loader/))

# ฝั่ง Kernel: EPROCESS

ผมรัน `pt.exe` ค้างไว้ แล้วเปิด `WinDbg` แบบ Local Kernel Debugging ไปดู `_EPROCESS` ของมัน

```text title="WinDbg"
lkd> dt nt!_EPROCESS ffffc00e132e1080 Pcb.DirectoryTableBase UniqueProcessId ActiveProcessLinks Token ObjectTable Peb ImageFileName
   +0x000 Pcb                    :
      +0x028 DirectoryTableBase     : 0x29906000
   +0x440 UniqueProcessId        : 0x00000000`00000b60 Void
   +0x448 ActiveProcessLinks     : _LIST_ENTRY [ 0xffffc00e`0e0ef4c8 - 0xffffc00e`133144c8 ]
   +0x4b8 Token                  : _EX_FAST_REF
   +0x550 Peb                    : 0x000000a1`ba71e000 _PEB
   +0x570 ObjectTable            : 0xffffac0a`4fb4fe40 _HANDLE_TABLE
   +0x5a8 ImageFileName          : [15]  "pt.exe"
lkd> dt nt!_EPROCESS ffffc00e132e1080 ThreadListHead InheritedFromUniqueProcessId ActiveThreads
   +0x540 InheritedFromUniqueProcessId : 0x00000000`00000ce0 Void
   +0x5e0 ThreadListHead               : _LIST_ENTRY [ 0xffffc00e`12e0b878 - 0xffffc00e`137475b8 ]
   +0x5f0 ActiveThreads                : 3
```

ตรงกับฝั่ง User ทุกจุดครับ `PID` `0xb60` = 2912, `Peb` = `0xa1ba71e000` และ `ActiveThreads` = 3

`DirectoryTableBase` คือค่าที่จะถูกใส่ใน register `CR3` ตอน thread ของ Process นี้ได้รัน มันคือสิ่งที่ทำให้แต่ละ Process มี Address Space ของตัวเอง (บท [PTE Overwrite](/pwnbook/windows/kernel-stack-based/hevd-pte-overwrite/))

## เดิน ActiveProcessLinks ด้วยมือ

exploit ทุกตัวในส่วน `Kernel` ของเราเดิน list นี้เพื่อหา Process ชื่อ `System` ลองทำด้วยมือสักครั้งครับ

กติกาเดียวกับ `PEB->Ldr` ในบทที่แล้ว pointer ใน list ชี้ไปที่ field `ActiveProcessLinks` (`+0x448`) ของตัวถัดไป **ไม่ใช่ต้น struct** เลยต้องลบ `0x448` ก่อนทุกครั้ง

```text title="WinDbg" {4,7}
lkd> dq ffffc00e132e1080+448 L2
ffffc00e`132e14c8  ffffc00e`0e0ef4c8 ffffc00e`133144c8
lkd> dt nt!_EPROCESS poi(ffffc00e132e1080+448)-448 UniqueProcessId ImageFileName
   +0x440 UniqueProcessId : 0x00000000`00000208 Void
   +0x5a8 ImageFileName   : [15]  "cmd.exe"
lkd> dt nt!_EPROCESS poi(ffffc00e132e1080+450)-448 UniqueProcessId ImageFileName
   +0x440 UniqueProcessId : 0x00000000`00000ce8 Void
   +0x5a8 ImageFileName   : [15]  "conhost.exe"
```

`Flink` พาไปเจอ `cmd.exe` ส่วน `Blink` พาไปเจอ `conhost.exe` และ หัวของ list ทั้งเส้นคือตัวแปร global `nt!PsActiveProcessHead`

```text title="WinDbg" {5}
lkd> dps nt!PsActiveProcessHead L2
fffff800`1ea27560  ffffe489`974ae488
fffff800`1ea27568  ffffe489`9cee94c8
lkd> dt nt!_EPROCESS poi(nt!PsActiveProcessHead)-448 UniqueProcessId ImageFileName
   +0x440 UniqueProcessId : 0x00000000`00000004 Void
   +0x5a8 ImageFileName   : [15]  "System"
```

ตัวแรกสุดคือ `System` (`PID` 4) เสมอ เพราะมันเป็น Process แรกที่ถูกสร้างตอน boot

> [!NOTE]
> ผลลัพธ์ชุดนี้ผมเก็บหลัง reboot เครื่องไปแล้วรอบหนึ่ง address ของ `Kernel` เลยขึ้นต้นด้วย `fffff800` และ `ffffe489` ไม่เหมือนชุดอื่นในบทครับ `KASLR` สุ่มใหม่ทุกครั้งที่ boot

เครื่องมืออย่าง Task Manager ก็ได้รายชื่อ Process มาจาก list นี้ (ผ่าน System Call) และ rootkit รุ่นเก่าซ่อน Process ด้วยการ **ถอด** entry ของตัวเองออกจาก list นี้ครับ ท่านี้เรียกว่า `DKOM` (Direct Kernel Object Manipulation) Process ยังรันได้ปกติ เพราะ scheduler ไม่ได้ใช้ list นี้ มันจัดคิวเป็นราย **thread**

# ฝั่ง Kernel: ETHREAD

`ThreadListHead` ใน `_EPROCESS` ร้อย `_ETHREAD` ของทุก thread ไว้ (ผ่าน field `ThreadListEntry` ที่ `+0x538`) คำสั่ง `!process` เดินให้เราเสร็จสรรพ

```text title="WinDbg" {5,9,10,11,13,14}
lkd> !process ffffc00e132e1080 6
PROCESS ffffc00e132e1080
    SessionId: 0  Cid: 0b60    Peb: a1ba71e000  ParentCid: 0ce0
    DirBase: 29906000  ObjectTable: ffffac0a4fb4fe40  HandleCount:  43.
    Image: pt.exe
        THREAD ffffc00e12e0b340  Cid 0b60.01a8  Teb: 000000a1ba71f000 Win32Thread: 0000000000000000 WAIT: (DelayExecution) UserMode Non-Alertable
        Owning Process            ffffc00e132e1080       Image:         pt.exe
        Context Switch Count      4              IdealProcessor: 1
        Win32 Start Address 0x00007ff67a37161c
        Stack Init ffffed83fde0f5b0 Current ffffed83fde0f050
        Base ffffed83fde10000 Limit ffffed83fde09000 Call 0000000000000000
        Priority 9 BasePriority 8 PriorityDecrement 0 IoPriority 2 PagePriority 5

        THREAD ffffc00e13412080  Cid 0b60.03e4  Teb: 000000a1ba721000 Win32Thread: 0000000000000000 WAIT: (DelayExecution) UserMode Non-Alertable
        THREAD ffffc00e13747080  Cid 0b60.0e50  Teb: 000000a1ba723000 Win32Thread: 0000000000000000 WAIT: (DelayExecution) UserMode Non-Alertable
```

`Cid 0b60.01a8` คือ `PID.TID` ครับ `0x1a8` = 424, `0x3e4` = 996, `0xe50` = 3664 ตรงกับที่ `pt.exe` พิมพ์ และ `Teb` ก็ตรงกันทั้ง 3 ตัว

field สำคัญของ thread แรก

```text title="WinDbg"
lkd> dt nt!_KTHREAD ffffc00e12e0b340 InitialStack StackLimit StackBase KernelStack TrapFrame PreviousMode State
   +0x028 InitialStack : 0xffffed83`fde0f5b0 Void
   +0x030 StackLimit   : 0xffffed83`fde09000 Void
   +0x038 StackBase    : 0xffffed83`fde10000 Void
   +0x058 KernelStack  : 0xffffed83`fde0f050 Void
   +0x090 TrapFrame    : 0xffffed83`fde0f420 _KTRAP_FRAME
   +0x184 State        : 0x5 ''
   +0x232 PreviousMode : 1 ''
lkd> dt nt!_KTHREAD ffffc00e12e0b340 Priority BasePriority Teb Process WaitReason SystemCallNumber
   +0x080 SystemCallNumber : 0x34
   +0x0c3 Priority         : 9 ''
   +0x0f0 Teb              : 0x000000a1`ba71f000 Void
   +0x220 Process          : 0xffffc00e`132e1080 _KPROCESS
   +0x233 BasePriority     : 8 ''
   +0x283 WaitReason       : 0x4 ''
lkd> dt nt!_ETHREAD ffffc00e12e0b340 Cid StartAddress Win32StartAddress ThreadListEntry
   +0x4a0 StartAddress      : 0x00007fff`8955edb0 Void
   +0x4c8 Cid               : _CLIENT_ID
   +0x520 Win32StartAddress : 0x00007ff6`7a37161c Void
   +0x538 ThreadListEntry   : _LIST_ENTRY [ 0xffffc00e`134125b8 - 0xffffc00e`132e1660 ]
```

| Field | ค่า | ความหมาย |
|:---|:---|:---|
| `Process` | `ffffc00e132e1080` | ชี้กลับไปที่ `_EPROCESS` เจ้าของ (จุดเริ่มของ Token Stealing: thread ปัจจุบัน → `Process` → เดิน list) |
| `Teb` | `0xa1ba71f000` | `TEB` ฝั่ง User |
| `State` | `5` | `Waiting` (กำลัง `Sleep`) |
| `WaitReason` | `4` | `DelayExecution` |
| `SystemCallNumber` | `0x34` | System Call ล่าสุดที่เรียก (`NtDelayExecution`) |
| `PreviousMode` | `1` | `UserMode` คือ thread นี้เข้า `Kernel` มาจากฝั่ง User เพราะฉะนั้นแล้ว System Call ต้องตรวจ pointer ทุกตัวที่ส่งมา |
| `StartAddress` | `ntdll + 0x7edb0` | `ntdll!RtlUserThreadStart` จุดเริ่มของ **ทุก** thread ฝั่ง User |
| `Win32StartAddress` | `pt.exe + 0x161c` | function ที่ thread นี้ถูกขอให้รันจริง ๆ (ของ thread 1 และ 2 คือ `pt.exe + 0x1000` ซึ่งคือ `worker`) |

## thread 1 ตัว มี Stack 2 ก้อน

ดู address ของ Stack ใน `_KTHREAD` ดี ๆ ครับ `0xffffed83...` นี่ไม่ใช่ Stack ที่ `TEB` บอก

thread ทุกตัวมี Stack **2 ก้อน**

| | User Stack | Kernel Stack |
|:---|:---|:---|
| อยู่ที่ | User space (`0xA1BA8FD000` - `0xA1BA900000`) | Kernel space (`0xffffed83fde09000` - `0xffffed83fde10000`) |
| ขนาด | จอง 1 MB โตได้ | **`0x7000` (28 KB) ตายตัว** |
| ใช้ตอน | รันโค้ดใน User Mode | รันโค้ดใน `Kernel` (System Call, exception, interrupt) |
| บันทึกไว้ใน | `TEB` | `_KTHREAD` |

> 🤔 "ทำไม `Kernel` ไม่ใช้ Stack ของ User ต่อไปเลย ?"

เพราะ `Kernel` เชื่อ User ไม่ได้ครับ ถ้าโปรแกรมตั้ง `rsp` ให้ชี้ไปที่มั่ว ๆ ก่อนเรียก System Call แล้ว `Kernel` ใช้ Stack นั้นต่อ ก็จอฟ้าได้ง่าย ๆ หรือ thread อื่นใน Process เดียวกันอาจแอบแก้ return address ของ `Kernel` ได้

และ เพราะ Kernel Stack เล็กแค่ 28 KB นี่คือเหตุผลที่โค้ดใน `Kernel` ไม่ประกาศ buffer ใหญ่ ๆ บน Stack และ `HEVD` บทแรกของเราก็ overflow buffer ขนาดแค่ 2 KB

Call Stack ของ thread ตอนนี้ต่อกันข้าม 2 ก้อนเลยครับ

```text title="WinDbg" {7,8}
        Child-SP          RetAddr           : Call Site
        ffffed83`fde0f090 fffff801`1764c7d9 : nt!KiSwapContext+0x76
        ffffed83`fde0f1d0 fffff801`1764d50a : nt!KiSwapThread+0xe49
        ffffed83`fde0f2c0 fffff801`17640b62 : nt!KiCommitThreadWait+0x15a
        ffffed83`fde0f360 fffff801`17aaf4ff : nt!KeDelayExecutionThread+0x572
        ffffed83`fde0f3f0 fffff801`1785fbe5 : nt!NtDelayExecution+0x5f
        ffffed83`fde0f420 00007fff`89580a04 : nt!KiSystemServiceCopyEnd+0x25 (TrapFrame @ ffffed83`fde0f420)
        000000a1`ba8ff738 00000000`00000000 : 0x00007fff`89580a04
```

อ่านจากล่างขึ้นบน: โค้ดใน `ntdll` (`0x7fff89580a04`) เรียก System Call → เข้า `Kernel` สลับมาใช้ Kernel Stack → `NtDelayExecution` → `KiSwapContext` ซึ่งคือจุดที่ thread นี้ **ถูกพักไว้** แล้ว CPU ไปรัน thread อื่น

ส่วน `TrapFrame` คือจุดเชื่อมระหว่าง 2 โลก เราจะไปแกะมันในบท [System Call](/pwnbook/windows/internals/system-calls/) ครับ

# Scheduler ฉบับย่อ

Windows จัดคิวเป็นราย **thread** ไม่ใช่ราย Process

- thread แต่ละตัวมี **Priority** 0 ถึง 31 (16 ขึ้นไปเป็น real-time) ตัวที่ Priority สูงสุดที่พร้อมรันจะได้ CPU ก่อนเสมอ
- ถ้าเท่ากันก็ผลัดกันคนละ 1 **quantum** (ช่วงเวลาสั้น ๆ)
- thread ที่รออะไรอยู่ (`Sleep`, รอ I/O, รอ lock) อยู่ในสถานะ `Waiting` และ ไม่กิน CPU เลย

| `State` | ชื่อ | ความหมาย |
|:---|:---|:---|
| `1` | `Ready` | พร้อมรัน รอคิวอยู่ |
| `2` | `Running` | กำลังรันอยู่บน CPU สักตัว |
| `5` | `Waiting` | รออะไรบางอย่าง |

thread ของเรามี `BasePriority` 8 (ค่าปกติ) แต่ `Priority` ตอนนี้เป็น **9** Windows แอบ **boost** ให้ thread ที่เพิ่งตื่นจากการรอ จะได้ตอบสนองไวขึ้น แล้วค่อย ๆ ลดกลับลงมา

แล้ว `Kernel` รู้ได้ยังไงว่า "thread ปัจจุบัน" คือตัวไหน ? ใน Kernel Mode register `gs` ชี้ไปที่ `_KPCR` (ข้อมูลประจำ CPU แต่ละตัว) แทน `TEB` ครับ

```text title="WinDbg"
lkd> dt nt!_KPCR Prcb
   +0x180 Prcb    : _KPRCB
lkd> dt nt!_KPRCB CurrentThread NextThread IdleThread
   +0x008 CurrentThread : Ptr64 _KTHREAD
   +0x010 NextThread    : Ptr64 _KTHREAD
   +0x018 IdleThread    : Ptr64 _KTHREAD
```

`0x180 + 0x8` = **`gs:[0x188]`** คือ thread ปัจจุบัน นี่คือบรรทัดแรกของ shellcode ขโมย Token ทุกตัวในคอร์สนี้

```asm
mov rax, gs:[0x188]       ; _KPRCB.CurrentThread
mov rax, [rax + 0x220]    ; _KTHREAD.Process
```

> [!IMPORTANT] Race Condition มาจากตรงนี้
> เครื่อง Lab ของเรามี 2 CPU เพราะฉะนั้นแล้ว thread 2 ตัว **รันพร้อมกันจริง ๆ** ได้ และ ต่อให้มี CPU เดียว scheduler ก็สลับ thread ได้ทุกเมื่อ (แม้กลาง function) บัคอย่าง [Double Fetch](/pwnbook/windows/kernel-stack-based/hevd-double-fetch/) เกิดได้เพราะ thread หนึ่งแก้ memory ระหว่างที่อีก thread อ่านมัน 2 รอบ

# แล้วมันเกี่ยวอะไรกับ Pwn

| ของในบทนี้ | ไปโผล่ที่ไหน |
|:---|:---|
| `TEB.StackBase` / `StackLimit` | หา Stack ของ thread จาก Arbitrary Read |
| `gs:[0x188]` → `_KTHREAD.Process` → `ActiveProcessLinks` | Token Stealing |
| `_KTHREAD.PreviousMode` | เป้ายอดนิยมของ exploit แบบ data-only: ถ้าเขียนทับเป็น `0` ได้ System Call จะเชื่อ pointer ของเราเหมือนเป็นโค้ดของ `Kernel` เอง (ผมยังไม่ได้ทดลองท่านี้ในคอร์ส และ Windows 11 24H2 เริ่มปิดทางนี้แล้ว) |
| Kernel Stack 28 KB | overflow ใน `Kernel` ชนขอบได้เร็ว และ จอฟ้าทันที |
| `ActiveProcessLinks` | `DKOM` ซ่อน Process |
| thread หลายตัวรันพร้อมกัน | Race Condition, Double Fetch |

# สรุป

- Process เป็นกล่องเก็บทรัพยากร (`_EPROCESS` / `PEB`) ส่วน Thread เป็นตัวที่รันจริง (`_ETHREAD` / `TEB`)
- thread ใน Process เดียวกันแชร์ memory ทั้งหมด แต่มี `TEB`, Stack, `LastError` และ TLS เป็นของตัวเอง
- thread 1 ตัวมี Stack 2 ก้อน: User Stack (โตได้) และ Kernel Stack (28 KB ตายตัว)
- list ใน `Kernel` (`ActiveProcessLinks`, `ThreadListEntry`) ชี้ไปที่ field ของ list ไม่ใช่ต้น struct ต้องลบ offset ก่อนเสมอ
- ใน Kernel Mode `gs` ชี้ไปที่ `_KPCR` และ `gs:[0x188]` คือ thread ปัจจุบัน

# อ้างอิง

- *Windows Internals, 7th Edition, Part 1* บทที่ 3 Processes and Jobs และ บทที่ 4 Threads
- [Processes and Threads](https://learn.microsoft.com/en-us/windows/win32/procthread/processes-and-threads) ใน Microsoft Learn
- [Scheduling Priorities](https://learn.microsoft.com/en-us/windows/win32/procthread/scheduling-priorities) ใน Microsoft Learn

ประมาณนี้ครับ!
