---
title: Segment Heap และ Fragmentation
order: 15
draft: true
description: ทำไม Heap ถึงเป็นรู แล้ว LFH กับ Segment Heap แก้ปัญหานี้ยังไง
cover: /images/pwnbook/windows/heap-based/segment-heap-and-fragmentation/cover.png
downloads:
  - name: win-segment-heap.zip
    url: /downloads/pwnbook/windows/win-segment-heap.zip
author:
  name: Vicxyle
  url: https://github.com/accuratelyzVicxyle
---

# บทนำ

ในบท [Introduction](/pwnbook/windows/heap-based/introduction-to-windows-heap-exploitation/) ผมบอกไว้ว่า Heap ของ Windows มี 2 แบบ คือ `NT Heap` กับ `Segment Heap` และ มีตัวช่วยชื่อ **`LFH`** ที่ย่อมาจาก **Low Fragmentation Heap**

> 🤔 แล้ว `Fragmentation` คืออะไร ทำไมต้องมี allocator ทั้งตัวเพื่อแก้มัน ?

บทนี้เราจะมาตอบคำถามนี้กันครับ แล้วก็ถือโอกาสเปิดดู `Segment Heap` ของจริงไปด้วยเลย

----
# Fragmentation คืออะไร

สมมติว่าโปรแกรมขอ memory มาเรื่อย ๆ แล้ว `free` ทิ้งไปบางก้อน Heap ก็จะมีหน้าตาแบบนี้ครับ

```stack title="Heap ที่เป็นรู"
0x200 | A
0x200 | ว่าง #dim
0x200 | B
0x200 | ว่าง #dim
0x200 | C
0x200 | ว่าง #dim
```

ตอนนี้เรามีที่ว่างรวมกัน `0x600` bytes ใช่ไหมครับ แต่ถ้าโปรแกรมขอ `malloc(0x300)` ขึ้นมา...

**ไม่มีรูไหนใส่ได้เลยสักรู** เพราะแต่ละรูมีแค่ `0x200` และ มันไม่ได้อยู่ติดกัน allocator เลยต้องไปขอ memory ก้อนใหม่จาก Kernel มาเพิ่ม ทั้ง ๆ ที่มีที่ว่างเหลืออยู่เต็มไปหมด

อาการแบบนี้แหละครับเรียกว่า **`Fragmentation`** (การแตกกระจาย) โปรแกรมที่เปิดทิ้งไว้นาน ๆ อย่าง Browser หรือ Server ถ้าเจอแบบนี้ไปเรื่อย ๆ ก็จะกิน RAM เพิ่มขึ้นเรื่อย ๆ โดยที่ไม่ได้ใช้จริง

| ชนิด | คืออะไร |
|:---|:---|
| **External Fragmentation** | ที่ว่างมีเยอะ แต่แตกเป็นรูเล็ก ๆ ที่ไม่ติดกัน (แบบในรูปข้างบน) |
| **Internal Fragmentation** | ขอ 0x1a8 แต่ได้ช่องขนาด 0x1b0 ส่วนที่เกินมาใช้ไม่ได้ |

# ลองดูของจริง

```c {18,24,28,32,36}
// frag.c
#include <stdio.h>
#include <stdlib.h>
#include <windows.h>

#define N 1000

int inside(char *p, char *lo, char *hi) { return p >= lo && p <= hi; }

int main() {
    static char *p[N];
    char *lo, *hi, *q;
    int i, n;

    setvbuf(stdout, NULL, _IONBF, 0);

    // [1] ขอ chunk ขนาด 0x200 มา 1000 ก้อน
    for (i = 0; i < N; i++) p[i] = malloc(0x200);
    lo = hi = p[0];
    for (i = 0; i < N; i++) { if (p[i] < lo) lo = p[i]; if (p[i] > hi) hi = p[i]; }
    printf("1000 chunks  : %p - %p\n", lo, hi);

    // [2] free ทิ้งแบบก้อนเว้นก้อน -> ได้รูขนาด 0x200 มา 500 รู
    for (i = 0; i < N; i += 2) free(p[i]);
    printf("free 500 holes = %d KB\n\n", 500 * 0x200 / 1024);

    // [3] ขอ 0x300 (ใหญ่กว่ารู) 100 ก้อน ลงรูได้กี่ก้อน ?
    for (n = 0, i = 0; i < 100; i++) { q = malloc(0x300); n += inside(q, lo, hi); }
    printf("malloc(0x300) x 100 : %3d in holes\n", n);

    // [4] ขอ 0x200 (เท่ารูพอดี) 100 ก้อน ลงรูได้กี่ก้อน ?
    for (n = 0, i = 0; i < 100; i++) { q = malloc(0x200); n += inside(q, lo, hi); }
    printf("malloc(0x200) x 100 : %3d in holes\n", n);

    // [5] ขอ 0x100 (เล็กกว่ารู) 100 ก้อน ลงรูได้กี่ก้อน ?
    for (n = 0, i = 0; i < 100; i++) { q = malloc(0x100); n += inside(q, lo, hi); }
    printf("malloc(0x100) x 100 : %3d in holes\n", n);

    getchar();
    return 0;
}
```

โปรแกรมนี้ขอ chunk ขนาด `0x200` มา 1000 ก้อน แล้ว `free` ทิ้งแบบ **ก้อนเว้นก้อน** ให้เกิดรู 500 รู (รวม 250 KB) หลังจากนั้นก็ลองขอ 3 ขนาด แล้วนับว่ามีกี่ก้อนที่ได้ address อยู่ในช่วงเดิม

![frag](/images/pwnbook/windows/heap-based/segment-heap-and-fragmentation/frag-demo.png "บน: `NT Heap` / ล่าง: `Segment Heap`")

| ขอขนาด | ลงในช่วงเดิมได้ | เพราะอะไร |
|:---|:---|:---|
| `0x300` (ใหญ่กว่ารู) | แทบไม่ได้เลย | รูละ `0x200` ใส่ไม่ลง ที่ว่าง 250 KB เลยใช้ไม่ได้ |
| `0x200` (เท่ารูพอดี) | **เกือบทั้งหมด** | ลงรูได้พอดีเป๊ะ |
| `0x100` (เล็กกว่ารู) | แทบไม่ได้เลย | 🤔 |

สองบรรทัดแรกก็ตามที่คิดไว้ครับ แต่บรรทัดสุดท้ายแปลก `0x100` มันเล็กกว่ารูตั้งครึ่งนึง ทำไมถึงไม่ลงรูล่ะ ?

# LFH แก้ปัญหายังไง

คำตอบคือ chunk `0x200` ทั้ง 1000 ก้อนของเราอยู่ใน **`LFH`** ครับ (ขอไปเกิน 17 ครั้งตั้งนานแล้ว)

`LFH` แก้ `Fragmentation` ด้วยวิธีที่ตรงไปตรงมามาก คือ **แยกโซนตามขนาด** ไปเลย แต่ละขนาดมี bucket ของตัวเอง ข้างในถูกหั่นเป็นช่องขนาดเท่ากันทั้งหมด

| | bucket `0x100` | bucket `0x200` | bucket `0x300` |
|:---|:---|:---|:---|
| ช่องที่ 1 | busy | busy | busy |
| ช่องที่ 2 | busy | ว่าง | busy |
| ช่องที่ 3 | busy | busy | ว่าง |
| ช่องที่ 4 | ว่าง | ว่าง | busy |

- รูใน bucket `0x200` จะถูกเติมด้วยคำขอขนาด `0x200` **เท่านั้น** ซึ่งลงได้พอดีเสมอ ไม่มีเศษเหลือ
- คำขอขนาด `0x100` ต้องไปใช้ bucket ของตัวเอง ต่อให้ bucket `0x200` จะว่างแค่ไหนก็ไม่มายุ่ง

เพราะฉะนั้นแล้วรูที่เกิดขึ้นจะ **ถูกใช้ซ้ำได้เสมอ** ตราบใดที่โปรแกรมยังขอขนาดเดิมอยู่ (ซึ่งโปรแกรมส่วนใหญ่ก็เป็นแบบนั้น เพราะ object ชนิดเดียวกันมีขนาดเท่ากัน)

> [!IMPORTANT] แล้วเกี่ยวอะไรกับ pwn ?
> นี่คือเหตุผลเบื้องหลังกฎข้อสำคัญของ `Use After Free` เลยครับ **"ต้องขอ chunk ขนาดเท่ากันมาเสียบแทน"** \
> object ที่ถูก `free` จะทิ้งรูไว้ใน bucket ของขนาดนั้น และ มีแต่คำขอ **ขนาดเดียวกัน** เท่านั้นที่จะได้รูนั้นไป ถ้าเราหาวิธี `malloc` ขนาดเดียวกันพร้อมข้อมูลที่คุมได้ไม่เจอ ก็ทำ `UAF` ไม่ได้

# Segment Heap

`NT Heap` ถูกออกแบบมาตั้งแต่ยุค 90 ครับ `LFH` ก็ถูกแปะเพิ่มเข้ามาทีหลัง พอถึง Windows 10 Microsoft เลยเขียน allocator ตัวใหม่ขึ้นมาทั้งตัวชื่อ **`Segment Heap`** ที่ออกแบบมาเพื่อลด `Fragmentation` และ ลดการกิน memory ตั้งแต่ต้น

| | ใครใช้ |
|:---|:---|
| **`NT Heap`** | โปรแกรม `.exe` ทั่วไป (ค่าเริ่มต้น) |
| **`Segment Heap`** | แอปจาก Microsoft Store, โปรแกรมของระบบบางตัว และ โปรแกรมที่ขอใช้เอง |

## เปิดใช้กับโปรแกรมของเรา

เราสั่งให้ Windows ใช้ `Segment Heap` กับโปรแกรมไหนก็ได้ผ่าน Registry ครับ ผม copy `heap.exe` จากบท Introduction มาเป็น `heapseg.exe` แล้วสั่งแบบนี้

```powershell title="PowerShell (Administrator)"
$k = "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Image File Execution Options\heapseg.exe"
New-Item $k -Force
Set-ItemProperty $k -Name FrontEndHeapDebugOptions -Value 8 -Type DWord
```

![windbg](/images/pwnbook/windows/heap-based/segment-heap-and-fragmentation/seg-windbg.png "`!heap -s` ของ `heapseg.exe`")

`!heap -s` แยกตารางออกมาเป็นสองส่วนเลยครับ ตารางบนคือ `Segment Heap` ส่วน `NT HEAP STATS BELOW` คือ `NT Heap` ที่ยังมีอยู่อีกก้อน

วิธีดูง่าย ๆ ว่า Heap ก้อนไหนเป็นแบบไหนคือดูที่ **`Signature`**

| Signature | ชนิด | struct |
|:---|:---|:---|
| `0xddeeddee` | `Segment Heap` | `ntdll!_SEGMENT_HEAP` |
| `0xeeffeeff` | `NT Heap` | `ntdll!_HEAP` |

## ข้างในมีอะไรบ้าง

จาก `dt ntdll!_SEGMENT_HEAP` ในรูปข้างบน จะเห็นว่ามี `LfhContext`, `VsContext` และ `SegContexts` อยู่ข้างในครับ `Segment Heap` แบ่งงานให้ allocator ย่อย 4 ตัว ตามขนาดที่ขอ

```flow title="Segment Heap เลือก allocator ตามขนาด"
* LFH | ไม่เกิน ~16 KB และ ถูกขอบ่อย | ช่องขนาดเท่ากัน สุ่มตำแหน่ง
+ VS (Variable Size) | ไม่เกิน 128 KB | ขนาดอะไรก็ได้ มี header หน้า chunk
Segment (Back-End) | ไม่เกิน 508 KB | แจกเป็น page
Large | ใหญ่กว่านั้น | ขอจาก Kernel ตรง ๆ
```

ถ้าเทียบกับ `NT Heap` ก็คือ `VS` มาแทน `Back-End` ที่เราเล่นกันในบทอื่น ๆ ส่วน `LFH` ก็ยังอยู่ แต่ถูกเขียนใหม่

# ดู Segment Heap ทำงาน

รัน `heapseg.exe` (โค้ดเดียวกับ `heap.exe` เป๊ะ ขอ `0x1a8` ทั้งหมด 24 ครั้ง) แล้วเทียบกับที่เราเห็นในบท Introduction ครับ

![seg](/images/pwnbook/windows/heap-based/segment-heap-and-fragmentation/seg-demo.png "`heap.exe` ตัวเดิม แต่รันบน `Segment Heap`")

- **`p[0]` ถึง `p[15]`** ห่างกัน `+448` (`0x1c0`) เรียงกันสวยงาม นี่คือ `VS` ครับ `0x1a8` ปัดขึ้นเป็น `0x1b0` บวก header อีก `0x10`
- **ตั้งแต่ `p[16]`** กระโดดไปอยู่อีกที่นึงเลย แล้วระยะห่างก็กลายเป็นเลขที่หารด้วย `432` (`0x1b0`) ลงตัว และ สลับไปมา นี่คือ **`LFH`** เปิดทำงานแล้ว

สังเกตไหมครับว่าใน `LFH` ช่องละ `0x1b0` พอดี **ไม่มีที่สำหรับ header เลย** ต่างจาก `NT Heap` ที่ทุก chunk ต้องมี `_HEAP_ENTRY` นำหน้าเสมอ

| | NT Heap | Segment Heap: VS | Segment Heap: LFH |
|:---|:---|:---|:---|
| header | `_HEAP_ENTRY` (`0x10`) | `_HEAP_VS_CHUNK_HEADER` (`0x10`) | ไม่มี |
| data | `0x1a8` (ยืม 8 bytes จาก chunk ถัดไป) | `0x1b0` | `0x1b0` |
| ระยะห่าง | `0x1b0` | `0x1c0` | `0x1b0` |

`LFH` ของ `Segment Heap` ย้ายข้อมูลของ chunk ทั้งหมด (ช่องไหนว่าง ช่องไหนใช้อยู่) ไปเก็บรวมกันเป็น bitmap ไว้ที่ต้น bucket แทนครับ

# NT Heap vs Segment Heap

| | NT Heap | Segment Heap |
|:---|:---|:---|
| Signature | `0xeeffeeff` | `0xddeeddee` |
| Allocator หลัก | `Back-End` (Free List) | `VS` |
| สำหรับ chunk เล็กที่ขอบ่อย | `LFH` | `LFH` (เขียนใหม่) |
| Header ใน `LFH` | มี (`_HEAP_ENTRY`) | **ไม่มี** |
| Header ที่เหลือ | เข้ารหัสด้วยค่าของ Heap | เข้ารหัสเหมือนกัน (`_HEAP_VS_CHUNK_HEADER`) |
| `free` แล้วขอใหม่ทันที (ยังไม่เข้า `LFH`) | ได้ที่เดิม | ได้ที่เดิม (`a == b` ในรูป) |

> [!TIP] สำหรับคนเขียน exploit
> ข้อที่น่าสนใจที่สุดคือ `LFH` ของ `Segment Heap` **ไม่มี header คั่น** ระหว่าง chunk ครับ ถ้า overflow จาก chunk นึง byte ถัดไปก็คือ **ข้อมูลของ chunk ข้าง ๆ** ทันที ไม่มี header ให้พัง ไม่มีอะไรให้ Windows มาตรวจเจอทีหลังเหมือนในบท `Heap Overflow` \
> ข้อเสียคือเราไม่รู้ว่า chunk ข้าง ๆ เป็นของใคร เพราะตำแหน่งถูกสุ่ม เลยต้องใช้ spray ช่วยเหมือนเดิม

ไฟล์ทั้งหมดอยู่ใน `win-segment-heap.zip` ด้านบนนะครับ

ประมาณนี้ครับ!
