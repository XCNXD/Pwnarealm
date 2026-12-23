---
title: WinDbg Basics
order: 13
draft: false
description: หัดใช้ WinDbg ตั้งแต่เปิดโปรแกรม วาง breakpoint ไปจนถึงอ่าน memory
cover: /images/pwnbook/windows/fundamental/windbg-basics/windbg-bp.png
downloads:
  - name: win-demo.zip
    url: /downloads/pwnbook/windows/win-demo.zip
author:
  name: Vicxyle
  url: https://github.com/accuratelyzVicxyle
date: 2026-12-23
---

# บทนำ

ถ้าฝั่ง Linux เรามี `gdb` เป็นเพื่อนคู่ใจ ฝั่ง Windows ก็มี **`WinDbg`** ครับ

ครั้งแรกที่ผมเปิด `WinDbg` ขึ้นมา ผมพิมพ์ `b main` แล้วก็ `info registers` ลงไปอย่างมั่นใจ ผลคือมันด่ากลับมาทุกคำสั่งเลยครับ 555 เพราะว่าคำสั่งของ `WinDbg` เนี่ย **ไม่เหมือน `gdb` เลยสักตัว**

แต่ไม่ต้องกลัวครับ คำสั่งที่เราใช้กันจริง ๆ มีอยู่ไม่ถึง 20 ตัว และ บทนี้เราจะมาหัดใช้กันทีละตัวเลย

> [!NOTE]
> `WinDbg` มีอยู่ 2 หน้าตานะครับ คือ **`WinDbg` (Classic)** ที่มากับ Windows SDK และ **`WinDbg` ตัวใหม่** ที่โหลดจาก Microsoft Store \
> ใน PwnBook ผมใช้ตัว Classic แต่คำสั่งทั้งหมดใช้ได้เหมือนกันทั้งสองตัวครับ ต่างกันแค่หน้าตา

----
# โปรแกรมตัวอย่าง

```c
// demo.c
#include <stdio.h>
#include <string.h>
#include <windows.h>

int counter = 0x1337;

int add(int a, int b) {
    int sum = a + b;
    counter++;
    return sum;
}

int main() {
    char name[16] = "pwnarealm";
    int result = add(0x41, 0x42);
    printf("hello %s, result = %d\n", name, result);
    MessageBoxA(NULL, name, "demo", MB_OK);
    return 0;
}
```

```bash title="x64 Native Tools Command Prompt"
cl /GS- /Od /Zi demo.c /Fe:demo.exe /link user32.lib /DEBUG
```

> [!TIP] `/Zi` กับ `/DEBUG` สำคัญมาก
> สอง flag นี้จะสร้างไฟล์ `demo.pdb` ออกมาคู่กับ `demo.exe` ครับ ข้างในเก็บ **`Symbol`** หรือก็คือชื่อ function ชื่อตัวแปร และ เลขบรรทัดของ source code \
> ฝั่ง Linux ของพวกนี้จะฝังอยู่ในตัว `ELF` เลย แต่ฝั่ง Windows จะแยกออกมาเป็นไฟล์ `.pdb` ต่างหาก ถ้าไม่มีไฟล์นี้ `WinDbg` ก็จะไม่รู้จักชื่ออะไรในโปรแกรมเราเลยครับ

# เปิดโปรแกรม

เปิด `WinDbg` แล้วไปที่ `File` → `Open Executable...` (`Ctrl+E`) เลือก `demo.exe` หรือจะสั่งจาก command line ก็ได้ครับ

```bash showLineNumbers=false
windbg demo.exe
```

![open](/images/pwnbook/windows/fundamental/windbg-basics/windbg-open.png "หน้าแรกของ WinDbg")

หน้าต่างที่เห็นคือ `Command Window` ครับ ข้างบนเป็น output ส่วนช่องข้างล่างที่มี `0:000>` คือที่ที่เราพิมพ์คำสั่ง

สังเกตไหมครับว่าโปรแกรมเรา **หยุดอยู่ก่อนแล้ว** ทั้ง ๆ ที่เรายังไม่ได้วาง breakpoint เลย

```text
ntdll!LdrpDoDebuggerBreak+0x30:
00007ffc`9e994ec4 cc              int     3
```

`WinDbg` จะหยุดให้เราตั้งแต่ตอนที่ Windows เพิ่งโหลดโปรแกรมเสร็จครับ ยังไปไม่ถึง `main()` เลยด้วยซ้ำ เพื่อให้เรามีเวลาวาง breakpoint ก่อน

> [!NOTE] `0:000>` คืออะไร ?
> เลขตัวแรกคือ Process ที่เท่าไหร่ ตัวหลังคือ Thread ที่เท่าไหร่ครับ ส่วนใหญ่เราจะเห็นเป็น `0:000>` ตลอด \
> ถ้าช่องพิมพ์ขึ้นว่า `*BUSY*` แปลว่าโปรแกรมกำลังรันอยู่ จะพิมพ์คำสั่งไม่ได้ ถ้าอยากหยุดก็กด `Ctrl+Break` ครับ

# Symbol และ Module

ชื่อทุกอย่างใน `WinDbg` จะเขียนในรูปแบบ **`module!ชื่อ`** ครับ เช่น `demo!main` หรือ `ntdll!NtWriteFile`

อยากรู้ว่ามี module อะไรถูกโหลดอยู่บ้าง ใช้ `lm` (List Modules)

```text title="WinDbg"
0:000> lm
start             end                 module name
00007ff7`78660000 00007ff7`786d9000   demo       (deferred)
00007ffc`9c450000 00007ffc`9c7c1000   KERNELBASE   (deferred)
00007ffc`9e060000 00007ffc`9e206000   USER32     (deferred)
00007ffc`9e210000 00007ffc`9e2ce000   KERNEL32   (deferred)
00007ffc`9e8c0000 00007ffc`9eac4000   ntdll      (pdb symbols)          c:\sym\ntdll.pdb\...\ntdll.pdb
...
```

ส่วนอยากรู้ว่า symbol ตัวไหนอยู่ที่ address อะไร ใช้ `x` (Examine Symbols) ใส่ `*` เป็น wildcard ได้ด้วยครับ

```text title="WinDbg"
0:000> x demo!add
00007ff7`78661000 demo!add (int, int)
0:000> x demo!main
00007ff7`78661040 demo!main (void)
0:000> x demo!counter
00007ff7`786d0000 demo!counter = 0n4919
```

> [!WARNING] `0n4919` ไม่ใช่ `0x4919` นะ
> ใน `WinDbg` ตัวเลขทุกตัวเป็น **เลขฐาน 16 เสมอ** ถึงจะไม่มี `0x` นำหน้าก็ตามครับ `bp 1000` คือ `0x1000` ไม่ใช่หนึ่งพัน \
> ส่วนเลขฐาน 10 จะมี `0n` นำหน้า เพราะฉะนั้นแล้ว `0n4919` ก็คือ 4919 ฐานสิบ หรือ `0x1337` นั่นเอง

> [!TIP] Symbol ของ Windows เอง
> `DLL` ของ Windows อย่าง `ntdll.dll` ก็มีไฟล์ `.pdb` ให้โหลดฟรีจาก Microsoft ครับ แค่ตั้ง Symbol Path ไว้ครั้งเดียว (`File` → `Symbol File Path...`)
> ```text
> srv*C:\sym*https://msdl.microsoft.com/download/symbols
> ```
> แล้ว `WinDbg` จะไปโหลดมาเก็บไว้ที่ `C:\sym` ให้เองเวลาที่ต้องใช้

# Breakpoint และ การรัน

```text title="WinDbg"
0:000> bp demo!add
0:000> bl
 0 e 00007ff7`78661000     0001 (0001)  0:**** demo!add
0:000> g
Breakpoint 0 hit
demo!add:
00007ff7`78661000 89542410        mov     dword ptr [rsp+10h],edx ss:00000047`49d7f7c8=00000000
```

- `bp` วาง breakpoint จะใส่เป็นชื่อ หรือ address ก็ได้
- `bl` ดู breakpoint ทั้งหมด ส่วน `bc 0` คือลบตัวที่ 0 (`bc *` ลบทั้งหมด)
- `g` (Go) ปล่อยให้โปรแกรมรันต่อ เหมือน `c` ของ `gdb`

![bp](/images/pwnbook/windows/fundamental/windbg-basics/windbg-bp.png "โปรแกรมหยุดที่ `add` และ WinDbg เปิด source code ให้เราเองเลย")

เพราะว่าเรามี `demo.pdb` อยู่ `WinDbg` เลยเปิดไฟล์ `demo.c` ขึ้นมา แล้ว highlight บรรทัดที่เรากำลังอยู่ให้ด้วยครับ สะดวกมาก ^^

## Register

`r` คำเดียวจบครับ ดูได้ทุกตัว หรือจะระบุชื่อเป็นตัว ๆ ไปก็ได้

```text title="WinDbg"
0:000> r rcx, rdx
rcx=0000000000000041 rdx=0000000000000042
```

`rcx = 0x41` และ `rdx = 0x42` ตรงกับ `add(0x41, 0x42)` ใน source เป๊ะเลยครับ เป็นไปตาม Calling Convention ของ Windows ที่เราคุยกันไปในบทแรก

ถ้าอยากแก้ค่าก็ใช้ `r` เหมือนกัน เช่น `r rax = 539`

## Step

| คำสั่ง | ทำอะไร | gdb |
|:---|:---|:---|
| `p` | ไปต่อ 1 ขั้น ถ้าเจอ `call` จะ **ข้าม** ไปเลย | `ni` |
| `t` | ไปต่อ 1 ขั้น ถ้าเจอ `call` จะ **เข้าไปข้างใน** | `si` |
| `gu` | รันจนกว่าจะ `ret` ออกจาก function นี้ | `finish` |
| `pt` | รันไปจนถึงคำสั่ง `ret` ตัวถัดไป | - |
| `g <address>` | รันไปจนถึง address นั้น | `until` |

![step](/images/pwnbook/windows/fundamental/windbg-basics/windbg-step.png "`p` สามที ดูตัวแปรด้วย `dv` แล้วออกจาก function ด้วย `gu`")

- `dv` (Display Variables) โชว์ตัวแปรทั้งหมดใน function นี้ ตอนนี้ `sum = 0n131` หรือ `0x83` แล้ว
- `gu` พาเรากลับออกมาที่ `main` และ `rax = 0x83` ก็คือค่าที่ `add` return กลับมานั่นเองครับ

> [!NOTE] ทำไม `p` ทีเดียวข้ามไปหลายคำสั่ง ?
> ถ้าดูในรูปดี ๆ จะเห็นว่า `p` พาเราจาก `add+0xc` ไป `add+0x1b` เลยครับ ไม่ได้ไปทีละคำสั่ง \
> เพราะตอนที่มีหน้าต่าง source code เปิดอยู่ `WinDbg` จะอยู่ใน `Source Mode` ที่ step ทีละ **บรรทัดของ C** ถ้าอยากให้ไปทีละคำสั่ง Assembly ให้พิมพ์ `l-t` ก่อนครับ (`l+t` เพื่อกลับมาเหมือนเดิม)

# Disassemble

```text title="WinDbg"
0:000> uf demo!add
demo!add:
00007ff7`78661000 89542410        mov     dword ptr [rsp+10h],edx
00007ff7`78661004 894c2408        mov     dword ptr [rsp+8],ecx
00007ff7`78661008 4883ec18        sub     rsp,18h
00007ff7`7866100c 8b442428        mov     eax,dword ptr [rsp+28h]
00007ff7`78661010 8b4c2420        mov     ecx,dword ptr [rsp+20h]
00007ff7`78661014 03c8            add     ecx,eax
00007ff7`78661016 8bc1            mov     eax,ecx
00007ff7`78661018 890424          mov     dword ptr [rsp],eax
00007ff7`7866101b 8b05dfef0600    mov     eax,dword ptr [demo!counter (00007ff7`786d0000)]
00007ff7`78661021 ffc0            inc     eax
00007ff7`78661023 8905d7ef0600    mov     dword ptr [demo!counter (00007ff7`786d0000)],eax
00007ff7`78661029 8b0424          mov     eax,dword ptr [rsp]
00007ff7`7866102c 4883c418        add     rsp,18h
00007ff7`78661030 c3              ret
```

- `uf <function>` disassemble **ทั้ง function**
- `u <address> L3` disassemble 3 คำสั่งเริ่มจาก address นั้น เช่น `u rip L3`

สองบรรทัดแรกของ `add` คือการเอา `edx` กับ `ecx` ไปเก็บไว้ที่ `[rsp+10h]` และ `[rsp+8]` ครับ ซึ่งตรงนั้นก็คือ **`Shadow Space`** ที่ `main` จองไว้ให้นั่นเอง ได้เห็นของจริงกันแล้ว ^^

# อ่าน Memory

คำสั่งอ่าน memory ทั้งหมดขึ้นต้นด้วย `d` (Display) แล้วตามด้วยตัวอักษรที่บอกว่าอยากดูเป็นอะไรครับ

| คำสั่ง | แสดงเป็น | gdb |
|:---|:---|:---|
| `db` | byte + ASCII | `x/16bx` |
| `dd` | 4 bytes (dword) | `x/4wx` |
| `dq` | 8 bytes (qword) | `x/4gx` |
| `dps` | 8 bytes + **ชื่อ symbol** ถ้ามี | `telescope` ของ pwndbg |
| `da` | string แบบ ASCII | `x/s` |
| `du` | string แบบ Unicode (UTF-16) | - |

ทุกตัวตามด้วย address และ `L<จำนวน>` ได้ เช่น `dq rsp L4` คือดู 4 ตัวเริ่มจาก `rsp`

![mem](/images/pwnbook/windows/fundamental/windbg-basics/windbg-mem.png "Call Stack, Stack และ ตัวแปร `name`")

- `k` คือ Call Stack (เหมือน `bt`) บอกว่าตอนนี้เราอยู่ใน `main` ซึ่งถูกเรียกมาจาก `__scrt_common_main_seh` อีกที
- `dps rsp L6` ดู Stack 6 ช่อง ตัวไหนเป็น address ที่มีชื่อ มันก็จะบอกชื่อให้ด้วย ตัวนี้แหละครับที่เราจะใช้ดู `ROP Chain` กันบ่อยมาก
- `dv /v` บอก address ของตัวแปรแต่ละตัวมาด้วย
- `da name` และ `db name L10` ดู string `"pwnarealm"` ทั้งแบบตัวอักษร และ แบบ byte

> [!TIP]
> ชื่อตัวแปรอย่าง `name` หรือ ชื่อ register อย่าง `rsp` ใช้แทน address ได้เลยครับ ถ้าชื่อมันดันไปซ้ำกับเลขฐาน 16 (เช่นตัวแปรชื่อ `add`) ให้ใส่ `@` นำหน้า register เช่น `@rax` หรือ เขียนชื่อเต็มอย่าง `demo!add`

## เขียน Memory

เปลี่ยนจาก `d` เป็น `e` (Enter) ครับ

```text title="WinDbg"
0:000> ed demo!counter 0xdeadbeef
0:000> dd demo!counter L1
00007ff7`786d0000  deadbeef
```

`eb` เขียนทีละ byte `ed` ทีละ 4 bytes `eq` ทีละ 8 bytes และ `ea` เขียน string

# เครื่องคิดเลข

`?` ใช้คำนวณ หรือ แปลงเลขได้ครับ

```text title="WinDbg"
0:000> ? 41 + 42
Evaluate expression: 131 = 00000000`00000083
0:000> ? poi(demo!counter)
Evaluate expression: 4919 = 00000000`00001337
```

**`poi()`** คือ "ไปอ่านค่าที่ address นี้มา" ครับ เหมือนกับ `*ptr` ในภาษา C ใช้บ่อยมากเวลาต้องไล่ตาม pointer เช่น `dq poi(rsp+8)`

# Permission ของ Memory

```text title="WinDbg"
0:000> !vprot rip
BaseAddress:       00007ff778661000
AllocationBase:    00007ff778660000
AllocationProtect: 00000080  PAGE_EXECUTE_WRITECOPY
RegionSize:        000000000005d000
State:             00001000  MEM_COMMIT
Protect:           00000020  PAGE_EXECUTE_READ
Type:              01000000  MEM_IMAGE
0:000> !vprot rsp
...
Protect:           00000004  PAGE_READWRITE
Type:              00020000  MEM_PRIVATE
```

`!vprot <address>` บอกว่า memory ตรงนั้นมี Permission เป็นอะไร โค้ดของเราเป็น `PAGE_EXECUTE_READ` ส่วน Stack เป็น `PAGE_READWRITE` รันไม่ได้ ซึ่งก็คือ `DEP` นั่นเองครับ

> [!NOTE]
> คำสั่งที่ขึ้นต้นด้วย `!` เรียกว่า `Extension` ครับ เป็นคำสั่งเสริมที่มีคนเขียนเพิ่มเข้ามา ตัวที่เราจะได้ใช้กันบ่อย ๆ ก็เช่น `!vprot`, `!address`, `!peb`, `!teb` และ `!exchain` \
> ส่วนคำสั่งที่ขึ้นต้นด้วย `.` เป็นคำสั่งของตัว debugger เอง เช่น `.cls` ล้างหน้าจอ `.restart` เริ่มโปรแกรมใหม่ และ `.reload` โหลด symbol ใหม่

# เมื่อโปรแกรมพัง

เวลาโปรแกรมพังใน `WinDbg` เราจะเห็นข้อความประมาณนี้ครับ

```text
(2f38.18b4): Access violation - code c0000005 (first chance)
First chance exceptions are reported before any exception handling.
This exception may be expected and handled.
```

`first chance` แปลว่า `WinDbg` เห็น exception นี้ **ก่อน** ที่โปรแกรมจะได้จัดการเองครับ ถ้าเรากด `g` ต่อ Windows ถึงจะส่งต่อให้ Exception Handler ของโปรแกรม ถ้าไม่มีใครรับไว้ก็จะเด้งมาอีกรอบเป็น `second chance` แล้วโปรแกรมก็ตาย

ตอนที่หยุดอยู่ตรงนี้ เราก็ใช้ `r`, `k` และ `dps rsp` ดูได้เลยว่าพังเพราะอะไร และ เราคุมอะไรได้บ้าง

# สรุปคำสั่ง

| ทำอะไร | WinDbg | gdb |
|:---|:---|:---|
| รันต่อ | `g` | `c` |
| วาง / ดู / ลบ breakpoint | `bp` / `bl` / `bc` | `b` / `info b` / `d` |
| step ข้าม / เข้า / ออก | `p` / `t` / `gu` | `ni` / `si` / `finish` |
| ดู register | `r` | `info registers` |
| ดู Call Stack | `k` | `bt` |
| disassemble | `u` / `uf` | `x/i` / `disass` |
| อ่าน memory | `db` `dd` `dq` `dps` `da` | `x/...` |
| เขียน memory | `eb` `ed` `eq` `ea` | `set` |
| หา symbol | `x module!name` | `info address` |
| ดู module | `lm` | `info proc mappings` |
| ตัวแปร local | `dv` | `info locals` |
| คำนวณ | `?` | `p` |
| Permission | `!vprot` / `!address` | `vmmap` |
| เริ่มใหม่ / ออก | `.restart` / `q` | `run` / `q` |

จำไม่ได้ก็ไม่เป็นไรครับ กลับมาเปิดตารางนี้ดูได้เสมอ ใช้ไปสักพักมือมันจะจำเอง

ไฟล์ทั้งหมดอยู่ใน `win-demo.zip` ด้านบนนะครับ

ประมาณนี้ครับ!
