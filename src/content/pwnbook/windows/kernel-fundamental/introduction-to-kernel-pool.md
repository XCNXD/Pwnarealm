---
title: Introduction to Kernel Pool
order: 20
draft: true
description: Heap ของ Kernel หน้าตาเป็นยังไง ใครใช้บ้าง แล้วต่างจาก Heap ฝั่ง User ตรงไหน
cover: /images/pwnbook/windows/kernel-fundamental/introduction-to-kernel-pool/cover.png
author:
  name: Vicxyle
  url: https://github.com/accuratelyzVicxyle
---

# บทนำ

ก่อนจะไปเล่นบัค Heap ใน `Kernel` (`Use After Free`, `Pool Overflow` ...) เราต้องรู้ก่อนครับว่ากำลังเล่นกับอะไรอยู่

ฝั่ง User เรามี `malloc` / `HeapAlloc` ฝั่ง `Kernel` ก็มีของแบบเดียวกัน แต่เค้าไม่เรียกว่า Heap ครับ เค้าเรียกว่า **`Pool`**

ข่าวดีคือถ้าอ่านบท [Introduction to Windows Heap Exploitation](/pwnbook/windows/heap-based/introduction-to-windows-heap-exploitation/) กับ [Segment Heap และ Fragmentation](/pwnbook/windows/heap-based/segment-heap-and-fragmentation/) มาแล้ว เกือบทุกอย่างในบทนี้จะคุ้นหมดเลย เพราะตั้งแต่ Windows 10 version 1903 เป็นต้นมา `Pool` ก็ใช้ **`Segment Heap` ตัวเดียวกับฝั่ง User** นั่นแหละครับ

> [!NOTE]
> ตัวอย่างทั้งหมดในบทนี้มาจาก object ของ [HEVD](https://github.com/hacksysteam/HackSysExtremeVulnerableDriver) ที่เราจะใช้ในบทถัดไป (`sc start HEVD` ไว้ได้เลย) และ ดูด้วย `Local Kernel Debugging` เหมือนเดิม

----
# malloc ของ Kernel

| ฝั่ง User | ฝั่ง Kernel | |
|:---|:---|:---|
| `malloc(size)` | `ExAllocatePoolWithTag(type, size, tag)` | ตัวเก่า ไม่ล้าง memory ให้ |
| `calloc(1, size)` | `ExAllocatePool2(flags, size, tag)` | ตัวใหม่ **ล้างเป็น 0 ให้เสมอ** |
| `free(p)` | `ExFreePoolWithTag(p, tag)` | |

เทียบกับ `malloc` แล้วมีของเพิ่มมา 2 อย่างครับ คือ **`type`** กับ **`tag`**

# Pool Type

`Kernel` ไม่ได้มี `Pool` ก้อนเดียว แต่แบ่งตามคุณสมบัติของ memory ครับ ตัวหลัก ๆ มี 3 แบบ

| Type | Page out ลง disk ได้ไหม | รัน code ได้ไหม | ใช้กับ |
|:---|:---|:---|:---|
| `PagedPool` | ได้ | ไม่ | ข้อมูลทั่วไปที่ไม่รีบ (ชื่อไฟล์, registry ...) |
| `NonPagedPoolNx` | ไม่ | ไม่ | ข้อมูลที่ต้องอยู่ใน RAM ตลอด (`_EPROCESS`, object ที่ใช้ตอนจัดการ interrupt) |
| `NonPagedPool` | ไม่ | **ได้** | ของเก่า `Driver` ใหม่ ๆ ไม่ควรใช้แล้ว |

แค่ทฤษฎีเฉย ๆ อาจจะไม่เห็นภาพ เรามาดูของจริงกันดีกว่าครับ `!pte` บอก permission ของ page ที่ address นั้นอยู่ได้

```text title="WinDbg"
lkd> !pte poi(HEVD!g_UseAfterFreeObjectNonPagedPool)        <- object ของ HEVD (NonPagedPool)
                                           VA ffffd689d0594620
...
pfn 2743      ---DA--KWEV  pfn 2746      ---DA--KWEV  pfn 274b      ---DA--KWEV  pfn 56b76     -G-DA--KWEV

lkd> !pte poi(nt!PsInitialSystemProcess)                    <- _EPROCESS ของ System (NonPagedPoolNx)
                                           VA ffffd689d0a9d040
...
pfn 2743      ---DA--KWEV  pfn 2746      ---DA--KWEV  pfn 79000     -GLDA--KW-V  LARGE PAGE pfn 7909d
```

ดูที่ตัวอักษรชุดสุดท้ายครับ `K` = Kernel, `W` = เขียนได้, `E` = รันได้, `V` = valid

- object ของ `HEVD` อยู่ใน page ที่เป็น `KWEV` เขียนได้ และ **รันได้**
- `_EPROCESS` อยู่ใน page ที่เป็น `KW-V` เขียนได้ แต่รันไม่ได้

> [!TIP]
> `NonPagedPool` ที่รันได้คือของขวัญสำหรับ exploit สมัยก่อนเลยครับ (วาง shellcode ลง `Pool` แล้วกระโดดไปได้เลย ไม่ติด `SMEP` เพราะมันเป็น page ของ `Kernel`) Microsoft เลยออก `NonPagedPoolNx` มาแทนตั้งแต่ Windows 8 และ `ExAllocatePool2` ก็ให้ `Nx` เป็นค่า default

# Pool Tag

argument ตัวสุดท้ายคือ `tag` เป็นตัวอักษร 4 ตัวที่ `Driver` ตั้งเองครับ เอาไว้บอกว่า **memory ก้อนนี้ของใคร** เวลามี memory leak หรือ `Pool` พัง จะได้รู้ว่าต้องไปโทษใคร

`HEVD` ใช้ tag `Hack` (เขียนใน code เป็น `'kcaH'` เพราะ little endian)

```text title="WinDbg"
lkd> !poolused 2 Hack
               NonPaged                  Paged
 Tag     Allocs         Used     Allocs         Used
 Hack       521        58352          0            0
```

ตอนนี้มี chunk ที่ติด tag `Hack` อยู่ 521 ก้อน รวม 58352 bytes (= 521 x `0x70`)

> [!NOTE]
> tag ไม่ได้มีผลกับความปลอดภัยอะไรนะครับ แต่สำหรับเรามันมีประโยชน์มากตอน debug เพราะมันบอกได้ทันทีว่า chunk ที่อยู่ข้าง ๆ เป็นของใคร (tag ของ Windows เองดูได้จากไฟล์ `pooltag.txt` ที่มากับ `WinDbg`)

# หน้าตาของ chunk

ผมสั่งให้ `HEVD` สร้าง object ขึ้นมา 1 ตัว (`ExAllocatePoolWithTag(NonPagedPool, 0x60, 'kcaH')`) แล้วดูว่ามันไปอยู่ที่ไหน

![chunk](/images/pwnbook/windows/kernel-fundamental/introduction-to-kernel-pool/pool-chunk.png "object ของ HEVD ใน Pool")

`g_UseAfterFreeObjectNonPagedPool` คือตัวแปร global ของ `HEVD` ที่เก็บ pointer ไปหา object ซึ่งอยู่ที่ `ffffd689d0594620` และ **16 bytes ก่อนหน้านั้น** คือ header ของ chunk ครับ

```stack title="chunk ใน Pool (LFH)"
0x10 bytes | _POOL_HEADER | BlockSize, PoolType, tag `Hack`
* 0x60 bytes | object ของ HEVD | `Callback` + `Buffer` ("A" x 0x54)
```

```text title="WinDbg"
lkd> dt nt!_POOL_HEADER
   +0x000 PreviousSize     : Pos 0, 8 Bits
   +0x000 PoolIndex        : Pos 8, 8 Bits
   +0x002 BlockSize        : Pos 0, 8 Bits
   +0x002 PoolType         : Pos 8, 8 Bits
   +0x004 PoolTag          : Uint4B
   +0x008 ProcessBilled    : Ptr64 _EPROCESS
```

เอา bytes ในรูป `00 00 07 02 48 61 63 6b` มาแกะดู

| bytes | field | ค่า |
|:---|:---|:---|
| `00` | `PreviousSize` | 0 |
| `00` | `PoolIndex` | 0 |
| `07` | `BlockSize` | 7 x `0x10` = **`0x70`** (header `0x10` + ข้อมูล `0x60`) |
| `02` | `PoolType` | |
| `48 61 63 6b` | `PoolTag` | `Hack` |

> [!IMPORTANT]
> ต่างจาก `_HEAP_ENTRY` ของ `NT Heap` ฝั่ง User ตรงที่ `_POOL_HEADER` **ไม่ได้เข้ารหัส** ครับ อ่านได้ตรง ๆ เลย แต่ใน `Segment Heap` header นี้แทบไม่ได้ถูกใช้ตัดสินใจอะไรแล้ว (ขนาดจริงดูจาก metadata ที่แยกเก็บไว้ต่างหาก) การแก้ `BlockSize` เล่นแบบ exploit สมัย Windows 7 เลยใช้ไม่ได้แล้ว

# Segment Heap ใน Kernel

เหมือนฝั่ง User ครับ ขนาดของ chunk เป็นตัวกำหนดว่าใครจะเป็นคนดูแล

| ขนาด (โดยประมาณ) | คนดูแล | นิสัย |
|:---|:---|:---|
| ไม่เกิน `0x200` และ ถูกขอบ่อย | **`LFH`** | chunk ขนาดเท่ากันเรียงติดกัน ไม่มี header ของ `LFH` คั่น เลือกช่องแบบสุ่ม |
| ไม่เกิน `0x200` แต่ยังไม่ค่อยมีคนขอ, หรือ `0x200` ถึงประมาณ `0xfe0` | **`VS`** (Variable Size) | ขนาดปนกันได้ มี header ของตัวเองเพิ่มอีก 16 bytes |
| ใหญ่กว่านั้น | `Segment` / `Large` | ได้ page เต็ม ๆ |

ผมเห็นทั้ง 2 แบบกับ object ตัวเดียวกันของ `HEVD` เลยครับ ขึ้นอยู่กับว่าสร้างตอนไหน

```stack tab="VS" title="VS (สร้างตอนเพิ่งเปิดเครื่อง) รวม 0x80"
* -0x20 | _HEAP_VS_CHUNK_HEADER | เข้ารหัสไว้
-0x10 | _POOL_HEADER
+0x00 | object
```
```stack tab="LFH" title="LFH (หลังขนาดนี้ถูกขอไปเยอะแล้ว) รวม 0x70"
-0x10 | _POOL_HEADER
+0x00 | object
```

```text title="WinDbg: VS (เพิ่งเปิดเครื่อง)"
ffffd689`d0575ce0  f2298392`b4e6ea59 00000000`00000059     <- _HEAP_VS_CHUNK_HEADER (เข้ารหัสอยู่)
ffffd689`d0575cf0  6b636148`02070000 ffffd689`d0575fe9     <- _POOL_HEADER
ffffd689`d0575d00  fffff802`5d1c7c58 41414141`41414141     <- object
```

```text title="WinDbg: LFH (หลัง HEVD ขอขนาดนี้ไปหลายร้อยครั้ง)"
ffffd689`d05945a0  6b636148`02070000 00000000`00000000     <- _POOL_HEADER
ffffd689`d05945b0  fffff802`56ce7af0 42424242`42424242     <- object อีกตัว
...
ffffd689`d0594610  6b636148`02070000 00000000`00000000     <- _POOL_HEADER  (ห่างกัน 0x70 พอดี)
ffffd689`d0594620  fffff802`5d1c7c58 41414141`41414141     <- object ของเรา
```

ใน `LFH` chunk ขนาด `0x70` วางเรียงต่อกันเป๊ะ ๆ ไม่มีอะไรคั่นเลยครับ

## free แล้วเกิดอะไรขึ้น

ตรงนี้คือจุดที่ 2 ตัวนี้นิสัยต่างกันมาก และ มันจะสำคัญกับบทถัดไป ผมลอง `free` object แล้วขอ chunk ขนาดเดิมใหม่ดูว่าจะได้ที่เดิมไหม

| | `VS` | `LFH` |
|:---|:---|:---|
| หลัง `free` | 8 bytes แรกของ `_POOL_HEADER` กลายเป็น pointer (chunk ถูกเอาไปต่อคิวรอ ยังไม่ได้ว่างจริง) | header อยู่เหมือนเดิม ข้อมูลอยู่เหมือนเดิม |
| ขอขนาดเดิมใหม่ | **ไม่ได้ที่เดิม** ผมขอไป 4,096 ครั้งก็ยังไม่ได้ | ได้ที่เดิมภายใน 64 ครั้ง |

```text title="WinDbg: VS chunk หลัง free"
ffffd689`d0575ce0  f2298392`b4e6ea59 00000000`00000059
ffffd689`d0575cf0  ffffd689`d0575c50 ffffd689`d0575fe9     <- tag หายไป กลายเป็น pointer
ffffd689`d0575d00  fffff802`5d1c7c58 41414141`41414141     <- ข้อมูลเก่ายังอยู่ครบ
```

> [!NOTE]
> ที่ `VS` ไม่คืนที่เดิมให้ทันทีเป็นเพราะมันมีสิ่งที่เรียกว่า `Delay Free` ครับ chunk ที่ถูก `free` จะถูกพักไว้ใน list ก่อน พอสะสมได้จำนวนนึงถึงจะถูกปล่อยจริงพร้อมกันทีเดียว (ส่วนนี้ผมอธิบายจากสิ่งที่เห็นใน debugger ประกอบกับงานวิจัยที่อ้างถึงด้านล่างนะครับ ไม่ได้ไล่ code ของ `Kernel` เอง)

เพราะฉะนั้นแล้วสำหรับ exploit **`LFH` คือตัวที่คาดเดาได้ง่ายกว่า** ครับ และ เราบังคับให้ขนาดที่ต้องการไปอยู่ใน `LFH` ได้ ด้วยการขอ chunk ขนาดนั้นเยอะ ๆ ก่อน

# User Heap vs Kernel Pool

| | Heap ฝั่ง User | Kernel Pool |
|:---|:---|:---|
| เจ้าของ | Process ใครของมัน | **แชร์กันทั้งเครื่อง** `Driver` ทุกตัว และ `Kernel` เอง |
| ขอ memory | `malloc` / `HeapAlloc` | `ExAllocatePoolWithTag` / `ExAllocatePool2` |
| header | `_HEAP_ENTRY` (เข้ารหัสใน `NT Heap`) | `_POOL_HEADER` (ไม่เข้ารหัส มี tag) |
| โครงสร้างข้างหลัง | `NT Heap` หรือ `Segment Heap` | `Segment Heap` |
| พัง | Process นั้นตาย | จอฟ้า |
| ใครมาอยู่ข้าง ๆ chunk เรา | object ของโปรแกรมเดียวกัน | **อะไรก็ได้ที่ขนาดใกล้กัน จากใครก็ได้** |

ข้อสุดท้ายคือสิ่งที่ Nate พูดถึงไว้ในบท [Introduction to kernel exploitation](/pwnbook/kernel/fundamental/introduction-to-kernel-exploitation/) ฝั่ง Linux เลยครับ มันมีทั้งข้อดี และ ข้อเสีย

- **ข้อเสีย**: เราเดาไม่ได้ว่าอะไรจะมาอยู่ข้าง ๆ หรือ ใครจะมาเอา chunk ที่เพิ่ง `free` ไป
- **ข้อดี**: เราเลือก object ของ **ใครก็ได้ใน Kernel** ที่ขนาดเท่ากันมาเป็นเหยื่อ หรือ มาเป็นตัวแย่งที่ได้ ไม่จำเป็นต้องเป็นของ `Driver` ที่มีบัค

วิธีรับมือก็เหมือนเดิมครับ **`Pool Spray`** ขอ object ขนาดที่ต้องการเยอะ ๆ จนช่องว่างเต็ม แล้วสิ่งที่เราต้องการก็จะไปตกในตำแหน่งที่เราต้องการเอง

> [!TIP]
> ใน exploit จริงเราต้องหา object ของ Windows ที่ **สร้างจากฝั่ง User ได้, เลือกขนาดได้ และ ใส่ข้อมูลเองได้** มาใช้ spray ครับ ตัวที่ดังที่สุดคือ buffer ของ `Named Pipe` (เขียนข้อมูลลง pipe แล้ว `Kernel` จะเก็บไว้ใน `NonPagedPoolNx` ให้) แต่ `HEVD` ใจดี มี `IOCTL` สำหรับสร้าง object ปลอมมาให้เลย เราเลยยังไม่ต้องใช้

# อ่านต่อ

- [Scoop the Windows 10 pool!](https://github.com/synacktiv/Windows-kernel-SegmentHeap-Aligned-Chunk-Confusion) ของ Corentin Bayet และ Paul Fariello (Synacktiv) อธิบาย `Pool` ยุค `Segment Heap` ไว้ละเอียดมาก

> [!WARNING]
> `!pool` ของ `WinDbg` version เก่า (ตัวที่มากับ Windows SDK) อ่าน `Pool` แบบ `Segment Heap` ไม่ออกครับ มันจะบอกว่า `Pool` พังทั้งที่ไม่ได้พัง ถ้าจะใช้ `!pool` ให้ใช้ `WinDbg` ตัวใหม่จาก Microsoft Store

ประมาณนี้ครับ!
