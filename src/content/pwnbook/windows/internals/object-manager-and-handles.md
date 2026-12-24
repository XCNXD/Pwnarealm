---
title: Object Manager และ Handle
order: 60
draft: true
description: HANDLE ที่เราส่งไปมาทั้งคอร์สคืออะไรกันแน่ แกะ Handle Table ด้วยมือจนถึง Object Header ถอดรหัส TypeIndex แล้วเดินดู namespace ของ Kernel จาก \\.\ ไปจนถึง \Device
cover: /images/pwnbook/windows/internals/object-manager-and-handles/obj.png
downloads:
  - name: win-internals.zip
    url: /downloads/pwnbook/windows/win-internals.zip
author:
  name: Vicxyle
  url: https://github.com/accuratelyzVicxyle
---

# บทนำ

```c
HANDLE h = CreateFileA("\\\\.\\HackSysExtremeVulnerableDriver", ...);
DeviceIoControl(h, 0x222003, ...);
```

2 บรรทัดนี้อยู่ใน exploit ทุกตัวของเราในส่วน `Kernel` ครับ แต่ลองถามตัวเองดู

- `h` คือค่าอะไร ? ทำไมมันเป็นเลขน้อย ๆ อย่าง `0xd4` ?
- `\\.\HackSysExtremeVulnerableDriver` คือ path ของอะไร มันไม่ใช่ไฟล์บน disk แน่ ๆ
- `Kernel` รู้ได้ยังไงว่า `h` หมายถึง `Driver` ตัวไหน และ เรามีสิทธิ์ทำอะไรกับมัน ?

ส่วนของ `Kernel` ที่ดูแลเรื่องทั้งหมดนี้คือ **`Object Manager`** ครับ

----
# ทุกอย่างคือ Object

ใน Windows ของแทบทุกอย่างที่ `Kernel` จัดการให้ ถูกห่อเป็น **`Object`** แบบเดียวกันหมด

| ประเภท | คืออะไร |
|:---|:---|
| `Process`, `Thread` | `_EPROCESS` และ `_ETHREAD` ที่เราเจอในบทที่แล้ว |
| `File` | ไฟล์ที่ **เปิดอยู่** (รวมถึง `Device` ที่ถูกเปิด) |
| `Event`, `Mutant`, `Semaphore` | ของสำหรับให้ thread รอกัน |
| `Section` | memory ที่แชร์ได้ (บท [Virtual Memory](/pwnbook/windows/internals/virtual-memory/)) |
| `Token` | สิทธิ์ของ Process |
| `Key` | registry key |
| `Device`, `Driver` | อุปกรณ์ และ ตัว `Driver` |
| `Directory`, `SymbolicLink` | ของที่ใช้จัด namespace (เดี๋ยวได้เจอ) |

เพราะห่อแบบเดียวกันหมด `Kernel` เลยใช้กลไกชุดเดียวกับทุกประเภทได้: ตั้งชื่อ, นับ reference, ตรวจสิทธิ์ และ **แจก handle**

โปรแกรมตัวอย่างคือ `obj.c` มันเปิด object 5 ประเภท แล้วพิมพ์ handle ที่ได้

```c title="obj.c" {8,9,10,11,12,13}
#include <windows.h>
#include <stdio.h>

int main(void) {
    HANDLE ev, ev2, proc, tok, file, dev;
    setvbuf(stdout, NULL, _IONBF, 0);

    ev   = CreateEventA(NULL, TRUE, FALSE, "PwnEvent");
    DuplicateHandle(GetCurrentProcess(), ev, GetCurrentProcess(), &ev2, 0, FALSE, DUPLICATE_SAME_ACCESS);
    proc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, GetCurrentProcessId());
    OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &tok);
    file = CreateFileA("C:\\pwn\\in\\obj.txt", GENERIC_READ | GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, 0, NULL);
    dev  = CreateFileA("\\\\.\\HackSysExtremeVulnerableDriver", GENERIC_READ | GENERIC_WRITE, 0, NULL, OPEN_EXISTING, 0, NULL);

    printf("pid     = %lu\n", GetCurrentProcessId());
    printf("event   = %p (PwnEvent)\n", ev);
    printf("event2  = %p (duplicate)\n", ev2);
    printf("process = %p\n", proc);
    printf("token   = %p\n", tok);
    printf("file    = %p\n", file);
    printf("device  = %p\n", dev);
    Sleep(INFINITE);
    return 0;
}
```

![obj](/images/pwnbook/windows/internals/object-manager-and-handles/obj.png "handle ที่ obj.exe ได้มา")

```text title="obj.exe"
pid     = 2616
event   = 00000000000000D4 (PwnEvent)
event2  = 00000000000000D8 (duplicate)
process = 00000000000000DC
token   = 00000000000000E0
file    = 00000000000000E4
device  = 00000000000000E8
```

> [!NOTE]
> ค่า handle ในรูปกับในข้อความไม่ตรงกันเพราะเป็นการรันคนละรอบครับ ผลจาก `WinDbg` ทั้งหมดในบทนี้เป็นของรอบที่ได้ `0xD4`

handle เป็นเลขเรียงกัน **ทีละ 4** และ ไม่ใช่ address แน่นอน

# Handle Table

`HANDLE` คือ **index** ครับ มันชี้เข้าไปในตารางที่ `Kernel` เก็บไว้ให้แต่ละ Process ซึ่งเราเข้าไปแตะจาก User Mode ไม่ได้

```flow title="handle 0xD4 พาไปถึง object ได้ยังไง"
_EPROCESS | `+0x570 ObjectTable` | ชี้ไป `_HANDLE_TABLE`
_HANDLE_TABLE | `+0x008 TableCode` | ชี้ไป array ของ entry (entry ละ 16 byte)
entry ที่ 0xD4 / 4 | `ObjectPointerBits` และ `GrantedAccessBits` | object ไหน และ ทำอะไรได้บ้าง
_OBJECT_HEADER | header 0x30 byte | มีเหมือนกันทุก object
+ Body | ตัว object จริง | เช่น `_KEVENT`, `_EPROCESS`, `_FILE_OBJECT`
```

มาเดินด้วยมือกันครับ `_EPROCESS` ของ `obj.exe` อยู่ที่ `ffffc00e0e142080`

```text title="WinDbg"
lkd> dt nt!_HANDLE_TABLE poi(ffffc00e0e142080+570) TableCode NextHandleNeedingPool QuotaProcess
   +0x000 NextHandleNeedingPool : 0x400
   +0x008 TableCode             : 0xffffac0a`500fe000
   +0x010 QuotaProcess          : 0xffffc00e`0e142080 _EPROCESS
```

`TableCode` ชี้ไปที่ page ที่เก็บ entry (2 bit ล่างบอกว่าตารางมีกี่ชั้น ถ้าเป็น `0` คือชั้นเดียว) page ขนาด `0x1000` ใส่ entry ขนาด 16 byte ได้ 256 ตัว และ `256 × 4 = 0x400` คือค่า `NextHandleNeedingPool` พอดี แปลว่าถ้า Process นี้เปิด handle ถึง `0x400` ตารางจะต้องขยาย

entry ของ handle `0xD4` อยู่ที่ `TableCode + (0xD4 / 4) × 0x10`

```text title="WinDbg" {2,6,7}
lkd> dq ffffac0a`500fe000+(d4/4)*10 L2
ffffac0a`500fe350  c00e15cd`bdf00001 00000000`001f0003
lkd> dt nt!_HANDLE_TABLE_ENTRY ffffac0a`500fe350 ObjectPointerBits GrantedAccessBits Attributes RefCnt
   +0x000 RefCnt            : 0y0000000000000000 (0)
   +0x000 Attributes        : 0y000
   +0x000 ObjectPointerBits : 0y11000000000011100001010111001101101111011111 (0xc00e15cdbdf)
   +0x008 GrantedAccessBits : 0y0000111110000000000000011 (0x1f0003)
```

`Kernel` ประหยัดที่ด้วยการเก็บ pointer แค่ **44 bit** ครับ เพราะ 16 bit บนของ address ใน `Kernel` เป็น `ffff` เสมอ และ 4 bit ล่างเป็น `0` เสมอ (object วางที่ address ที่หาร 16 ลงตัว)

```memory
id: handle-entry
title: ถอด entry ของ handle 0xD4
caption: 8 byte แรกของ entry คือ `c00e15cdbdf00001`
[entry]
bit 63-20 | c00e15cdbdf | ObjectPointerBits (44 bit)
bit 19-17 | 000 | Attributes
bit 16-1 | 0000 | RefCnt
bit 0 | 1 | Unlocked
[ผลลัพธ์]
header | ? | address ของ _OBJECT_HEADER
object | ? | address ของตัว object
--- เอา 44 bit มาต่อท้ายด้วย `0` 1 ตัว (เลื่อนซ้าย 4 bit) แล้วเติม `ffff` ข้างหน้า
bit 63-20 #gold
header = ffffc00e15cdbdf0 | ffff + c00e15cdbdf + 0 #gold
--- ตัว object อยู่ถัดจาก header ไป `0x30` byte
object = ffffc00e15cdbe20 | header + 0x30 #green
```

# Object Header

ข้างหน้า object ทุกตัวมี `_OBJECT_HEADER` ขนาด `0x30` byte

```text title="WinDbg" {2,3,5,8,9}
lkd> dt nt!_OBJECT_HEADER ffffc00e15cdbdf0
   +0x000 PointerCount     : 0n3
   +0x008 HandleCount      : 0n2
   +0x010 Lock             : _EX_PUSH_LOCK
   +0x018 TypeIndex        : 0xc0 ''
   +0x01a InfoMask         : 0xa ''
   +0x01b Flags            : 0 ''
   +0x028 SecurityDescriptor : 0xffffac0a`4d4d416f Void
   +0x030 Body             : _QUAD
```

| Field | ค่า | ความหมาย |
|:---|:---|:---|
| `HandleCount` | `2` | มี handle ชี้มาหา 2 อัน (`0xD4` และ ตัวที่ `DuplicateHandle` สร้างคือ `0xD8`) |
| `PointerCount` | `3` | จำนวน reference ทั้งหมด รวม pointer ที่โค้ดใน `Kernel` ถืออยู่ |
| `TypeIndex` | `0xc0` | object นี้เป็นประเภทอะไร (**เข้ารหัสไว้**) |
| `InfoMask` | `0xa` | มี header เสริมอะไรอยู่ข้างหน้าอีกบ้าง (เช่น ชื่อ, quota) |
| `SecurityDescriptor` | `...416f` | ใครทำอะไรกับ object นี้ได้ (บท [Security Model](/pwnbook/windows/internals/security-model/)) |
| `Body` | `+0x30` | ตัว object เริ่มตรงนี้ |

## ถอดรหัส TypeIndex

`TypeIndex` คือ index ของตาราง `nt!ObTypeIndexTable` ครับ แต่ `0xc0` ใหญ่เกินกว่าที่จะเป็น index จริง ตั้งแต่ Windows 10 ค่านี้ถูก **XOR** ไว้กับของ 2 อย่าง

```c
index จริง = TypeIndex ^ ObHeaderCookie ^ (byte ที่ 2 ของ address ของ header)
```

```text title="WinDbg" {2}
lkd> db nt!ObHeaderCookie L1
fffff801`18128b08  6f
```

header อยู่ที่ `ffffc00e15cd`**`bd`**`f0` byte ที่ 2 คือ `0xbd`

```c
0xc0 ^ 0x6f ^ 0xbd = 0x12
```

```text title="WinDbg" {2,3}
lkd> dt nt!_OBJECT_TYPE poi(nt!ObTypeIndexTable+12*8) Name Index TotalNumberOfObjects TotalNumberOfHandles Key
   +0x010 Name                 : _UNICODE_STRING "Event"
   +0x028 Index                : 0x12 ''
   +0x02c TotalNumberOfObjects : 0x109f
   +0x030 TotalNumberOfHandles : 0x115f
   +0x0c0 Key                  : 0x6e657645
```

ได้ **`Event`** ตรงกับที่เราสร้างด้วย `CreateEventA` ^^ (และ `Key` = `0x6e657645` คือ pool tag `Even` ที่ object ประเภทนี้ใช้)

> 🤔 "จะเข้ารหัสไปทำไม ?"

เพราะ `TypeIndex` เคยเป็นเป้าหมายยอดนิยมของ exploit ครับ ถ้ามีบัค Pool Overflow ที่ล้นไปทับ header ของ object ข้าง ๆ ได้ คนโจมตีจะแก้ `TypeIndex` ให้ชี้ไปช่องที่ตัวเองควบคุมได้ แล้ว `Kernel` ก็จะเรียก function pointer จาก `_OBJECT_TYPE` ปลอม

พอค่านี้ผูกกับ cookie ที่สุ่มตอน boot และ กับ address ของ header เอง คนโจมตีที่ไม่รู้ทั้ง 2 ค่าก็เขียนทับให้ถูกไม่ได้ เราจะกลับมาเรื่องนี้ในบท [Pool Overflow และ Pool Grooming](/pwnbook/windows/kernel-data-only/hevd-pool-overflow/)

`WinDbg` มีคำสั่งที่ทำทั้งหมดนี้ให้ในบรรทัดเดียวครับ

```text title="WinDbg" {5,6,8}
lkd> !handle d4 3 ffffc00e0e142080
PROCESS ffffc00e0e142080
    Image: obj.exe
Handle table at ffffac0a4fb56740 with 59 entries in use
00d4: Object: ffffc00e15cdbe20  GrantedAccess: 001f0003 (Protected) (Inherit) (Audit) Entry: ffffac0a500fe350
Object: ffffc00e15cdbe20  Type: (ffffc00e0e0e07a0) Event
    ObjectHeader: ffffc00e15cdbdf0 (new version)
        HandleCount: 2 PointerCount: 3
        Directory Object: ffffac0a4ba0a660  Name: PwnEvent
```

ตรงกับที่เราคำนวณด้วยมือทุกตัว

# handle ทั้ง 6 ตัว

| Handle | Object | Type | GrantedAccess |
|:---|:---|:---|:---|
| `0xD4` | `ffffc00e15cdbe20` | `Event` | `0x1f0003` |
| `0xD8` | `ffffc00e15cdbe20` | `Event` | `0x1f0003` |
| `0xDC` | `ffffc00e0e142080` | `Process` | `0x1000` |
| `0xE0` | `ffffac0a4e499730` | `Token` | `0x8` |
| `0xE4` | `ffffc00e15cb13c0` | `File` (`\pwn\in\obj.txt`) | `0x12019f` |
| `0xE8` | `ffffc00e15cb2360` | `File` (ไม่มีชื่อ) | `0x12019f` |

มีเรื่องให้สังเกต 4 เรื่องครับ

**1. handle 2 อัน object ตัวเดียว** `0xD4` กับ `0xD8` ชี้ไปที่ address เดียวกัน `DuplicateHandle` ไม่ได้ copy object มันแค่เพิ่ม entry ในตาราง และ เพิ่ม `HandleCount`

**2. handle ของ Process ชี้ไปที่ `_EPROCESS` ตรง ๆ** object ของ `0xDC` คือ `ffffc00e0e142080` ซึ่งก็คือ `_EPROCESS` ของ `obj.exe` ที่เราใช้มาตั้งแต่ต้นบท และ object ของ `0xE0` คือ `_TOKEN` ตัวเดียวกับที่ `_EPROCESS.Token` ชี้

เพราะฉะนั้นแล้ว **ถ้ารู้ว่า handle ชี้ไปที่ไหน ก็รู้ address ใน `Kernel`** นี่คือสิ่งที่ `NtQuerySystemInformation(SystemExtendedHandleInformation)` บอกเราในบท [Kernel Address Leaks](/pwnbook/windows/kernel-data-only/kernel-address-leaks/) ครับ มันคือการ dump ตารางนี้ออกมานั่นเอง

**3. `Device` ที่ถูกเปิดกลายเป็น `File`** `CreateFile` ไม่ว่าจะเปิดไฟล์จริง หรือ เปิด `Device` ของ `HEVD` ก็ได้ object ประเภท `File` (`_FILE_OBJECT`) กลับมาเหมือนกัน มันหมายถึง "การเปิด 1 ครั้ง" ไม่ใช่ตัวไฟล์ หรือ ตัวอุปกรณ์

**4. สิทธิ์อยู่ที่ handle ไม่ใช่ที่ object**

## GrantedAccess

ตอนเปิด object เราต้องบอกว่า **จะเอาสิทธิ์อะไรบ้าง** (`dwDesiredAccess`) `Kernel` ตรวจกับ `SecurityDescriptor` ของ object **ครั้งเดียวตอนเปิด** ถ้าผ่านก็จดสิทธิ์ที่ให้ไว้ใน entry ของ handle

| Handle | ขอไป | ได้ |
|:---|:---|:---|
| `Process` | `PROCESS_QUERY_LIMITED_INFORMATION` | `0x1000` |
| `Token` | `TOKEN_QUERY` | `0x8` |
| `File` | `GENERIC_READ \| GENERIC_WRITE` | `0x12019f` (ถูกแปลงเป็นสิทธิ์เฉพาะของไฟล์) |

หลังจากนั้นทุกครั้งที่ใช้ handle `Kernel` **ดูแค่ `GrantedAccessBits` ใน entry** ไม่กลับไปตรวจ `SecurityDescriptor` อีก

เพราะฉะนั้นแล้ว handle `0xDC` ของเราใช้ `ReadProcessMemory` ไม่ได้ ทั้งที่เป็น Process ของตัวเอง เพราะตอนเปิดเราไม่ได้ขอ `PROCESS_VM_READ`

> [!IMPORTANT] Handle Table เป็นเป้าของ data-only exploit
> ถ้ามี Arbitrary Write ใน `Kernel` การแก้ `GrantedAccessBits` ของ handle ตัวเองจาก `0x1000` เป็น `0x1fffff` (ทุกสิทธิ์) ก็ได้ผลเหมือนเปิดใหม่ด้วยสิทธิ์เต็ม โดยไม่ผ่านการตรวจสิทธิ์เลย ผมยังไม่ได้ทดลองท่านี้ในคอร์ส แต่มันเป็นเหตุผลที่ควรรู้ว่าตารางนี้หน้าตาเป็นยังไง

# Reference Counting

object จะถูก free เมื่อ **ไม่มีใครใช้แล้ว** ซึ่ง `Kernel` รู้จากตัวนับ 2 ตัวใน header

- `HandleCount` ลดลงเมื่อ `CloseHandle`
- `PointerCount` ลดลงเมื่อโค้ดใน `Kernel` เรียก `ObDereferenceObject`

เมื่อ `PointerCount` เป็น `0` object ถึงจะถูกลบจริง

`Driver` ที่รับ handle มาจาก User ต้องเรียก `ObReferenceObjectByHandle` เพื่อแปลงเป็น pointer (ซึ่งเพิ่ม `PointerCount` ให้) และ ต้อง `ObDereferenceObject` คืนเมื่อเลิกใช้ ทุกครั้ง

- ลืมคืน → object ไม่ถูก free ตลอดกาล (leak)
- **คืนเกิน** หรือ เก็บ pointer ไว้โดยไม่เพิ่ม reference → object ถูก free ทั้งที่ยังมีคนถือ pointer อยู่ = **`Use After Free`** ใน `Kernel`

บัค `Kernel` จริง ๆ จำนวนมากเป็นบัคนับ reference ผิดแบบนี้ครับ

> [!TIP]
> ถ้าดู `PointerCount` ของ `Process` (`229346`) หรือ `Token` (`32780`) จะเห็นว่าเยอะผิดปกติ ไม่ได้แปลว่ามีคนถืออยู่เป็นแสนนะครับ `Kernel` รุ่นใหม่ยืม reference ล่วงหน้าไว้เป็นก้อน ๆ จะได้ไม่ต้องแก้ตัวนับบ่อย ตัวเลขนี้เลยอ่านตรง ๆ ไม่ได้

# Namespace ของ Kernel

object ตั้งชื่อได้ครับ และ ชื่อทั้งหมดอยู่ในต้นไม้เดียวกันที่มีรากคือ `\` เหมือน filesystem แต่ **อยู่ใน memory ของ `Kernel` ล้วน ๆ**

```text title="WinDbg" {7,8,9,10,11,12,13}
lkd> !object \
Object: ffffac0a48a6be70  Type: (ffffc00e0e0b5bc0) Directory
    HandleCount: 0 PointerCount: 62
    Directory Object: 00000000  Name: \
    Hash Address          Type                      Name
    ---- -------          ----                      ----
     01  ffffac0a48a4b970 Directory                 ObjectTypes
     10  ffffac0a48a36600 Directory                 GLOBAL??
     19  ffffac0a4ba0a660 Directory                 BaseNamedObjects
     22  ffffac0a4a22c2a0 Directory                 KnownDlls
     30  ffffac0a48a42350 Directory                 Device
     36  ffffac0a48b6c7a0 Directory                 Driver
     18  ffffac0a48a8cd20 Key                       \REGISTRY
     05  ffffac0a48a42be0 SymbolicLink              SystemRoot
     06  ffffac0a4a22dce0 Directory                 Sessions
     ...
```

| Directory | เก็บอะไร |
|:---|:---|
| `\Device` | `Device` ทั้งหมด เช่น `\Device\HarddiskVolume1`, `\Device\HackSysExtremeVulnerableDriver` |
| `\Driver` | object ของ `Driver` แต่ละตัว เช่น `\Driver\HEVD` |
| `\GLOBAL??` | **ทางลัด** จากชื่อที่ User Mode ใช้ ไปหาของจริงใน `\Device` |
| `\BaseNamedObjects` | object ที่โปรแกรมตั้งชื่อเอง เช่น Event, Mutex, Section |
| `\KnownDlls` | `Section` ของ `DLL` ระบบ (บท [Windows Loader](/pwnbook/windows/internals/windows-loader/)) |
| `\ObjectTypes` | object ของ "ประเภท" แต่ละประเภทเอง |

ลองดู `PwnEvent` ของเราอีกรอบครับ `!handle` บอกว่า `Directory Object: ffffac0a4ba0a660` ซึ่งตรงกับ address ของ **`BaseNamedObjects`** ในรายการข้างบนเป๊ะ ชื่อเต็มของมันเลยเป็น `\BaseNamedObjects\PwnEvent` และ Process อื่นเปิด Event ตัวเดียวกันนี้ได้ด้วยชื่อนี้

## \\.\ คืออะไร

ทีนี้ก็ตอบคำถามแรกสุดได้แล้วครับ

```text title="WinDbg" {2,5,7,10}
lkd> !object \GLOBAL??\HackSysExtremeVulnerableDriver
Object: ffffac0a4faa8d70  Type: (ffffc00e0e0b57a0) SymbolicLink
    HandleCount: 0 PointerCount: 1
    Directory Object: ffffac0a48a36600  Name: HackSysExtremeVulnerableDriver
    Target String is '\Device\HackSysExtremeVulnerableDriver'

lkd> !object \Device\HackSysExtremeVulnerableDriver
Object: ffffc00e1376eab0  Type: (ffffc00e0e16ae80) Device
    HandleCount: 0 PointerCount: 2
    Directory Object: ffffac0a48a42350  Name: HackSysExtremeVulnerableDriver
```

```flow title="CreateFile(\"\\\\.\\HackSysExtremeVulnerableDriver\")"
Win32 | `\\.\` ถูกแปลงเป็น `\??\` | prefix ของชื่ออุปกรณ์
Object Manager | `\??\` คือ `\GLOBAL??\` | (รวมกับ directory ส่วนตัวของแต่ละ logon session)
SymbolicLink | `\GLOBAL??\HackSysExtremeVulnerableDriver` | ชี้ไป `\Device\HackSysExtremeVulnerableDriver`
* Device | `_DEVICE_OBJECT` ที่ `ffffc00e1376eab0` | เจ้าของคือ `\Driver\HEVD`
+ ได้ File object | handle `0xE8` | พร้อมส่ง IOCTL
```

`SymbolicLink` ตัวนี้คือสิ่งที่ `HEVD` สร้างไว้ตอนโหลด (`IoCreateSymbolicLink`) ถ้า `Driver` ตัวไหนไม่สร้าง link ไว้ใน `\GLOBAL??` โปรแกรมฝั่ง User ทั่วไปก็เปิดมันด้วย `CreateFile` ไม่ได้

drive `C:` ที่เราใช้ทุกวันก็เป็น `SymbolicLink` แบบเดียวกันครับ `\GLOBAL??\C:` ชี้ไป `\Device\HarddiskVolume1` สังเกตในผลของ `!handle` ข้างบนว่าไฟล์ของเราชื่อ `\pwn\in\obj.txt {HarddiskVolume1}` ไม่มี `C:` อยู่เลย

> [!TIP]
> เครื่องมือ [WinObj](https://learn.microsoft.com/en-us/sysinternals/downloads/winobj) ของ Sysinternals เปิดดู namespace นี้เป็น GUI ได้เหมือน File Explorer เวลาจะหา attack surface ของ `Driver` สักตัว ที่แรกที่ควรดูคือ `\GLOBAL??` ว่ามันเปิด `Device` ชื่ออะไรให้ User เข้าถึงบ้าง แล้วค่อยไปดูว่าใครมีสิทธิ์เปิด

# แล้วมันเกี่ยวอะไรกับ Pwn

| ของในบทนี้ | ไปโผล่ที่ไหน |
|:---|:---|
| handle → address ของ object | leak address ของ `_EPROCESS`, `_TOKEN` ผ่าน `SystemExtendedHandleInformation` |
| `GrantedAccessBits` ใน entry | แก้สิทธิ์ของ handle ตรง ๆ ด้วย Arbitrary Write |
| `_OBJECT_HEADER` อยู่หน้า object ทุกตัวใน pool | เป้าหมายของ Pool Overflow และ เหตุผลที่ `TypeIndex` ถูกเข้ารหัส |
| `PointerCount` / `HandleCount` | บัคนับ reference ผิด → `Use After Free` |
| `\GLOBAL??` และ `SymbolicLink` | หา `Device` ที่เปิดให้ User เข้าถึง |
| `\BaseNamedObjects` | object ที่ตั้งชื่อไว้ ถ้า `SecurityDescriptor` หละหลวม Process สิทธิ์ต่ำก็เปิดได้ |

# สรุป

- ทรัพยากรของ `Kernel` ทุกอย่างเป็น object ที่มี `_OBJECT_HEADER` (`0x30` byte) นำหน้า
- `HANDLE` คือ index (คูณ 4) ของ Handle Table ประจำ Process แต่ละ entry เก็บ pointer แบบย่อ 44 bit และ สิทธิ์ที่ได้ตอนเปิด
- สิทธิ์ถูกตรวจครั้งเดียวตอนเปิด หลังจากนั้นดูจาก `GrantedAccessBits` ใน handle
- `TypeIndex` ถูก XOR กับ `ObHeaderCookie` และ address ของ header เพื่อกันการเขียนทับ
- object ที่มีชื่ออยู่ใน namespace ที่เริ่มจาก `\` และ `\\.\X` คือ `SymbolicLink` ใน `\GLOBAL??` ที่ชี้ไป `\Device\X`

# อ้างอิง

- *Windows Internals, 7th Edition, Part 2* บทที่ 8 หัวข้อ Object Manager
- [WinObj](https://learn.microsoft.com/en-us/sysinternals/downloads/winobj) ของ Sysinternals
- [Object Names](https://learn.microsoft.com/en-us/windows-hardware/drivers/kernel/object-names) และ [Life Cycle of an Object](https://learn.microsoft.com/en-us/windows-hardware/drivers/kernel/life-cycle-of-an-object) ใน Microsoft Learn

ประมาณนี้ครับ!
