---
title: Virtual Memory
order: 10
draft: true
description: address ทุกตัวที่เราเห็นคือของปลอม มาดูกันว่า Windows จัดการ memory ของ Process ยังไง ตั้งแต่ reserve, commit, page fault, VAD ไปจนถึง Stack ที่โตเองได้
cover: /images/pwnbook/windows/internals/virtual-memory/vm.png
downloads:
  - name: win-internals.zip
    url: /downloads/pwnbook/windows/win-internals.zip
author:
  name: Vicxyle
  url: https://github.com/accuratelyzVicxyle
---

# บทนำ

ตลอดทั้งคอร์สเราพูดถึง address กันเป็นร้อยรอบครับ `0x7ff6...` บ้าง `0x140001000` บ้าง แต่ไม่เคยถามเลยว่า

- ทำไมทุก Process ถึงมี `0x140000000` เป็นของตัวเองได้ โดยไม่ชนกัน ?
- ทำไม Stack ถึง "โต" ได้ ทั้งที่เราไม่เคยขอ memory เพิ่ม ?
- `ntdll.dll` ถูกโหลดในทุก Process แล้วมันกิน RAM กี่รอบ ?
- ทำไม dereference `NULL` แล้วพังเสมอ ?

คำตอบของทุกข้ออยู่ในส่วนของ `Kernel` ที่ชื่อ **`Memory Manager`** ครับ บทนี้เป็นบทแรกของชุด Windows Internals เราจะดูกันว่า memory ของ Process ทำงานยังไงจริง ๆ

> [!NOTE]
> ชุด Windows Internals นี้ไม่มี exploit ครับ เป็นการ "เปิดฝาเครื่อง" ดูของที่เราใช้มาตลอด ทุกตัวเลขในบทมาจากการรันจริงบน Lab (Windows Server 2022 build 20348) ถ้าเป็น Windows รุ่นอื่น offset ของ struct อาจจะไม่ตรงกัน

----
# Address Space

Process 64-bit ทุกตัวได้ **พื้นที่ address ของตัวเอง** ขนาดมหาศาล ซึ่งแบ่งเป็น 2 ฝั่ง

```stack title="Virtual Address Space ของ Process 64-bit"
0xFFFFFFFFFFFFFFFF | Kernel space | ใช้ร่วมกันทุก Process เข้าได้เฉพาะ `Ring 0`
0xFFFF800000000000 | |
--- ช่องว่างตรงกลาง ใช้ไม่ได้ (non-canonical)
* 0x00007FFFFFFEFFFF | User space | ของ Process นี้คนเดียว
* 0x0000000000010000 | |
! 0x0000000000000000 | 64 KB แรก | ห้ามใช้
```

โปรแกรมตัวอย่างของบทนี้คือ `vm.c` ครับ มันถาม Windows ด้วย API ธรรมดา แล้วพิมพ์ออกมาให้ดูทีละเรื่อง

```c title="vm.c" collapse={1-53}
#include <windows.h>
#include <psapi.h>
#include <stdio.h>
#include <string.h>

const char *state(DWORD s) { return s == MEM_COMMIT ? "COMMIT " : s == MEM_RESERVE ? "RESERVE" : "FREE   "; }
const char *prot(DWORD p) {
    switch (p & 0xff) {
    case PAGE_NOACCESS:          return "NOACCESS";
    case PAGE_READONLY:          return "R";
    case PAGE_READWRITE:         return "RW";
    case PAGE_WRITECOPY:         return "WRITECOPY";
    case PAGE_EXECUTE_READ:      return "RX";
    case PAGE_EXECUTE_READWRITE: return "RWX";
    }
    return "-";
}
void show(const char *what, void *p) {
    MEMORY_BASIC_INFORMATION m;
    VirtualQuery(p, &m, sizeof(m));
    printf("  %-14s %p  size=%8llx  %s %s%s\n", what, m.BaseAddress, (unsigned long long)m.RegionSize,
           state(m.State), prot(m.Protect), (m.Protect & PAGE_GUARD) ? " + GUARD" : "");
}
int try_write(char *p) {
    __try { *p = 'A'; return 1; } __except (EXCEPTION_EXECUTE_HANDLER) { return 0; }
}
void usage(const char *what) {
    PROCESS_MEMORY_COUNTERS_EX c;
    GetProcessMemoryInfo(GetCurrentProcess(), (PROCESS_MEMORY_COUNTERS *)&c, sizeof(c));
    printf("  %-22s commit = %6llu KB   working set = %6llu KB\n", what,
           (unsigned long long)c.PrivateUsage / 1024, (unsigned long long)c.WorkingSetSize / 1024);
}
void stack_map(void) {
    MEMORY_BASIC_INFORMATION m;
    char *p, *top = (char *)((NT_TIB *)NtCurrentTeb())->StackBase;
    VirtualQuery(&m, &m, sizeof(m));
    for (p = (char *)m.AllocationBase; p < top; p += m.RegionSize) {
        VirtualQuery(p, &m, sizeof(m));
        show("", p);
    }
    printf("  StackLimit = %p   StackBase = %p\n", ((NT_TIB *)NtCurrentTeb())->StackLimit, top);
}
int deep(int n) {
    volatile char pad[0x4000];
    pad[0] = (char)n;
    return n ? deep(n - 1) + pad[0] : 0;
}
int shared(void *p) {
    PSAPI_WORKING_SET_EX_INFORMATION w = { p };
    QueryWorkingSetEx(GetCurrentProcess(), &w, sizeof(w));
    return (int)w.VirtualAttributes.Shared;
}

int main(int argc, char **argv) {
    SYSTEM_INFO si;
    char *r, *big, *d;
    DWORD old;
    IMAGE_NT_HEADERS *nt;
    IMAGE_SECTION_HEADER *s;
    HMODULE ntdll = GetModuleHandleA("ntdll.dll");
    int i;
    setvbuf(stdout, NULL, _IONBF, 0);
    if (argc > 1 && argv[1][0] == 'o') return deep(1000000);     // ใช้ Stack จนหมด

    GetSystemInfo(&si);
    printf("[1] page = %#x  granularity = %#x  user space = %p - %p\n", si.dwPageSize,
           si.dwAllocationGranularity, si.lpMinimumApplicationAddress, si.lpMaximumApplicationAddress);

    r = VirtualAlloc((void *)0x1000, 0x1000, MEM_RESERVE | MEM_COMMIT, PAGE_READWRITE);
    printf("    VirtualAlloc at 0x1000 -> %p (error %lu)\n", r, GetLastError());

    printf("[2] reserve / commit\n");
    r = VirtualAlloc(NULL, 0x100000, MEM_RESERVE, PAGE_READWRITE);
    show("reserve 1 MB", r);
    printf("  write to reserved page  : %s\n", try_write(r) ? "ok" : "ACCESS VIOLATION");
    VirtualAlloc(r + 0x1000, 0x1000, MEM_COMMIT, PAGE_READWRITE);
    show("page 0", r);
    show("page 1 (commit)", r + 0x1000);
    show("page 2", r + 0x2000);
    printf("  write to committed page : %s\n", try_write(r + 0x1000) ? "ok" : "ACCESS VIOLATION");
    VirtualProtect(r + 0x1000, 0x1000, PAGE_READONLY, &old);
    show("page 1 (protect)", r + 0x1000);
    printf("  write to read-only page : %s\n", try_write(r + 0x1000) ? "ok" : "ACCESS VIOLATION");

    printf("[3] commit vs working set\n");
    usage("start");
    big = VirtualAlloc(NULL, 64 << 20, MEM_RESERVE | MEM_COMMIT, PAGE_READWRITE);
    usage("after commit 64 MB");
    for (i = 0; i < (16 << 20); i += 0x1000) big[i] = 1;
    usage("after touching 16 MB");

    printf("[4] stack\n");
    stack_map();
    deep(12);
    printf("  -- after using ~200 KB of stack --\n");
    stack_map();

    printf("[5] copy-on-write\n");
    nt = (IMAGE_NT_HEADERS *)((char *)ntdll + ((IMAGE_DOS_HEADER *)ntdll)->e_lfanew);
    s = IMAGE_FIRST_SECTION(nt);
    for (i = 0; i < nt->FileHeader.NumberOfSections; i++)
        if (!memcmp(s[i].Name, ".data", 6)) break;
    d = (char *)ntdll + s[i].VirtualAddress + 0x1000;
    old = *d;
    show("ntdll .data", d);
    printf("  shared with other processes = %d\n", shared(d));
    *d = (char)old;
    show("after 1 write", d);
    printf("  shared with other processes = %d\n", shared(d));

    if (argc > 1) { printf("pid %lu waiting, reserve at %p\n", GetCurrentProcessId(), r); Sleep(INFINITE); }
    return 0;
}
```

```bash title="x64 Native Tools Command Prompt"
cl /Od /Zi vm.c /Fe:vm.exe /link /DEBUG psapi.lib
```

![vm](/images/pwnbook/windows/internals/virtual-memory/vm.png "ผลลัพธ์ทั้งหมดของ vm.exe เราจะไล่ดูทีละส่วน")

เริ่มจาก `[1]` ครับ

```text title="vm.exe"
[1] page = 0x1000  granularity = 0x10000  user space = 0000000000010000 - 00007FFFFFFEFFFF
```

มีตัวเลข 3 ตัวที่ต้องจำครับ

| | ค่า | ความหมาย |
|:---|:---|:---|
| **Page** | `0x1000` (4 KB) | หน่วยเล็กที่สุดของ memory สิทธิ์ `rwx` ตั้งได้ทีละ page |
| **Allocation Granularity** | `0x10000` (64 KB) | `VirtualAlloc` จะให้ address ที่ลงท้ายด้วย `0000` เสมอ (นี่คือเหตุผลที่ base ของ `DLL` ลงท้ายด้วย `0000`) |
| **User space** | `0x10000` ถึง `0x7FFFFFFEFFFF` | ประมาณ 128 TB |

สังเกตว่า User space ไม่ได้เริ่มที่ `0` ครับ นี่คือคำตอบของคำถามเรื่อง `NULL` ผมลองเรียก `VirtualAlloc` ขอ memory ที่ address `0x1000` ตรง ๆ แล้ว Windows ปฏิเสธ (ได้ `NULL` กลับมา พร้อม error 87 = `ERROR_INVALID_PARAMETER`) เพราะ 64 KB แรกถูกกันไว้ไม่ให้ใครใช้

> [!TIP]
> เมื่อก่อน (ถึง Windows 7) เราขอ page ที่ address `0` ได้ครับ บัค `NULL Pointer Dereference` ใน `Kernel` เลย exploit ได้ง่าย ๆ ด้วยการวางข้อมูลปลอมไว้ที่ address `0` ตั้งแต่ Windows 8 ช่องนี้ถูกปิด บัคประเภทนี้เลยเหลือแค่ทำให้จอฟ้า

# Reserve กับ Commit

memory แต่ละ page ใน Address Space อยู่ได้ 3 สถานะครับ

| สถานะ | คืออะไร | เข้าถึงได้ไหม |
|:---|:---|:---|
| `Free` | ยังไม่มีใครใช้ | ไม่ได้ |
| `Reserved` | **จอง address** ไว้แล้ว แต่ยังไม่มี memory จริง | ไม่ได้ |
| `Committed` | มี memory รองรับแล้ว | ได้ (ตามสิทธิ์ที่ตั้งไว้) |

> 🤔 "จองไว้เฉย ๆ ทำไม ไม่ขอจริงไปเลย ?"

เพราะการจองแทบไม่มีต้นทุนครับ แต่ทำให้เราได้ address **ต่อเนื่อง** ก้อนใหญ่ ๆ เก็บไว้ก่อน แล้วค่อย commit ทีละนิดเมื่อจำเป็น Heap และ Stack ทำงานแบบนี้ทั้งคู่

```text title="vm.exe" {2,3,5,7,8,9,10}
[2] reserve / commit
  reserve 1 MB   00000254680E0000  size=  100000  RESERVE -
  write to reserved page  : ACCESS VIOLATION
  page 0         00000254680E0000  size=    1000  RESERVE -
  page 1 (commit) 00000254680E1000  size=    1000  COMMIT  RW
  page 2         00000254680E2000  size=   fe000  RESERVE -
  write to committed page : ok
  page 1 (protect) 00000254680E1000  size=    1000  COMMIT  R
  write to read-only page : ACCESS VIOLATION
```

```memory
id: page-state
title: 1 MB ที่จองไว้ ทีละขั้น
caption: `VirtualAlloc` ด้วย `MEM_RESERVE` ได้ address มา 1 MB แต่ยังไม่มี page ไหนใช้ได้เลย
[0x254680E0000 (จองไว้ 1 MB)]
page 0 | RESERVE | เขียนแล้ว Access Violation
page 1 | RESERVE |
page 2 ... 255 | RESERVE |
--- `VirtualAlloc(page 1, 0x1000, MEM_COMMIT, PAGE_READWRITE)` : commit แค่ page เดียวตรงกลาง
page 1 = COMMIT RW | เขียนได้ #green
--- ก้อนที่จองไว้เลยถูกแบ่งเป็น 3 ช่วงที่สถานะไม่เหมือนกัน (ดู `size=` ในผลลัพธ์)
page 0 #dim
page 2 ... 255 #dim
--- `VirtualProtect(page 1, PAGE_READONLY)` : commit อยู่เหมือนเดิม แต่เขียนไม่ได้แล้ว
page 1 = COMMIT R | เขียนแล้ว Access Violation #red
```

สังเกตว่า `Access Violation` เกิดได้จาก 2 สาเหตุที่ต่างกันครับ เขียนลง page ที่ **ไม่มีอยู่จริง** (reserved) กับ เขียนลง page ที่มีอยู่แต่ **ไม่มีสิทธิ์** (read-only) ทั้งคู่ได้ exception code เดียวกันคือ `0xC0000005`

## Protection

สิทธิ์ของ page ที่เจอบ่อยครับ

| ค่าคงที่ | สิทธิ์ | เจอที่ไหน |
|:---|:---|:---|
| `PAGE_NOACCESS` | ไม่ได้เลย | page กันชน |
| `PAGE_READONLY` | `r--` | `.rdata`, `IAT` หลังโหลดเสร็จ |
| `PAGE_READWRITE` | `rw-` | Stack, Heap, `.data` |
| `PAGE_EXECUTE_READ` | `r-x` | `.text` |
| `PAGE_EXECUTE_READWRITE` | `rwx` | shellcode loader, JIT (ของโปรดของเรา) |
| `PAGE_WRITECOPY` | `rw-` แบบ copy-on-write | `.data` ของ `DLL` ที่ยังไม่มีใครเขียน |
| `PAGE_GUARD` (ใช้คู่กับตัวอื่น) | แตะครั้งแรกจะเกิด exception | ปลาย Stack |

`DEP` ก็คือการที่ Stack กับ Heap ถูกสร้างมาเป็น `PAGE_READWRITE` ที่ไม่มี `EXECUTE` นั่นเองครับ และ `VirtualProtect` ที่เราเรียกผ่าน `ROP` ในบท [ROP + VirtualProtect](/pwnbook/windows/stack-based/rop-virtualprotect/) ก็คือการมาเปลี่ยนค่าในตารางนี้

ลึกลงไปอีกชั้น สิทธิ์พวกนี้ถูกเก็บเป็น bit ใน `PTE` ของแต่ละ page ซึ่งเราดูกันไปแล้วในบท [PTE Overwrite](/pwnbook/windows/kernel-stack-based/hevd-pte-overwrite/)

# Commit ไม่ใช่ RAM

> 🤔 "แปลว่าพอ commit ปุ๊บ RAM ก็หายไปปั๊บใช่ไหม ?"

ยังครับ! นี่คือจุดที่คนเข้าใจผิดกันเยอะที่สุด

```text title="vm.exe" {3,4}
[3] commit vs working set
  start                  commit =    436 KB   working set =   2488 KB
  after commit 64 MB     commit =  66100 KB   working set =   2492 KB
  after touching 16 MB   commit =  66100 KB   working set =  18876 KB
```

ผม commit ไป 64 MB ตัวเลข `commit` กระโดดขึ้นทันที แต่ **`working set` (RAM ที่ใช้จริง) ขยับแค่ 4 KB**

พอเขียนลงไป 16 MB (page ละ 1 byte) `working set` ถึงจะโตขึ้น 16 MB

| ตัวเลข | คืออะไร |
|:---|:---|
| **Commit** | "สัญญา" ที่ Windows ให้ไว้ว่าถ้าเราใช้ จะมี RAM หรือ pagefile ให้แน่ ๆ |
| **Working Set** | page ที่อยู่ใน RAM จริง ๆ ตอนนี้ |

Windows ใช้วิธี **ขี้เกียจ** ครับ (เรียกหรู ๆ ว่า `Demand Paging`) มันจะยังไม่หา RAM ให้จนกว่าเราจะ **แตะ** page นั้นครั้งแรก

## Page Fault

แล้วมันรู้ได้ยังไงว่าเราแตะ ?

```flow title="เขียนลง page ที่ commit ไว้แต่ยังไม่เคยแตะ"
CPU | แปล address แล้วเจอว่า `PTE` ยังไม่ valid | เกิด exception หมายเลข `0x0E` (`#PF`)
nt!KiPageFault | handler ใน `IDT` ช่องที่ `0x0E` | เข้า `Kernel`
Memory Manager | เปิดดู `VAD` ว่า address นี้ถูกจองไว้ไหม สิทธิ์อะไร | ตัดสิน
+ ถ้าถูกต้อง | หา page เปล่า (ล้างเป็น 0 แล้ว) มาใส่ แก้ `PTE` ให้ valid | กลับไปรันคำสั่งเดิมซ้ำ โปรแกรมไม่รู้ตัว
! ถ้าไม่ถูกต้อง | ส่ง exception `0xC0000005` กลับไปให้โปรแกรม | Access Violation
```

ผมเช็คใน `WinDbg` ให้ดูว่าช่อง `0x0E` ของ `IDT` (ตารางของ exception handler) ชี้ไปที่ไหน

```text title="WinDbg"
lkd> !idt 0e
Dumping IDT: fffff80116cf0000
0e:	fffff8011785b700 nt!KiPageFault
```

เพราะฉะนั้นแล้ว `Page Fault` **ไม่ใช่ error** ครับ มันเกิดเป็นพัน ๆ ครั้งต่อวินาทีในเครื่องปกติ `Access Violation` ที่เราเห็นคือ page fault ส่วนน้อยที่ `Memory Manager` ดูแล้วตัดสินว่า "ไม่ให้"

> [!TIP]
> page ใหม่ที่ได้มา **เป็น 0 ทั้ง page เสมอ** ครับ Windows ไม่ยอมให้ข้อมูลของ Process อื่นหลุดมาทางนี้ แต่ระวังว่ากฎนี้ใช้กับ page ใหม่จาก `Kernel` เท่านั้น memory ที่ได้จาก `malloc` เป็นของเก่าที่ Heap เวียนมาให้ ยังมีข้อมูลเดิมค้างอยู่ได้ (บท [Heap Leak](/pwnbook/windows/heap-based/heap-leak/))

# VAD: สมุดจดของ Kernel

`Kernel` ต้องจำว่า Process แต่ละตัวจอง address ช่วงไหนไว้บ้าง มันจดไว้ในโครงสร้างที่ชื่อ **`VAD`** (Virtual Address Descriptor) ครับ 1 ก้อนที่จองไว้ = 1 `VAD` และ ทั้งหมดถูกเก็บเป็นต้นไม้ (AVL tree) ที่รากอยู่ใน `_EPROCESS`

```text title="WinDbg" {2}
lkd> dt nt!_EPROCESS ffffe4899da9a080 VadRoot
   +0x7d8 VadRoot : _RTL_AVL_TREE
```

ผมรัน `vm.exe` ค้างไว้ แล้วให้ `WinDbg` พิมพ์ `VAD` ทั้งหมดของมันออกมา (ตัดคอลัมน์ address ของ `VAD` ออก และ เหลือเฉพาะแถวที่น่าสนใจ)

```text title="WinDbg" {4,9,10,12,13,14,15}
lkd> !vad poi(ffffe4899da9a080+7d8)
Level       Start         End     Commit
  4       7ffe0       7ffe0          1 Private      READONLY
  4     73f1230     73f132f         56 Private      READWRITE
  2     73f1400     73f15ff          3 Private      READWRITE
  3    25467de0    25467def          0 Mapped       READWRITE          Pagefile section, shared commit 0x10
  4    25467df0    25467df2          0 Mapped       READONLY           \Windows\System32\l_intl.nls
  2    25467fb0    25468078          0 Mapped       READONLY           \Windows\System32\locale.nls
  5    254680e0    254681df          1 Private      READWRITE
  4    254681e0    2546c1df      16384 Private      READWRITE
  ...
  2   7ff7c7980   7ff7c79f9          4 Mapped  Exe  EXECUTE_WRITECOPY  \pwn\in\vm.exe
  4   7ffe0e900   7ffe0ec70          8 Mapped  Exe  EXECUTE_WRITECOPY  \Windows\System32\KernelBase.dll
  3   7ffe0ff70   7ffe1002d          7 Mapped  Exe  EXECUTE_WRITECOPY  \Windows\System32\kernel32.dll
  4   7ffe10e20   7ffe11023         15 Mapped  Exe  EXECUTE_WRITECOPY  \Windows\System32\ntdll.dll
Total VADs: 30, average level: 4, maximum depth: 5
Total private commit: 0x4072 pages (65992 KB)
Total shared commit:  0x43 pages (268 KB)
```

`Start` และ `End` เป็น **เลข page** ครับ (address หาร `0x1000`) ลองจับคู่กับสิ่งที่ `vm.exe` ทำดู

| `VAD` | คืออะไร | ดูจากไหน |
|:---|:---|:---|
| `254680e0` - `254681df` commit `1` | 1 MB ที่เรา reserve ไว้ แล้ว commit ไป 1 page | `0x100` page = 1 MB พอดี |
| `254681e0` - `2546c1df` commit `16384` | 64 MB ที่ commit ทั้งก้อน | `16384` page × 4 KB = 64 MB |
| `73f1230` - `73f132f` commit `56` | Stack ของ thread แรก | จอง 1 MB commit ไปแล้ว `0x38` page |
| `7ffe0` | `KUSER_SHARED_DATA` ที่ `0x7ffe0000` | อ่านได้อย่างเดียว |
| `Mapped Exe` | `.exe` และ `DLL` | มีชื่อไฟล์กำกับ |

มี 2 ประเภทใหญ่ ๆ ครับ

- **`Private`** memory ของ Process นี้คนเดียว (Heap, Stack, `VirtualAlloc`)
- **`Mapped`** memory ที่ผูกกับ **`Section`** ซึ่งแชร์กับ Process อื่นได้ ไม่ว่าจะเป็นไฟล์ธรรมดา (`.nls`), ไฟล์ `Exe` หรือ ก้อนที่ไม่มีไฟล์ (`Pagefile section`)

> [!IMPORTANT] VAD กับ PTE ต่างกันยังไง
> `VAD` คือ **แผน** ("address ช่วงนี้ถูกจองไว้ สิทธิ์ `rw-`") ส่วน `PTE` คือ **ของจริง** ("page นี้อยู่ที่ RAM ตรงนี้") page ที่ commit แต่ยังไม่เคยแตะจะมี `VAD` แต่ยังไม่มี `PTE` ที่ valid และ ตอนเกิด page fault `Kernel` ก็เปิดแผนดู แล้วสร้างของจริงตามนั้น

# Stack โตเองได้ยังไง

ตอนนี้เรามีเครื่องมือครบพอจะตอบคำถามเรื่อง Stack แล้วครับ

```text title="vm.exe" {2,3,4,5,7,8,9,10}
[4] stack
                 00000073F1230000  size=   fa000  RESERVE -
                 00000073F132A000  size=    3000  COMMIT  RW + GUARD
                 00000073F132D000  size=    3000  COMMIT  RW
  StackLimit = 00000073F132D000   StackBase = 00000073F1330000
  -- after using ~200 KB of stack --
                 00000073F1230000  size=   c8000  RESERVE -
                 00000073F12F8000  size=    3000  COMMIT  RW + GUARD
                 00000073F12FB000  size=   35000  COMMIT  RW
  StackLimit = 00000073F12FB000   StackBase = 00000073F1330000
```

Stack 1 MB ของ thread ไม่ได้ถูก commit ทั้งก้อนครับ มันถูกแบ่งเป็น 3 ชั้น

```stack title="Stack ของ thread แรก ตอนเริ่ม"
0x73F1330000 | StackBase | ขอบบน
* 0x73F132D000 | COMMIT RW (3 page) | ส่วนที่ใช้ได้ตอนนี้ `StackLimit` ชี้ที่นี่
! 0x73F132A000 | COMMIT RW + GUARD (3 page) | กับดัก
0x73F1230000 | RESERVE (1000 KB) | จองไว้เฉย ๆ ยังไม่มี memory
```

พอ function เรียกกันลึกลงไปจน `rsp` เลยส่วนที่ใช้ได้ มันจะไปเหยียบ **`Guard Page`**

```flow title="Stack โต 1 ก้าว"
โปรแกรม | เขียนลง Guard Page | เกิด exception `STATUS_GUARD_PAGE_VIOLATION`
Kernel | เห็นว่า address นี้อยู่ใน Stack ของ thread | ไม่ส่ง exception ให้โปรแกรม
Kernel | เอา `GUARD` ออก แล้วสร้าง Guard ชุดใหม่ถัดลงไป | ขยับ `StackLimit` ใน `TEB`
+ โปรแกรม | รันต่อ | ไม่รู้ว่าเกิดอะไรขึ้น
```

ในผลลัพธ์รอบที่ 2 หลังผมให้ function เรียกตัวเองซ้ำจนใช้ Stack ไปประมาณ 200 KB ส่วน `COMMIT RW` โตจาก `0x3000` เป็น `0x35000` ส่วน `RESERVE` หดลง และ `StackLimit` ขยับตามครับ

> 🤔 "แล้วถ้าโตจนสุดส่วนที่จองไว้ล่ะ ?"

ก็หมดครับ 555 ผมให้ `vm.exe` เรียกตัวเองไปเรื่อย ๆ ไม่หยุด

```text title="PowerShell"
PS C:\pwn\in> .\vm.exe o
PS C:\pwn\in> "exit code = 0x{0:x}" -f $LASTEXITCODE
exit code = 0xc00000fd
```

`0xC00000FD` คือ `STATUS_STACK_OVERFLOW` ซึ่งเป็นคนละเรื่องกับ `Stack Buffer Overflow` นะครับ อันนี้คือ Stack **หมด** ไม่ใช่เขียน **ล้น** buffer

> [!TIP]
> ขนาดของ Stack มาจาก field `SizeOfStackReserve` และ `SizeOfStackCommit` ใน header ของ `.exe` (ค่าเริ่มต้น 1 MB และ 4 KB) เดี๋ยวเราจะเจอ field นี้ในบท [PE Format](/pwnbook/windows/internals/pe-format/) ส่วน thread ที่สร้างด้วย `CreateThread` กำหนดเองได้ ในบท [Process และ Thread](/pwnbook/windows/internals/processes-and-threads/) ผมสร้าง thread ที่ขอ Stack `0x10000` แล้วมันถูก commit ให้ทั้ง `0x10000` ตั้งแต่ต้น

# DLL ตัวเดียว หลาย Process

`ntdll.dll` ขนาด 2 MB ถูกโหลดอยู่ในทุก Process ถ้าเครื่องมี 100 Process มันกิน RAM 200 MB ไหม ?

ไม่ครับ เพราะ `DLL` ถูกโหลดผ่าน `Section` (แถว `Mapped Exe` ใน `VAD`) ซึ่งทุก Process ชี้ไปที่ **page ชุดเดียวกันใน RAM**

> 🤔 "แล้วถ้า Process หนึ่งเขียนทับตัวแปร global ใน `ntdll` Process อื่นก็เห็นด้วยสิ ?"

นี่คือหน้าที่ของ **`Copy-on-Write`** ครับ

```text title="vm.exe" {2,3,4,5}
[5] copy-on-write
  ntdll .data    00007FFE10F90000  size=    2000  COMMIT  WRITECOPY
  shared with other processes = 1
  after 1 write  00007FFE10F90000  size=    1000  COMMIT  RW
  shared with other processes = 0
```

ผมเลือก page หนึ่งใน `.data` ของ `ntdll` ตอนแรกสิทธิ์ของมันคือ `WRITECOPY` และ Windows บอกว่า page นี้ **แชร์อยู่** (`shared = 1`)

พอเขียนลงไป **1 byte** (ค่าเดิมด้วยซ้ำ) สิทธิ์กลายเป็น `RW` ธรรมดา และ `shared = 0`

```flow title="เขียนลง page ที่เป็น WRITECOPY"
โปรแกรม | เขียนลง page | `PTE` บอกว่าเขียนไม่ได้ เกิด page fault
Kernel | เห็นว่า `VAD` อนุญาตแบบ copy-on-write | ไม่ใช่ Access Violation
* Kernel | copy page นั้นมาเป็นของ Process นี้คนเดียว | `PTE` ชี้ไป page ใหม่ สิทธิ์ `rw-`
+ โปรแกรม | เขียนได้ | Process อื่นยังเห็นของเดิม
```

สังเกต `size=` ด้วยครับ ตอนแรกทั้ง 2 page (`0x2000`) เป็นก้อนเดียว หลังเขียน เหลือ `0x1000` เพราะถูก copy **แค่ page เดียวที่โดนเขียน** อีก page ยังแชร์อยู่เหมือนเดิม

ผลที่ตามมาสำหรับเราคือ

- โค้ด (`.text`) ของ `DLL` ระบบแชร์กันทุก Process และ **base เดียวกันทุก Process** จนกว่าจะ reboot (นี่คือสาเหตุที่ leak base ของ `ntdll` จาก Process หนึ่งแล้วใช้กับอีก Process ได้ ในบท [ASLR Bypass](/pwnbook/windows/stack-based/aslr-bypass/))
- ถ้าเราแก้โค้ดของ `DLL` ใน Process ตัวเอง (เช่น hook) Process อื่นไม่เห็น

# แล้วมันเกี่ยวอะไรกับ Pwn

| ของในบทนี้ | ไปโผล่ที่ไหน |
|:---|:---|
| 64 KB แรกใช้ไม่ได้ | `NULL Pointer Dereference` exploit ไม่ได้แล้ว |
| Protection ของ page | `DEP`, และ `VirtualProtect` ใน `ROP` chain |
| page ที่ `rwx` | เป้าหมายแรกที่มองหาเวลาอยากวาง shellcode |
| Guard Page ใต้ Stack | overflow ที่เขียน **ลง** ไปเรื่อย ๆ จะชนกับดักก่อน |
| `StackBase` / `StackLimit` ใน `TEB` | หา Stack จาก Arbitrary Read (บท [จาก Arbitrary Read/Write สู่ Code Execution](/pwnbook/windows/heap-based/arbitrary-rw-to-code-execution/)) |
| `Section` ที่แชร์กัน | base ของ `DLL` ระบบเหมือนกันทุก Process |
| `VAD` (แผน) กับ `PTE` (ของจริง) | แก้ `PTE` ตรง ๆ แล้ว `Kernel` ไม่รู้ (บท [PTE Overwrite](/pwnbook/windows/kernel-stack-based/hevd-pte-overwrite/)) |

# สรุป

- address ที่เราเห็นเป็น `Virtual Address` ของ Process นั้นคนเดียว User space กว้างประมาณ 128 TB และ 64 KB แรกใช้ไม่ได้
- page มี 3 สถานะ: `Free`, `Reserved` (จอง address) และ `Committed` (ใช้ได้)
- commit ยังไม่กิน RAM จนกว่าจะแตะ page ครั้งแรก ซึ่งทำให้เกิด page fault ที่ `Kernel` จัดการให้เงียบ ๆ
- `VAD` คือสิ่งที่ `Kernel` ใช้จำว่าแต่ละช่วง address คืออะไร ดูได้ด้วย `!vad`
- Stack โตด้วย `Guard Page` และ `DLL` แชร์กันระหว่าง Process ด้วย `Section` + `Copy-on-Write`

# อ้างอิง

- *Windows Internals, 7th Edition, Part 1* บทที่ 5 Memory Management (Russinovich, Solomon, Ionescu, Yosifovich)
- [VirtualAlloc](https://learn.microsoft.com/en-us/windows/win32/api/memoryapi/nf-memoryapi-virtualalloc) และ [Memory Protection Constants](https://learn.microsoft.com/en-us/windows/win32/memory/memory-protection-constants) ใน Microsoft Learn
- [Thread Stack Size](https://learn.microsoft.com/en-us/windows/win32/procthread/thread-stack-size) ใน Microsoft Learn

ประมาณนี้ครับ!
