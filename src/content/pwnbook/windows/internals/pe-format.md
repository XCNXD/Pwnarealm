---
title: PE Format
order: 20
draft: true
description: ผ่าไฟล์ .exe ทีละ header ตั้งแต่ MZ, Section, Data Directory ไปจนถึง Import, Export และ Relocation พร้อมเขียน parser เองด้วย C
cover: /images/pwnbook/windows/internals/pe-format/pe.png
downloads:
  - name: win-internals.zip
    url: /downloads/pwnbook/windows/win-internals.zip
author:
  name: Vicxyle
  url: https://github.com/accuratelyzVicxyle
---

# บทนำ

ในบท [Introduction to Windows Binary Exploitation](/pwnbook/windows/fundamental/introduction-to-windows-binary-exploitation/) ผมบอกไว้สั้น ๆ ว่า `PE` คือ `ELF` ของฝั่ง Windows แล้วเราก็ใช้มันมาตลอดโดยไม่เคยเปิดดูข้างใน

แต่ของหลายอย่างที่เราทำไปแล้ว จริง ๆ มันคือการอ่าน `PE` ทั้งนั้นครับ

- shellcode ที่หา `WinExec` จาก `kernel32.dll` กำลังอ่าน **`Export Table`**
- การ leak address ผ่าน `IAT` คือการอ่านผลลัพธ์ของ **`Import Table`**
- `checksec` บอกว่าเปิด `ASLR` หรือเปล่า ด้วยการอ่าน field **`DllCharacteristics`**
- Stack Cookie อยู่ที่ไหน ก็เขียนอยู่ใน **`Load Config`**

บทนี้เราจะเขียนโปรแกรมที่อ่านไฟล์ `.exe` ทีละ byte เองเลยครับ จะได้เห็นว่าไม่มีอะไรลึกลับ

----
# ภาพรวม

ไฟล์ `PE` (ทั้ง `.exe`, `.dll` และ `.sys`) มีโครงสร้างเดียวกันหมด

```stack title="ไฟล์ PE จากต้นไฟล์ลงไป"
DOS Header | `MZ` ... | มรดกจากยุค DOS สิ่งเดียวที่ยังใช้คือ `e_lfanew`
DOS Stub | "This program cannot be run in DOS mode" | ไม่มีใครอ่าน
* NT Headers | `PE\0\0` + File Header + Optional Header | ข้อมูลหลักของไฟล์
* Section Table | `.text`, `.rdata`, `.data` ... | บอกว่าแต่ละ section อยู่ตรงไหน สิทธิ์อะไร
+ Sections | เนื้อหาจริง | โค้ด และ ข้อมูล
```

parser ของเราคือ `pe.c` ครับ ไม่ถึง 120 บรรทัด และ ใช้ struct ที่ `windows.h` มีให้อยู่แล้ว

```c title="pe.c" collapse={59-110}
#define _CRT_SECURE_NO_WARNINGS
#include <windows.h>
#include <stdio.h>
#include <string.h>

unsigned char *f;
IMAGE_NT_HEADERS64 *nt;
IMAGE_SECTION_HEADER *sec;

// RVA (ตำแหน่งตอนอยู่ใน memory) -> ตำแหน่งในไฟล์
void *at(DWORD rva) {
    int i;
    for (i = 0; i < nt->FileHeader.NumberOfSections; i++)
        if (rva >= sec[i].VirtualAddress && rva < sec[i].VirtualAddress + sec[i].Misc.VirtualSize)
            return f + sec[i].PointerToRawData + (rva - sec[i].VirtualAddress);
    return f + rva;                                   // อยู่ใน header
}

const char *dirname[] = { "EXPORT", "IMPORT", "RESOURCE", "EXCEPTION", "SECURITY", "BASERELOC", "DEBUG", "ARCH",
                          "GLOBALPTR", "TLS", "LOAD_CONFIG", "BOUND_IMPORT", "IAT", "DELAY_IMPORT", "COM", "-" };

int main(int argc, char **argv) {
    FILE *fp = fopen(argv[1], "rb");
    IMAGE_DOS_HEADER *dos;
    IMAGE_OPTIONAL_HEADER64 *o;
    IMAGE_DATA_DIRECTORY *dd;
    long n;
    int i, j;

    fseek(fp, 0, SEEK_END); n = ftell(fp); fseek(fp, 0, SEEK_SET);
    f = malloc(n); fread(f, 1, n, fp);

    dos = (IMAGE_DOS_HEADER *)f;
    nt  = (IMAGE_NT_HEADERS64 *)(f + dos->e_lfanew);
    o   = &nt->OptionalHeader;
    sec = IMAGE_FIRST_SECTION(nt);
    dd  = o->DataDirectory;

    printf("[DOS]  e_magic = %.2s   e_lfanew = %#lx\n", (char *)&dos->e_magic, dos->e_lfanew);
    printf("[NT]   Signature = %.2s   Machine = %#x   NumberOfSections = %d   Characteristics = %#x\n",
           (char *)&nt->Signature, nt->FileHeader.Machine, nt->FileHeader.NumberOfSections, nt->FileHeader.Characteristics);
    printf("[OPT]  Magic = %#x   AddressOfEntryPoint = %#lx   ImageBase = %#llx\n", o->Magic, o->AddressOfEntryPoint, o->ImageBase);
    printf("       SectionAlignment = %#lx   FileAlignment = %#lx   SizeOfImage = %#lx   SizeOfHeaders = %#lx\n",
           o->SectionAlignment, o->FileAlignment, o->SizeOfImage, o->SizeOfHeaders);
    printf("       Subsystem = %d   DllCharacteristics = %#x   SizeOfStackReserve = %#llx   SizeOfStackCommit = %#llx\n",
           o->Subsystem, o->DllCharacteristics, o->SizeOfStackReserve, o->SizeOfStackCommit);

    printf("[SECTIONS]\n       name      RVA       VirtSize  FileOff   FileSize  perm\n");
    for (i = 0; i < nt->FileHeader.NumberOfSections; i++)
        printf("       %-8.8s  %-8lx  %-8lx  %-8lx  %-8lx  %c%c%c\n", sec[i].Name, sec[i].VirtualAddress, sec[i].Misc.VirtualSize,
               sec[i].PointerToRawData, sec[i].SizeOfRawData,
               sec[i].Characteristics & IMAGE_SCN_MEM_READ ? 'r' : '-', sec[i].Characteristics & IMAGE_SCN_MEM_WRITE ? 'w' : '-',
               sec[i].Characteristics & IMAGE_SCN_MEM_EXECUTE ? 'x' : '-');

    printf("[DATA DIRECTORIES]\n");
    for (i = 0; i < 15; i++)
        if (dd[i].VirtualAddress) printf("       [%2d] %-12s RVA = %-8lx size = %lx\n", i, dirname[i], dd[i].VirtualAddress, dd[i].Size);

    if (dd[1].VirtualAddress) {
        IMAGE_IMPORT_DESCRIPTOR *imp = at(dd[1].VirtualAddress);
        printf("[IMPORT]\n");
        for (; imp->Name; imp++) {
            ULONGLONG *ilt = at(imp->OriginalFirstThunk);
            printf("       %-40s ILT = %-6lx IAT = %-6lx :", (char *)at(imp->Name), imp->OriginalFirstThunk, imp->FirstThunk);
            for (j = 0; ilt[j] && j < 3; j++)
                if (ilt[j] >> 63) printf(" #%llu", ilt[j] & 0xffff);
                else printf(" %s", ((IMAGE_IMPORT_BY_NAME *)at((DWORD)ilt[j]))->Name);
            for (; ilt[j]; j++);
            printf(" ... (%d)\n", j);
        }
    }
    if (dd[0].VirtualAddress) {
        IMAGE_EXPORT_DIRECTORY *e = at(dd[0].VirtualAddress);
        DWORD *names = at(e->AddressOfNames), *funcs = at(e->AddressOfFunctions);
        WORD *ords = at(e->AddressOfNameOrdinals);
        printf("[EXPORT]  Name = %s   Base = %lu   NumberOfFunctions = %lu   NumberOfNames = %lu\n",
               (char *)at(e->Name), e->Base, e->NumberOfFunctions, e->NumberOfNames);
        for (j = 2; j < argc; j++)
            for (i = 0; i < (int)e->NumberOfNames; i++)
                if (!strcmp(at(names[i]), argv[j])) {
                    DWORD rva = funcs[ords[i]];
                    printf("       names[%d] = %s -> ordinals[%d] = %d -> functions[%d] = %#lx", i, argv[j], i, ords[i], ords[i], rva);
                    if (rva >= dd[0].VirtualAddress && rva < dd[0].VirtualAddress + dd[0].Size)
                        printf("  (forwarder: \"%s\")", (char *)at(rva));
                    printf("\n");
                }
    }
    if (dd[5].VirtualAddress) {
        IMAGE_BASE_RELOCATION *r = at(dd[5].VirtualAddress);
        int blocks = 0, entries = 0;
        DWORD first_page = r->VirtualAddress;
        WORD first = *(WORD *)(r + 1);
        for (; (unsigned char *)r < (unsigned char *)at(dd[5].VirtualAddress) + dd[5].Size && r->SizeOfBlock;
             r = (IMAGE_BASE_RELOCATION *)((char *)r + r->SizeOfBlock)) {
            blocks++; entries += (r->SizeOfBlock - 8) / 2;
        }
        printf("[RELOC]  %d blocks, %d entries   first: page %#lx type %d offset %#x\n", blocks, entries, first_page, first >> 12, first & 0xfff);
    }
    if (dd[9].VirtualAddress) {
        IMAGE_TLS_DIRECTORY64 *t = at(dd[9].VirtualAddress);
        ULONGLONG *cb = t->AddressOfCallBacks ? at((DWORD)(t->AddressOfCallBacks - o->ImageBase)) : NULL;
        printf("[TLS]    AddressOfCallBacks = %#llx :", t->AddressOfCallBacks);
        for (; cb && *cb; cb++) printf(" %#llx", *cb);
        printf("\n");
    }
    if (dd[10].VirtualAddress) {
        IMAGE_LOAD_CONFIG_DIRECTORY64 *c = at(dd[10].VirtualAddress);
        printf("[LOAD CONFIG]  SecurityCookie = %#llx   GuardCFFunctionCount = %llu   GuardFlags = %#lx\n",
               c->SecurityCookie, c->GuardCFFunctionCount, c->GuardFlags);
    }
    return 0;
}
```

เป้าหมายคือ `arw.exe` จากบท [จาก Arbitrary Read/Write สู่ Code Execution](/pwnbook/windows/heap-based/arbitrary-rw-to-code-execution/)

![pe](/images/pwnbook/windows/internals/pe-format/pe.png "pe.exe อ่าน header ของ arw.exe")

# DOS Header

2 byte แรกของทุกไฟล์ `PE` คือตัวอักษร **`MZ`** (ชื่อย่อของ Mark Zbikowski คนออกแบบ format ของ DOS)

```text title="WinDbg" {1,4}
0:000> db arw L10
00007ff7`a7230000  4d 5a 90 00 03 00 00 00-04 00 00 00 ff ff 00 00  MZ..............
0:000> dt ntdll!_IMAGE_DOS_HEADER
   +0x000 e_magic  : Uint2B
   +0x03c e_lfanew : Int4B
```

field เดียวที่สำคัญคือ **`e_lfanew`** ที่ offset `0x3c` ครับ มันบอกว่า `NT Headers` อยู่ห่างจากต้นไฟล์เท่าไหร่ ของ `arw.exe` คือ `0xf8`

```text title="WinDbg"
0:000> db arw+f8 L18
00007ff7`a72300f8  50 45 00 00 64 86 05 00-a7 23 2c 6b 00 00 00 00  PE..d....#,k....
```

เจอ `PE\0\0` ตามนัด

> [!TIP]
> สังเกตว่าผมอ่าน header จาก **memory** ของ Process ที่รันอยู่ได้เลย เพราะตอนโหลด Windows เอา header ของไฟล์มาวางไว้ที่ต้น image ด้วย (page แรก สิทธิ์ `r--`) นี่คือสิ่งที่ทำให้ shellcode เริ่มจาก base ของ `DLL` แล้วไล่หาทุกอย่างได้เอง

# NT Headers

`NT Headers` ประกอบด้วย 3 ส่วนต่อกัน: `Signature`, `File Header` และ `Optional Header` (ชื่อหลอกครับ ไม่ optional เลย)

```text title="pe.exe"
[NT]   Signature = PE   Machine = 0x8664   NumberOfSections = 5   Characteristics = 0x22
[OPT]  Magic = 0x20b   AddressOfEntryPoint = 0x1694   ImageBase = 0x140000000
       SectionAlignment = 0x1000   FileAlignment = 0x200   SizeOfImage = 0x91000   SizeOfHeaders = 0x400
       Subsystem = 3   DllCharacteristics = 0x8160   SizeOfStackReserve = 0x100000   SizeOfStackCommit = 0x1000
```

| Field | ค่า | ความหมาย |
|:---|:---|:---|
| `Machine` | `0x8664` | x64 (ถ้าเป็น 32-bit จะเป็น `0x14c`) |
| `NumberOfSections` | `5` | จำนวนแถวใน `Section Table` |
| `Characteristics` | `0x22` | `EXECUTABLE_IMAGE` + `LARGE_ADDRESS_AWARE` (ถ้าเป็น `DLL` จะมี `0x2000` ด้วย) |
| `Magic` | `0x20b` | `PE32+` (64-bit) ถ้าเป็น 32-bit คือ `0x10b` |
| `AddressOfEntryPoint` | `0x1694` | จุดแรกที่จะรัน ซึ่งคือโค้ดของ `C Runtime` ไม่ใช่ `main` |
| `ImageBase` | `0x140000000` | base ที่ **อยากได้** ถ้าไม่มี `ASLR` จะได้ที่นี่ |
| `SizeOfImage` | `0x91000` | ขนาดตอนอยู่ใน memory |
| `Subsystem` | `3` | Console (`2` = GUI, `1` = Native เช่น `Driver`) |
| `SizeOfStackReserve` / `Commit` | `0x100000` / `0x1000` | Stack ของ thread แรก: จอง 1 MB commit 4 KB (บท [Virtual Memory](/pwnbook/windows/internals/virtual-memory/)) |

## RVA

address แทบทุกตัวใน `PE` เขียนเป็น **`RVA`** (Relative Virtual Address) ครับ คือ **ระยะห่างจาก base** เพราะตอนสร้างไฟล์ยังไม่มีใครรู้ว่า `ASLR` จะสุ่ม base ไปไว้ที่ไหน

```c
address จริง = base ที่ได้ตอนรัน + RVA
```

`AddressOfEntryPoint = 0x1694` กับ base `0x7ff7a7230000` เลยได้ Entry Point ที่ `0x7ff7a7231694` ตรงกับที่ `Loader` จดไว้

```text title="WinDbg"
   +0x030 DllBase     : 0x00007ff7`a7230000 Void
   +0x038 EntryPoint  : 0x00007ff7`a7231694 Void
```

offset ทุกตัวที่เราใช้ในบทก่อน ๆ อย่าง `arw.exe + 0x1000` ก็คือ `RVA` นี่แหละครับ

## DllCharacteristics: checksec อ่านตรงนี้

`0x8160` คือ flag หลายตัวรวมกัน

| bit | ชื่อ | `arw.exe` (`0x8160`) | `kernel32.dll` (`0x4160`) |
|:---|:---|:---|:---|
| `0x0020` | `HIGH_ENTROPY_VA` (`ASLR` 64-bit เต็ม ๆ) | ✅ | ✅ |
| `0x0040` | `DYNAMIC_BASE` (**`ASLR`**) | ✅ | ✅ |
| `0x0100` | `NX_COMPAT` (**`DEP`**) | ✅ | ✅ |
| `0x4000` | `GUARD_CF` (**`CFG`**) | ❌ | ✅ |
| `0x8000` | `TERMINAL_SERVER_AWARE` | ✅ | ❌ |

เพราะฉะนั้นแล้วตอนเรา link ด้วย `/DYNAMICBASE:NO` ในบท Stack ทั้งหลาย สิ่งที่เปลี่ยนไปในไฟล์คือ **bit เดียว** ตรงนี้ครับ

# Section Table

```text title="pe.exe"
[SECTIONS]
       name      RVA       VirtSize  FileOff   FileSize  perm
       .text     1000      71860     400       71a00     r-x
       .rdata    73000     1340c     71e00     13600     r--
       .data     87000     2698      85400     e00       rw-
       .pdata    8a000     55a4      86200     5600      r--
       .reloc    90000     800       8b800     800       r--
```

| Section | เก็บอะไร |
|:---|:---|
| `.text` | โค้ด |
| `.rdata` | ข้อมูลอ่านอย่างเดียว: string, `IAT`, `Import` / `Export Table`, vtable |
| `.data` | ตัวแปร global ที่เขียนได้ (รวม Stack Cookie ตัวจริง) |
| `.pdata` | ตารางสำหรับ exception บน x64 |
| `.reloc` | รายการ address ที่ต้องแก้ถ้าไม่ได้ base ที่ขอ |

แต่ละ section มีตำแหน่ง **2 ชุด** ครับ ในไฟล์ (`FileOff`) กับใน memory (`RVA`) และ มันไม่เท่ากัน

> 🤔 "ทำไมไม่ให้เท่ากันไปเลย ?"

เพราะในไฟล์ section ถูกจัดให้ลงตัวทุก `0x200` (`FileAlignment`) เพื่อประหยัดที่ แต่ใน memory สิทธิ์ตั้งได้ทีละ page แต่ละ section เลยต้องเริ่มที่ขอบ page (`SectionAlignment` = `0x1000`)

```memory
id: rva-file
title: function win ของ arw.exe อยู่ตรงไหน
caption: ในบทก่อนเราใช้ `arw.exe + 0x1000` เป็น address ของ `win`
[ใน memory (RVA)]
0x0000 | PE Header | r--
0x1000 | .text | r-x
0x73000 | .rdata | r--
[ในไฟล์ (offset)]
0x000 | PE Header ในไฟล์ | 0x400 byte
0x400 | .text ในไฟล์ |
0x71e00 | .rdata ในไฟล์ |
--- `win` อยู่ที่ RVA `0x1000` ซึ่งเป็นต้น `.text` พอดี
0x1000 #gold
--- ในไฟล์ `.text` เริ่มที่ offset `0x400` เพราะฉะนั้นแล้ว byte แรกของ `win` อยู่ที่ offset `0x400` ของไฟล์
0x400 #gold
--- สูตรทั่วไป: offset ในไฟล์ = RVA - RVA ของ section + FileOff ของ section (function `at()` ใน `pe.c`)
0x73000 #dim
0x71e00 #dim
```

`.data` น่าสนใจครับ `VirtSize` คือ `0x2698` แต่ `FileSize` แค่ `0xe00` เพราะตัวแปร global ที่ไม่มีค่าเริ่มต้น (`.bss` ของฝั่ง Linux) ไม่ต้องเก็บในไฟล์ `Loader` เติม 0 ให้ตอนโหลด

# Data Directory

ท้าย `Optional Header` มี array 16 ช่องที่ชื่อ **`Data Directory`** ครับ แต่ละช่องบอก `RVA` และ ขนาดของตารางสำคัญ 1 ตาราง นี่คือ **สารบัญ** ของไฟล์

```text title="pe.exe"
[DATA DIRECTORIES]
       [ 1] IMPORT       RVA = 85a7c    size = 28
       [ 3] EXCEPTION    RVA = 8a000    size = 55a4
       [ 5] BASERELOC    RVA = 90000    size = 800
       [ 6] DEBUG        RVA = 7de00    size = 54
       [10] LOAD_CONFIG  RVA = 7dcc0    size = 140
       [12] IAT          RVA = 73000    size = 2d8
```

| ช่อง | ชื่อ | คืออะไร |
|:---|:---|:---|
| `0` | `EXPORT` | function ที่ไฟล์นี้ให้คนอื่นเรียก (`.exe` ปกติไม่มี) |
| `1` | `IMPORT` | function ที่ต้องการจาก `DLL` อื่น |
| `3` | `EXCEPTION` | ตาราง unwind ของ x64 (`.pdata`) |
| `5` | `BASERELOC` | รายการที่ต้องแก้เมื่อ base เปลี่ยน |
| `9` | `TLS` | ตัวแปรประจำ thread และ `TLS Callback` |
| `10` | `LOAD_CONFIG` | Stack Cookie, ตารางของ `CFG` |
| `12` | `IAT` | ตำแหน่งของ `IAT` |

เราจะดู 4 ตัวที่เกี่ยวกับ exploit มากที่สุดครับ

# Import Table

```text title="pe.exe"
[IMPORT]
       KERNEL32.dll                             ILT = 85aa8  IAT = 73000  : ExitProcess WinExec RtlCaptureContext ... (90)
```

`arw.exe` ต้องการ 90 function จาก `KERNEL32.dll` ตัวเดียว (`printf` และ เพื่อน ๆ ถูก link แบบ static เข้ามาในไฟล์แล้ว)

`Import Table` คือ array ของ `IMAGE_IMPORT_DESCRIPTOR` ครับ `DLL` ละ 1 ตัว ปิดท้ายด้วยตัวที่เป็น 0 ทั้งหมด

```text title="WinDbg"
0:000> dq arw+85a7c L5
00007ff7`a72b5a7c  00000000`00085aa8 00085f08`00000000
00007ff7`a72b5a8c  00000000`00073000 00000000`00000000
00007ff7`a72b5a9c  00000000`00000000
```

| offset | Field | ค่า | คืออะไร |
|:---|:---|:---|:---|
| `+0x00` | `OriginalFirstThunk` | `0x85aa8` | `RVA` ของ **`ILT`** (Import Lookup Table) รายการ **ชื่อ** ที่ต้องการ |
| `+0x0c` | `Name` | `0x85f08` | `RVA` ของ string `"KERNEL32.dll"` |
| `+0x10` | `FirstThunk` | `0x73000` | `RVA` ของ **`IAT`** ที่ `Loader` จะเติม address ให้ |

มี 2 ตารางคู่ขนานกันครับ `ILT` กับ `IAT` ช่องที่ `i` ของทั้งคู่หมายถึง function ตัวเดียวกัน

```text title="WinDbg" {2,3,5,7,10,11}
0:000> dq arw+85aa8 L3
00007ff7`a72b5aa8  00000000`00085d80 00000000`00085d8e
00007ff7`a72b5ab8  00000000`00085d98
0:000> da arw+85d80+2
00007ff7`a72b5d82  "ExitProcess"
0:000> da arw+85d8e+2
00007ff7`a72b5d90  "WinExec"

0:000> dps arw+73000 L3
00007ff7`a72a3000  00007fff`8792dfa0 KERNEL32!ExitProcess
00007ff7`a72a3008  00007fff`87911280 KERNEL32!WinExec
00007ff7`a72a3010  00007fff`87933c10 KERNEL32!RtlCaptureContext
```

```flow title="Loader เติม IAT ยังไง"
Import Descriptor | อ่าน `Name` | รู้ว่าต้องโหลด `KERNEL32.dll`
ILT ช่องที่ 1 | `RVA` ของ `{ Hint, "WinExec" }` | ชื่อ function ที่ต้องการ (`+2` ข้าม `Hint`)
Export Table ของ kernel32 | หา `"WinExec"` | ได้ address จริง
+ IAT ช่องที่ 1 | เขียน address ลงไป | โค้ดเรียกผ่าน `call qword ptr [IAT ช่องที่ 1]`
```

> [!NOTE]
> ถ้า bit บนสุดของช่องใน `ILT` เป็น 1 แปลว่า import ด้วย **เลข** (`Ordinal`) ไม่ใช่ชื่อครับ `pe.c` พิมพ์เป็น `#เลข` ให้ ใน `arw.exe` ไม่มีสักตัว

หลังเติมครบ `Loader` จะเปลี่ยน page ของ `IAT` เป็น **อ่านอย่างเดียว** (เดี๋ยวเราจะเช็คด้วย `!vprot` กันในบทถัดไป) เพราะฉะนั้นแล้วบน Windows เรา **อ่าน** `IAT` เพื่อ leak ได้ แต่ **เขียนทับ** แบบ `GOT` Overwrite ไม่ได้

# Export Table

ฝั่งตรงข้ามของ import ครับ `DLL` ประกาศว่าตัวเองมี function อะไรให้ใช้บ้าง ลองรัน `pe.exe` กับ `kernel32.dll` แล้วให้มันหา 2 ชื่อ

```text title="cmd"
C:\pwn\in> pe.exe C:\Windows\System32\kernel32.dll WinExec HeapAlloc
...
[EXPORT]  Name = KERNEL32.dll   Base = 1   NumberOfFunctions = 1647   NumberOfNames = 1647
       names[1568] = WinExec -> ordinals[1568] = 1568 -> functions[1568] = 0x1280
       names[858] = HeapAlloc -> ordinals[858] = 858 -> functions[858] = 0xa2463  (forwarder: "NTDLL.RtlAllocateHeap")
```

`Export Table` มี array 3 ตัวที่ต้องอ่านต่อกันเป็นทอด ๆ

```flow title="หา address ของ WinExec"
AddressOfNames | array ของ `RVA` ไปหา string ชื่อ เรียงตามตัวอักษร | ไล่เทียบจนเจอ `"WinExec"` ที่ช่อง `1568`
AddressOfNameOrdinals | array ของเลข 2 byte ขนานกับ `AddressOfNames` | ช่อง `1568` บอกว่าใช้ index `1568`
AddressOfFunctions | array ของ `RVA` ของ function | ช่อง `1568` = `0x1280`
+ base + 0x1280 | address จริงของ `WinExec` |
```

ตอนรันจริง `kernel32` ถูกโหลดที่ `0x7fff87910000` บวก `0x1280` ได้ `0x7fff87911280` ซึ่งตรงกับค่าใน `IAT` ของ `arw.exe` ข้างบนเป๊ะ ^^

เพราะฉะนั้นแล้วโค้ด 30 บรรทัดใน shellcode ของบท [Shellcoding](/pwnbook/windows/stack-based/shellcoding/) ที่ดูเหมือนเวทมนตร์ ก็คือการเดิน 3 array นี้ด้วย assembly นั่นเองครับ

## Forwarder

`HeapAlloc` แปลกกว่าเพื่อนครับ `RVA` ของมัน (`0xa2463`) **ไม่ได้ชี้ไปที่โค้ด** แต่ชี้ไปที่ string `"NTDLL.RtlAllocateHeap"`

นี่เรียกว่า **`Forwarder`** ความหมายคือ "ฉันไม่มี function นี้ ไปเอาที่ `RtlAllocateHeap` ใน `ntdll.dll`"

วิธีแยกคือดูว่า `RVA` นั้น **ตกอยู่ในช่วงของ `Export Directory` เอง** หรือเปล่า (`0x98f90` ถึง `0x98f90 + 0xe274`) ถ้าใช่คือ forwarder

> [!WARNING]
> shellcode ที่เขียน `GetProcAddress` เองแบบง่าย ๆ จะพังกับ function ที่เป็น forwarder ครับ เพราะมันจะเอา address ของ string ไป `call` ถ้าจะหา `HeapAlloc` ให้ไปหา `RtlAllocateHeap` จาก `ntdll` ตรง ๆ แทน เราจะทดลองเรื่องนี้ในบท [Windows Loader](/pwnbook/windows/internals/windows-loader/)

และ นี่คือเหตุผลที่ช่อง `HeapAlloc` ใน `IAT` ของ `arw.exe` มี address ของ `ntdll` อยู่ ทั้งที่มัน import จาก `kernel32` ซึ่งเราเอาไปใช้ leak base ของ `ntdll` ในบท Arbitrary Read/Write

# Relocation

ถ้าโค้ดมี address เต็ม ๆ ฝังอยู่ (เช่น pointer ในตาราง) มันถูกคำนวณจาก `ImageBase` ที่ **อยากได้** (`0x140000000`) พอ `ASLR` ย้ายไปที่อื่น ค่าพวกนี้ก็ผิดหมด

`.reloc` คือรายการของ **ตำแหน่งที่ต้องแก้** ครับ

```text title="pe.exe"
[RELOC]  11 blocks, 980 entries   first: page 0x73000 type 10 offset 0x2d8
```

รายการแรกบอกว่า "ที่ `RVA` `0x73000 + 0x2d8` มี address 64-bit อยู่ (type `10` = `DIR64`) ช่วยแก้ด้วย"

```text title="WinDbg"
0:000> dq arw+732d8 L1
00007ff7`a72a32d8  00007ff7`a72322f4
0:000> ln poi(arw+732d8)
(00007ff7`a72322f4)   arw!_guard_check_icall_nop
```

ในไฟล์ค่าตรงนี้คือ `0x1400022f4` แต่ใน memory กลายเป็น `0x7ff7a72322f4` เพราะ `Loader` บวกส่วนต่างเข้าไปให้

```c
delta = base ที่ได้จริง - ImageBase = 0x7ff7a7230000 - 0x140000000
ค่าใหม่ = ค่าในไฟล์ + delta
```

> [!TIP]
> ไฟล์ที่ **ไม่มี `.reloc`** (link ด้วย `/FIXED`) ย้ายไม่ได้ครับ Windows เลยต้องโหลดที่ `ImageBase` เสมอ ต่อให้ระบบเปิด `ASLR` อยู่ module แบบนี้คือของขวัญสำหรับ `ROP` และ เป็นสิ่งที่ `!mona modules` หรือ `checksec` มองหา

โค้ด x64 ส่วนใหญ่ใช้ address แบบ relative กับ `rip` อยู่แล้ว รายการใน `.reloc` เลยมีไม่เยอะ (980 จุดในไฟล์ 580 KB)

# Load Config

```text title="pe.exe"
[LOAD CONFIG]  SecurityCookie = 0x140087080   GuardCFFunctionCount = 0   GuardFlags = 0x100
```

| Field | คืออะไร |
|:---|:---|
| `SecurityCookie` | address ของ **`__security_cookie`** ตัวแปรที่เก็บ Stack Cookie (`0x87000` คือ `.data`) `Loader` จะสุ่มค่าใหม่ใส่ให้ตอนโหลด |
| `GuardCFFunctionCount` | จำนวน function ที่ `CFG` อนุญาตให้ `call` ทางอ้อมได้ |

`arw.exe` ไม่ได้ compile ด้วย `/guard:cf` ตารางเลยว่าง (`0`) ส่วน `kernel32.dll` มี `1537` ตัว ซึ่งคือตารางเดียวกับที่เราไปเจอในบท [vtable Hijacking เมื่อเปิด CFG](/pwnbook/windows/cpp-objects/vtable-hijacking-with-cfg/) ครับ

เพราะฉะนั้นแล้วในบท [/GS Bypass](/pwnbook/windows/stack-based/gs-bypass/) ที่เราต้องรู้ค่า cookie ถ้ามี Arbitrary Read ก็แค่อ่านจาก `base + 0x87080` ตรง ๆ

# ลองกับไฟล์อื่น

`pe.exe` ใช้กับไฟล์ไหนก็ได้ครับ ลองกับของที่เราเคยเล่นดู

| ไฟล์ | สิ่งที่น่าดู |
|:---|:---|
| `kernel32.dll` | `EXPORT` 1647 ตัว, `Characteristics` มี `0x2000` (เป็น `DLL`), มี `DELAY_IMPORT` |
| `ldr.exe` (บทถัดไป) | มี `TLS` directory พร้อม callback 1 ตัว |
| `HEVD.sys` | `Subsystem = 1` (Native) และ import จาก `ntoskrnl.exe` |

เครื่องมือสำเร็จรูปที่ทำแบบเดียวกันก็มี `dumpbin /headers` (มากับ Visual Studio), `!dh` ใน `WinDbg` และ [PE-bear](https://github.com/hasherezade/pe-bear) ที่เป็น GUI

# สรุป

- `PE` เริ่มด้วย `MZ` แล้ว `e_lfanew` ชี้ไปหา `NT Headers` ซึ่งมี `File Header` และ `Optional Header`
- address ในไฟล์เป็น `RVA` (ระยะจาก base) และ ตำแหน่งในไฟล์กับใน memory ไม่เท่ากัน ต้องแปลงผ่าน `Section Table`
- `DllCharacteristics` คือที่ที่ `ASLR`, `DEP` และ `CFG` ถูกประกาศ
- `Data Directory` เป็นสารบัญไปหา `Import`, `Export`, `Relocation`, `TLS` และ `Load Config`
- `Import` ใช้ 2 ตารางคู่กัน (`ILT` = ชื่อ, `IAT` = address) ส่วน `Export` ใช้ 3 array และ บางตัวเป็น forwarder
- ไฟล์ที่ไม่มี `.reloc` ไม่มี `ASLR`

# อ้างอิง

- [PE Format](https://learn.microsoft.com/en-us/windows/win32/debug/pe-format) ใน Microsoft Learn (สเปกตัวจริง)
- [An In-Depth Look into the Win32 Portable Executable File Format](https://learn.microsoft.com/en-us/archive/msdn-magazine/2002/february/inside-windows-win32-portable-executable-file-format-in-detail) ของ Matt Pietrek
- [PE-bear](https://github.com/hasherezade/pe-bear) ของ hasherezade

ประมาณนี้ครับ!
