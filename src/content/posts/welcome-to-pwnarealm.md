---
title: "PwnArEalm โฉมใหม่"
date: 2026-12-21
updated: 2026-12-23
description: "ย้ายเว็บมาเป็น static site เร็วขึ้น ไม่ต้องมี server และเปิดให้ทุกคนร่วมเขียนผ่าน GitHub ได้แล้ว"
category: News
tags: [pwnarealm]
cover: /images/welcome.jpg
---

ยินดีต้อนรับสู่ **PwnArEalm** โฉมใหม่ครับ 🎉

เว็บนี้ย้ายจากระบบเดิม (Next.js + MongoDB) มาเป็น static site ทั้งหมด บทความทุกเรื่องเก็บเป็นไฟล์ Markdown ใน GitHub แล้วขึ้นเว็บอัตโนมัติทุกครั้งที่อัปเดต

## มีอะไรบ้าง

- **[Pwnbook](/pwnbook/)**: แบบเรียน Pwnable เรียงตามลำดับ มีโจทย์ให้ดาวน์โหลดไปลองทำ
- **[Blog](/blog/)**: บทความ, CTF writeup และโน้ตต่าง ๆ
- **[ร่วมเขียน](/contribute/)**: ส่ง writeup หรือแก้คำผิดผ่าน Pull Request ได้เลย

> [!TIP]
> กดไอคอนจานสีที่แถบด้านบนเพื่อเปลี่ยนสีธีมของเว็บได้ตามใจชอบ

```c
// ยังเป็นเว็บสาย pwn เหมือนเดิม
char buf[64];
gets(buf); // 👀
```

---

## คู่มือเขียนบทความ

ทุกหน้าบนเว็บนี้เขียนด้วย Markdown ครับ ข้างล่างคือทุกอย่างที่ใช้ได้ แต่ละหัวข้อจะโชว์สิ่งที่ต้องพิมพ์ก่อน แล้วตามด้วยผลลัพธ์จริง

### หัวข้อ

```md
# หัวข้อใหญ่สุด
## หัวข้อใหญ่
### หัวข้อย่อย
#### หัวข้อย่อยลงไปอีก
```

ชื่อเรื่องเป็นหัวข้อบนสุดของหน้าอยู่แล้ว ปกติเลยเริ่มที่ `##` ได้เลยครับ ถ้าบทไหนยาวและอยากแบ่งเป็นตอนใหญ่ ๆ ก็ใช้ `#` ได้ มันจะใหญ่กว่า `##` หนึ่งขั้นและมีเส้นใต้หนากว่า

สารบัญด้านข้างดึง `#` ถึง `###` มาแสดง และเยื้องตามระดับให้เอง โดยนับจากระดับใหญ่สุดที่หน้านั้นใช้ ต้องมีอย่างน้อย 2 หัวข้อสารบัญถึงจะขึ้น

### ตัวอักษร

```md
**ตัวหนา** *ตัวเอียง* ***หนาและเอียง*** ~~ขีดฆ่า~~ `inline code`
```

**ตัวหนา** *ตัวเอียง* ***หนาและเอียง*** ~~ขีดฆ่า~~ `inline code`

เว้นบรรทัดว่างหนึ่งบรรทัดคือขึ้นย่อหน้าใหม่ ถ้าอยากขึ้นบรรทัดใหม่ในย่อหน้าเดิมให้ใส่ `<br>` ท้ายบรรทัด

### ลิงก์

```md
[PAWNYABLE](https://pawnyable.cafe/)
[บทเรียน ret2win](/pwnbook/userland/stack-based/ret2win/)
[กระโดดไปหัวข้อ Callout](#callout)
https://github.com/XCNXD
```

- [PAWNYABLE](https://pawnyable.cafe/)
- [บทเรียน ret2win](/pwnbook/userland/stack-based/ret2win/)
- [กระโดดไปหัวข้อ Callout](#callout)
- https://github.com/XCNXD

ลิงก์ออกนอกเว็บจะเปิดแท็บใหม่ให้เอง ลิงก์ในเว็บให้ขึ้นต้นและปิดท้ายด้วย `/` ส่วนลิงก์ไปหัวข้อในหน้าเดียวกันใช้ `#` ตามด้วยชื่อหัวข้อ ตัวพิมพ์เล็ก และแทนช่องว่างด้วย `-`

### รูปภาพ

```md
![คำอธิบายรูป](/images/welcome.jpg)
```

![คำอธิบายรูป](/images/welcome.jpg)

ในหน้า `/admin/` วางรูปด้วย <kbd>Ctrl</kbd> + <kbd>V</kbd> หรือลากไฟล์มาวางในช่องเขียนได้เลย ระบบจะให้ตั้งชื่อไฟล์ โฟลเดอร์ และข้อความใต้รูป แล้วเก็บรูปไว้ใน `/images/` และแทรกบรรทัดนี้ให้เอง

อยากใส่ข้อความใต้รูป ให้พิมพ์ไว้ในเครื่องหมายคำพูดต่อจากที่อยู่รูป ใช้ `` ` `` ครอบคำที่เป็นโค้ดได้ด้วย

```md
![คำอธิบายรูป](/images/welcome.jpg "ทางแยกของสาย `pwn` ทุกคน")
```

![คำอธิบายรูป](/images/welcome.jpg "ทางแยกของสาย `pwn` ทุกคน")

รูปต้องอยู่บรรทัดของตัวเอง มีบรรทัดว่างคั่นบนล่าง ข้อความใต้รูปถึงจะขึ้น

ถ้าอยากกำหนดขนาดเอง ให้เขียนเป็น HTML แทน

```md
<img src="/images/welcome.jpg" alt="คำอธิบายรูป" width="240">
```

<img src="/images/welcome.jpg" alt="คำอธิบายรูป" width="240">

### ลิสต์

```md
- ข้อแรก
- ข้อสอง
  - ข้อย่อย (เว้นวรรคหน้า 2 ที)

1. ขั้นที่หนึ่ง
2. ขั้นที่สอง

- [x] ทำแล้ว
- [ ] ยังไม่ได้ทำ
```

- ข้อแรก
- ข้อสอง
  - ข้อย่อย (เว้นวรรคหน้า 2 ที)

1. ขั้นที่หนึ่ง
2. ขั้นที่สอง

- [x] ทำแล้ว
- [ ] ยังไม่ได้ทำ

### Quote

```md
> เพราะฉะนั้นแล้ว ถ้าเกิด Buffer Overflow ลงไปทับ `Return Address`
> มันก็จะสามารถควบคุม Control flow ของ function ได้
```

> เพราะฉะนั้นแล้ว ถ้าเกิด Buffer Overflow ลงไปทับ `Return Address`
> มันก็จะสามารถควบคุม Control flow ของ function ได้

### Callout

กล่องข้อความมี 5 แบบหลัก (อีก 3 แบบและแบบพับได้อยู่ที่ [กล่องที่พับได้](#กล่องที่พับได้)) เขียนเหมือน quote แต่บรรทัดแรกเป็น `[!ชนิด]`

```md
> [!NOTE]
> ข้อมูลเสริมที่ควรรู้

> [!TIP]
> เคล็ดลับที่ช่วยให้ทำได้ง่ายขึ้น

> [!IMPORTANT]
> สิ่งที่ต้องรู้ ไม่งั้นไปต่อไม่ได้

> [!WARNING]
> จุดที่พลาดกันบ่อย

> [!CAUTION]
> ทำแล้วอาจพังหรือเสียหายได้
```

> [!NOTE]
> ข้อมูลเสริมที่ควรรู้

> [!TIP]
> เคล็ดลับที่ช่วยให้ทำได้ง่ายขึ้น

> [!IMPORTANT]
> สิ่งที่ต้องรู้ ไม่งั้นไปต่อไม่ได้

> [!WARNING]
> จุดที่พลาดกันบ่อย

> [!CAUTION]
> ทำแล้วอาจพังหรือเสียหายได้

ตั้งชื่อกล่องเองได้โดยพิมพ์ต่อท้ายชนิด และข้างในใส่โค้ด ลิสต์ หรือหลายย่อหน้าได้ตามปกติ

````md
> [!WARNING] อย่าลืม stack alignment
> ถ้า `system()` แล้ว segfault ที่ `movaps` ให้เช็คก่อนเลยว่า
>
> - `rsp` หาร 16 ลงตัวไหม
> - ลองเพิ่ม `ret` gadget เข้าไปหนึ่งตัว
>
> ```py
> payload += p64(ret)
> ```
````

> [!WARNING] อย่าลืม stack alignment
> ถ้า `system()` แล้ว segfault ที่ `movaps` ให้เช็คก่อนเลยว่า
>
> - `rsp` หาร 16 ลงตัวไหม
> - ลองเพิ่ม `ret` gadget เข้าไปหนึ่งตัว
>
> ```py
> payload += p64(ret)
> ```

### Code block

ครอบโค้ดด้วย ` ``` ` สามตัว แล้วตามด้วยชื่อภาษา

````md
```c
char buf[64];
gets(buf);
```
````

```c
char buf[64];
gets(buf);
```

ภาษาที่ใช้บ่อย: `c`, `cpp`, `py`, `asm`, `bash`, `diff`, `json`, `md`, `text` โดย `x86asm`, `assembly` และ `nasm` จะลงสีแบบ `asm` ส่วน `sh` กับ `shell` จะเป็น `bash`

#### เลขบรรทัด

`c`, `cpp`, `py`, `asm`, `js`, `ts` และ `rust` มีเลขบรรทัดให้เอง ภาษาอื่นไม่มี จะเปิด ปิด หรือเริ่มนับจากเลขอื่นก็ได้

````md
```text showLineNumbers
ภาษาอื่นเปิดเลขบรรทัดได้แบบนี้
```

```c showLineNumbers=false
int main(void) { return 0; }
```

```py startLineNumber=40
payload += p64(win)
p.sendline(payload)
```
````

```text showLineNumbers
ภาษาอื่นเปิดเลขบรรทัดได้แบบนี้
```

```c showLineNumbers=false
int main(void) { return 0; }
```

```py startLineNumber=40
payload += p64(win)
p.sendline(payload)
```

#### ชื่อไฟล์และหน้าต่าง terminal

````md
```c title="vuln.c"
void win(void) { system("/bin/sh"); }
```

```bash title="Kali"
$ checksec --file=./chall
```
````

```c title="vuln.c"
void win(void) { system("/bin/sh"); }
```

```bash title="Kali"
$ checksec --file=./chall
```

`bash` จะได้กรอบแบบ terminal เสมอ ไม่ใส่ `title` ก็ได้

> [!NOTE]
> ถ้าบรรทัดแรกของโค้ดเป็น comment ที่เป็นชื่อไฟล์ เช่น `// vuln.c` หรือ `# exploit.py` ระบบจะดึงไปเป็นชื่อไฟล์ให้เอง

#### ไฮไลต์บรรทัด

`{}` คือเน้นบรรทัด `ins={}` คือบรรทัดที่เพิ่ม `del={}` คือบรรทัดที่ลบ ใส่ได้ทั้งเลขเดี่ยวและช่วง เช่น `{1,4-6}`

````md
```c {2} ins={5} del={4}
void vuln(void) {
    char buf[32];
    puts("name?");
    gets(buf);
    fgets(buf, sizeof(buf), stdin);
}
```
````

```c {2} ins={5} del={4}
void vuln(void) {
    char buf[32];
    puts("name?");
    gets(buf);
    fgets(buf, sizeof(buf), stdin);
}
```

ติดป้ายสั้น ๆ ให้บรรทัดได้ด้วย แล้วค่อยอธิบายแต่ละป้ายข้างล่างโค้ด ป้ายควรยาวแค่ตัวสองตัว ถ้ายาวกว่านั้นจะทับโค้ด

````md
```py {"A":1} {"B":2}
payload  = b"A" * 40
payload += p64(elf.sym["win"])
```
````

```py {"A":1} {"B":2}
payload  = b"A" * 40
payload += p64(elf.sym["win"])
```

#### ไฮไลต์คำ

ใส่คำที่อยากเน้นไว้ในเครื่องหมายคำพูด

````md
```asm "rbp-0x20"
lea    rax,[rbp-0x20]
mov    rsi,rax
```
````

```asm "rbp-0x20"
lea    rax,[rbp-0x20]
mov    rsi,rax
```

#### Diff

````md
```diff lang="c"
- gets(buf);
+ fgets(buf, sizeof(buf), stdin);
```
````

```diff lang="c"
- gets(buf);
+ fgets(buf, sizeof(buf), stdin);
```

#### พับโค้ดยาว ๆ

````md
```py collapse={1-4}
from pwn import *

elf = context.binary = ELF("./chall")
p = process()

p.sendline(b"A" * 40 + p64(elf.sym["win"]))
p.interactive()
```
````

```py collapse={1-4}
from pwn import *

elf = context.binary = ELF("./chall")
p = process()

p.sendline(b"A" * 40 + p64(elf.sym["win"]))
p.interactive()
```

#### ตัดบรรทัดยาว

ปกติบรรทัดยาวจะเลื่อนซ้ายขวาได้ ถ้าอยากให้ตัดขึ้นบรรทัดใหม่ให้ใส่ `wrap`

````md
```bash wrap
$ python3 -c 'import sys; sys.stdout.buffer.write(b"A"*40 + b"\x36\x11\x40\x00\x00\x00\x00\x00")' | ./chall
```
````

```bash wrap
$ python3 -c 'import sys; sys.stdout.buffer.write(b"A"*40 + b"\x36\x11\x40\x00\x00\x00\x00\x00")' | ./chall
```

ตัวเลือกทั้งหมดใช้ร่วมกันได้ เช่น ` ```c title="vuln.c" {3} collapse={10-20} `

ตัวเลือกที่พิมพ์ผิดจะถูกข้ามไปเฉย ๆ ไม่ทำให้หน้าพัง เช่น เลขบรรทัดที่ไม่มีอยู่จริง (`{0}`, `{99}`) ข้อความว่าง (`""`) หรือ `frame` ที่ไม่ใช่ `code`, `terminal`, `none`

### Memory แบบขยับได้

อยากให้คนอ่านเห็นว่า memory เปลี่ยนไปยังไงทีละขั้น ไม่ต้องวาดหลายรูปครับ เขียนเป็นข้อความใน code block ภาษา `memory` แล้วเว็บจะวาดให้ ค่าที่เปลี่ยนจะไหลเข้ามาทีละตัวให้เห็นว่าอะไรทับอะไร ตัวชี้อย่าง `rsp` เลื่อนตาม และผูกกับ code block ด้านบนได้ด้วย

ลองกดบรรทัดในโค้ด กดแถบด้านล่าง หรือชี้ที่ช่องดูครับ (ถ้าต้องการแค่ภาพนิ่งภาพเดียว มี [`stack`](#ภาพนิ่ง-stack-flow-chain) ที่เขียนสั้นกว่า)

````md
```c title="vuln.c"
#include <stdio.h>

void win(void) { puts("You win!"); }

int main(void) {
    char buf[32];
    scanf("%s", buf);
    return 0;
}
```
```memory
id: ret2win
title: Stack ของ main()
caption: `main` จอง `buf` ไว้ 32 byte บน stack
code: above
line: 6
[Stack]
buf[0:8]   | 00 00 00 00 00 00 00 00 <- rsp
buf[8:16]  | 00 00 00 00 00 00 00 00
buf[16:24] | 00 00 00 00 00 00 00 00
buf[24:32] | 00 00 00 00 00 00 00 00
saved rbp  | 0x00007fffffffde00 <- rbp
ret        | 0x00007ffff7dd5d68 | กลับไป libc
frame: main() = buf[0:8] .. ret
[Registers]
rip | 0x401154 <main+8>
--- `scanf("%s")` ไม่จำกัดความยาว พิมพ์ `"A" * 32` ก็เต็ม `buf` พอดี
line: 7
buf[0:8] .. buf[24:32] = 41 41 41 41 41 41 41 41 #gold
rip = 0x40116a <main+30>
--- พิมพ์ต่ออีก 8 ตัว ล้นไปทับ `saved rbp`
saved rbp = 41 41 41 41 41 41 41 41 #red
--- ตามด้วย address ของ `win` แบบ little endian ทับ `ret`
ret = 36 11 40 00 00 00 00 00 | win() #green
--- `return` ทำ `leave; ret` ดึงค่าจากช่อง `ret` ไปใส่ `rip`
line: 8
rsp -> ret
rbp -> none
rip = 0x401136 <win> #green
buf[0:8] .. buf[24:32] #dim
--- โปรแกรมกระโดดไปรัน `win` แทนที่จะกลับไป libc
line: 3
```
````

```c title="vuln.c"
#include <stdio.h>

void win(void) { puts("You win!"); }

int main(void) {
    char buf[32];
    scanf("%s", buf);
    return 0;
}
```
```memory
id: ret2win
title: Stack ของ main()
caption: `main` จอง `buf` ไว้ 32 byte บน stack
code: above
line: 6
[Stack]
buf[0:8]   | 00 00 00 00 00 00 00 00 <- rsp
buf[8:16]  | 00 00 00 00 00 00 00 00
buf[16:24] | 00 00 00 00 00 00 00 00
buf[24:32] | 00 00 00 00 00 00 00 00
saved rbp  | 0x00007fffffffde00 <- rbp
ret        | 0x00007ffff7dd5d68 | กลับไป libc
frame: main() = buf[0:8] .. ret
[Registers]
rip | 0x401154 <main+8>
--- `scanf("%s")` ไม่จำกัดความยาว พิมพ์ `"A" * 32` ก็เต็ม `buf` พอดี
line: 7
buf[0:8] .. buf[24:32] = 41 41 41 41 41 41 41 41 #gold
rip = 0x40116a <main+30>
--- พิมพ์ต่ออีก 8 ตัว ล้นไปทับ `saved rbp`
saved rbp = 41 41 41 41 41 41 41 41 #red
--- ตามด้วย address ของ `win` แบบ little endian ทับ `ret`
ret = 36 11 40 00 00 00 00 00 | win() #green
--- `return` ทำ `leave; ret` ดึงค่าจากช่อง `ret` ไปใส่ `rip`
line: 8
rsp -> ret
rbp -> none
rip = 0x401136 <win> #green
buf[0:8] .. buf[24:32] #dim
--- โปรแกรมกระโดดไปรัน `win` แทนที่จะกลับไป libc
line: 3
```

จากข้อความก็สั่งให้ภาพไปขั้นไหนก็ได้ เช่น [ดูตอน `ret` โดนทับ](#ret2win:3) หรือ [กลับไปตอนเริ่ม](#ret2win:0)

#### ส่วนหัวและช่อง

ส่วนบนสุดของ block คือหน้าตาตอนเริ่ม

| เขียน | ผล |
| :--- | :--- |
| `title: ข้อความ` | ชื่อของภาพ ไม่ใส่ก็ได้ |
| `caption: ข้อความ` | คำอธิบายตอนเริ่ม ไม่ใส่ก็ได้ |
| `id: ชื่อ` | ตั้งชื่อภาพ ไว้ให้ลิงก์ในข้อความอ้างถึง |
| `[Stack]` | เริ่มกลุ่มใหม่ มีกี่กลุ่มก็ได้ เช่น `[Registers]` |
| `[Memory] bytes` | กลุ่มแนวนอน หนึ่งกล่องต่อหนึ่ง byte |
| `ชื่อ \| ค่า \| หมายเหตุ` | หนึ่งช่อง หมายเหตุไม่ใส่ก็ได้ ชื่อช่องห้ามซ้ำ |
| `<- rsp, rbp` | ต่อท้ายช่อง บอกว่าตัวชี้ไหนชี้อยู่ตอนเริ่ม |
| `#red` | ต่อท้ายช่อง ใส่สี (ดูหัวข้อสีด้านล่าง) |
| `frame: ชื่อ = ก .. ข` | วาดวงเล็บครอบช่อง ก ถึง ข พร้อมชื่อ เช่น stack frame ของฟังก์ชัน |
| `// ข้อความ` | comment ไม่แสดงผล |

ค่าที่เป็น byte ล้วน เช่น `41 41 41 41` จะมี ASCII ต่อท้ายให้เอง และพอชี้หรือแตะที่ช่อง แถบใต้ภาพจะบอกค่าแบบ little endian กับค่าก่อนขั้นนี้ให้

#### แต่ละขั้น

| เขียน | ผล |
| :--- | :--- |
| `--- คำอธิบาย` | เริ่มขั้นใหม่ คำอธิบายใช้ `` ` `` ครอบโค้ดได้ |
| `ชื่อ = ค่าใหม่` | เปลี่ยนค่า ต่อ `\| หมายเหตุ` และ `#สี` ได้ |
| `ก .. ข = ค่า` | เปลี่ยนทุกช่องตั้งแต่ ก ถึง ข |
| `ชื่อ #สี` | เปลี่ยนแค่สี ใช้กับ `ก .. ข` ได้ |
| `rsp -> ชื่อ` | ย้ายตัวชี้ไปช่องนั้น ใช้ `rsp -> none` เพื่อซ่อน |
| `line: 7` | บรรทัดของโค้ดที่ขั้นนี้พูดถึง ใส่ `3-5` หรือ `3, 7` ก็ได้ |

ขั้นไหนไม่เปลี่ยนอะไร ค่าเดิมกับสีเดิมจะอยู่ต่อ

#### สี

```memory
title: สีที่ใช้ได้
[สี]
ไม่ใส่สี | 00 00 00 00 | ช่องปกติ
gold    | 41 41 41 41 | จุดที่กำลังพูดถึง หรือค่าที่เพิ่งเขียน #gold
red     | 41 41 41 41 | โดนทับ พัง หรืออันตราย #red
green   | 36 11 40 00 | ค่าที่เราคุมได้ หรือเป้าหมาย #green
blue    | 00 3f 9a c1 | ข้อมูลที่อยากให้สังเกต เช่น canary หรือ leak #blue
dim     | 00 00 00 00 | ไม่เกี่ยวกับขั้นนี้แล้ว #dim
```

ความหมายเป็นแค่ข้อแนะนำ ใช้ให้เหมือนกันทั้งเว็บจะอ่านง่ายครับ มีอีกสองคำที่ไม่ใช่สี `#none` คือเอาสีออก และ `#hidden` คือซ่อนช่อง

ในกลุ่มแบบ `bytes` สีจะลงเฉพาะ byte ที่ค่าเปลี่ยนในขั้นนั้น เลยเห็นชัดว่าขั้นนี้เขียนทับไปกี่ byte

````md
```memory
title: strcpy(A, "ABCDE")
caption: ก่อนเรียก `strcpy` ตัวแปร `A` ว่าง ส่วน `B` เก็บ `0x12345678` แบบ little endian
[Memory] bytes
A | 00 00 00 00
B | 78 56 34 12
--- `strcpy` เขียน `"ABCD"` ลง `A` ครบ 4 byte พอดี
A = 41 42 43 44 #green
--- แต่ยังเหลือ `'E'` กับ `\0` เลยล้นไปทับ 2 byte แรกของ `B`
B = 45 00 34 12 #red
```
````

```memory
title: strcpy(A, "ABCDE")
caption: ก่อนเรียก `strcpy` ตัวแปร `A` ว่าง ส่วน `B` เก็บ `0x12345678` แบบ little endian
[Memory] bytes
A | 00 00 00 00
B | 78 56 34 12
--- `strcpy` เขียน `"ABCD"` ลง `A` ครบ 4 byte พอดี
A = 41 42 43 44 #green
--- แต่ยังเหลือ `'E'` กับ `\0` เลยล้นไปทับ 2 byte แรกของ `B`
B = 45 00 34 12 #red
```

#### ช่องที่โผล่มาทีหลัง

stack โตและหดได้ ให้ประกาศช่องไว้ก่อนแล้วใส่ `#hidden` พอถึงขั้นที่กำหนดค่าหรือสีให้ ช่องจะกางออกมาเอง และใส่ `#hidden` อีกครั้งเพื่อหุบกลับ ภาพจะจองความสูงของขั้นที่สูงที่สุดไว้ตั้งแต่แรก ปุ่มเลยอยู่ที่เดิมทุกขั้น กดรัว ๆ ได้

````md
```memory
title: call แล้ว push rbp
caption: ก่อน `call vuln` บน stack มีแค่ตัวแปรของ `main`
[Stack]
saved rbp | 0x00007fffffffde20 #hidden
ret addr  | 0x0000000000401189 #hidden
local     | 0x00000000deadbeef <- rsp
--- `call vuln` ดัน address ของคำสั่งถัดไปลง stack
ret addr #gold
rsp -> ret addr
--- `push rbp` เก็บ `rbp` ของ `main` ไว้
saved rbp #gold
ret addr #none
rsp -> saved rbp
--- ตอนจบ `leave; ret` ดึงทั้งสองช่องออก stack กลับมาเหมือนเดิม
saved rbp .. ret addr #hidden
rsp -> local
```
````

```memory
title: call แล้ว push rbp
caption: ก่อน `call vuln` บน stack มีแค่ตัวแปรของ `main`
[Stack]
saved rbp | 0x00007fffffffde20 #hidden
ret addr  | 0x0000000000401189 #hidden
local     | 0x00000000deadbeef <- rsp
--- `call vuln` ดัน address ของคำสั่งถัดไปลง stack
ret addr #gold
rsp -> ret addr
--- `push rbp` เก็บ `rbp` ของ `main` ไว้
saved rbp #gold
ret addr #none
rsp -> saved rbp
--- ตอนจบ `leave; ret` ดึงทั้งสองช่องออก stack กลับมาเหมือนเดิม
saved rbp .. ret addr #hidden
rsp -> local
```

#### ผูกกับ code block และข้อความ

- **ผูกกับโค้ด:** วาง block `memory` ต่อจาก code block ทันที ไม่มีข้อความคั่น แล้วใส่ `code: above` จากนั้นบอกด้วย `line:` ว่าแต่ละขั้นคือบรรทัดไหน บรรทัดนั้นจะสว่างตามขั้น และคนอ่านกดที่บรรทัดเพื่อกระโดดไปขั้นนั้นได้ เลขบรรทัดคือเลขที่โชว์อยู่หน้าบรรทัด ถ้า code block นั้นไม่โชว์เลข ให้นับบรรทัดแรกเป็น 1
- **อ้างจากข้อความ:** ตั้ง `id: ชื่อ` แล้วเขียนลิงก์เป็น `[ข้อความ](#ชื่อ:เลขขั้น)` ขั้นเริ่มต้นคือ 0
- **คีย์บอร์ด:** คนอ่านกดลูกศรซ้ายขวาเพื่อเลื่อนขั้นได้

#### วนซ้ำ และตัวชี้ในกลุ่ม bytes

หลายขั้นอ้างบรรทัดเดียวกันได้ เหมาะกับ loop กดที่บรรทัดนั้นซ้ำ ๆ จะไล่ไปทีละรอบ ส่วนตัวชี้ในกลุ่ม `bytes` จะอยู่ใต้กล่อง

````md
```c
char dst[4];
char is_admin = 0;
for (int i = 0; i <= 4; i++)
    dst[i] = 'A';
if (is_admin) win();
```
```memory
id: offbyone
title: off-by-one
caption: `dst` มี 4 byte และ `is_admin` อยู่ติดกัน
code: above
line: 1-2
[Memory] bytes
dst[0]   | 00 <- i
dst[1]   | 00
dst[2]   | 00
dst[3]   | 00
is_admin | 00
--- รอบ `i = 0`
line: 4
dst[0] = 41 #green
--- รอบ `i = 1`
dst[1] = 41 #green
i -> dst[1]
--- รอบ `i = 2`
dst[2] = 41 #green
i -> dst[2]
--- รอบ `i = 3` เต็ม `dst` พอดี
dst[3] = 41 #green
i -> dst[3]
--- เงื่อนไข `i <= 4` ทำให้มีรอบ `i = 4` เกินมา เขียนทับ `is_admin`
is_admin = 41 #red
i -> is_admin
--- `is_admin` ไม่ใช่ 0 แล้ว เลยเข้า `win()`
line: 5
i -> none
```
````

```c
char dst[4];
char is_admin = 0;
for (int i = 0; i <= 4; i++)
    dst[i] = 'A';
if (is_admin) win();
```
```memory
id: offbyone
title: off-by-one
caption: `dst` มี 4 byte และ `is_admin` อยู่ติดกัน
code: above
line: 1-2
[Memory] bytes
dst[0]   | 00 <- i
dst[1]   | 00
dst[2]   | 00
dst[3]   | 00
is_admin | 00
--- รอบ `i = 0`
line: 4
dst[0] = 41 #green
--- รอบ `i = 1`
dst[1] = 41 #green
i -> dst[1]
--- รอบ `i = 2`
dst[2] = 41 #green
i -> dst[2]
--- รอบ `i = 3` เต็ม `dst` พอดี
dst[3] = 41 #green
i -> dst[3]
--- เงื่อนไข `i <= 4` ทำให้มีรอบ `i = 4` เกินมา เขียนทับ `is_admin`
is_admin = 41 #red
i -> is_admin
--- `is_admin` ไม่ใช่ 0 แล้ว เลยเข้า `win()`
line: 5
i -> none
```

#### กรณีทั้งหมด

**ค่าและหมายเหตุ**

- ค่าถูกแบ่งเป็นคำด้วยช่องว่าง แต่ละคำขยับแยกกัน ไม่จำเป็นต้องเป็น hex เช่น `0x401136 <win>` หรือ `"/bin/sh"`
- `ชื่อ = ค่า` คงหมายเหตุเดิมไว้ จะเปลี่ยนให้ต่อ `| หมายเหตุใหม่` จะลบให้ต่อ `|` เปล่า ๆ
- `ชื่อ | หมายเหตุใหม่` เปลี่ยนเฉพาะหมายเหตุ ค่าอยู่เหมือนเดิม
- `ชื่อ =` โดยไม่มีค่า ทำให้ช่องว่างเปล่า
- ASCII ต่อท้ายขึ้นเฉพาะช่องที่ทุกคำเป็น byte สองหลัก ตัวที่พิมพ์ไม่ได้แสดงเป็น `.` และไม่แสดงบนจอแคบ
- แถบรายละเอียดล่างสุดของภาพ: ช่องที่เป็น byte ล้วนไม่เกิน 8 ตัวบอกค่าเมื่ออ่านแบบ little endian ช่องที่ขึ้นต้นด้วย `0x` บอก byte ที่เรียงอยู่ใน memory จริง (นับเป็น 8 byte เสมอ) และช่องที่ขั้นนี้เปลี่ยนบอกค่าก่อนหน้า
- คีย์บอร์ด: กด Tab เข้าไปที่ภาพ แล้วใช้ ↑ ↓ เลื่อนช่อง และ ← → เปลี่ยนขั้น

**สี**

- กลุ่มแบบแถว: สีติดอยู่กับช่องจนกว่าจะใส่สีใหม่หรือ `#none` แม้ค่าจะเปลี่ยนไปแล้ว
- กลุ่ม `bytes`: `ชื่อ = ค่า #สี` ลงสีเฉพาะ byte ที่ค่าเปลี่ยน byte ที่เปลี่ยนโดยไม่ใส่สีจะกลับเป็นปกติ ส่วน `ชื่อ #สี` ลงทั้งช่อง
- ช่องแบบแถวที่ขั้นปัจจุบันเขียนจะมีขีดด้านซ้ายค้างไว้ ต่อให้ไม่ได้ใส่สี

**ตัวชี้**

- ชื่อตัวชี้ห้ามมีช่องว่าง ตัวหนึ่งชี้ได้ทีละช่อง แต่หลายตัวชี้ช่องเดียวกันได้ จะเรียงต่อกัน
- ตัวชี้ที่ไม่ได้ประกาศตอนเริ่ม โผล่กลางทางได้ด้วย `ชื่อ -> ช่อง`
- กลุ่มแบบแถวตัวชี้อยู่ทางซ้าย กลุ่ม `bytes` อยู่ใต้กล่อง
- ถ้าช่องที่ชี้อยู่ถูก `#hidden` ตัวชี้จะหายไปด้วย จนกว่าช่องจะกลับมาหรือย้ายไปชี้ช่องอื่น
- `rsp`/`esp` สีทอง `rbp`/`ebp` สีฟ้า `rip`/`eip` สีเขียว ชื่ออื่นได้สีให้เอง

**กลุ่ม ชื่อช่อง และ frame**

- ไม่เขียน `[กลุ่ม]` เลยก็ได้ จะเป็นกลุ่มแบบแถวกลุ่มเดียวที่ไม่มีชื่อ
- ชื่อช่องมีช่องว่างหรือภาษาไทยได้ แต่ห้ามซ้ำกันทั้งภาพแม้อยู่คนละกลุ่ม และอย่าใช้ `|`, `=`, `..`, `->` ในชื่อ
- `ก .. ข` ทั้งสองช่องต้องอยู่กลุ่มเดียวกัน เขียนสลับลำดับก็ได้
- `frame:` ใช้ได้กับกลุ่มแบบแถวเท่านั้น มีหลายอันได้ จะเรียงออกไปทางขวา
- ช่อง `#hidden` ที่ถูกกำหนดค่า สี หรือหมายเหตุ จะกางออกทันที ถ้าอยากตั้งค่าทั้งที่ยังซ่อนให้เขียน `ชื่อ = ค่า #hidden`

**ขั้น และ `line:`**

- ไม่มี `---` เลยจะเป็นภาพนิ่ง ไม่มีปุ่ม (เหมือนภาพสีด้านบน)
- `---` ไม่มีคำอธิบายก็ได้
- `line:` ในส่วนหัวคือบรรทัดของตอนเริ่ม และ `line:` ของขั้นหนึ่งจะติดไปถึงขั้นถัดไปจนกว่าจะเปลี่ยน ใช้ `line: none` เพื่อไม่เน้นบรรทัดไหนเลย
- เลขบรรทัดที่ไม่มีอยู่ในโค้ดจะถูกข้าม
- code block หนึ่งอันผูกได้กับภาพเดียว และต้องอยู่ติดด้านบนของ block `memory` จริง ๆ (เว้นบรรทัดว่างได้ แต่มีข้อความคั่นไม่ได้) ถ้ามี code block สองอันติดกัน ภาพจะผูกกับอันล่าง
- บนจอกว้างมากโค้ดจะอยู่ข้างภาพ จอปกติและมือถือโค้ดอยู่บนภาพ

**ใช้กับตัวเลือกของ code block**

- ใช้ร่วมกับทุกตัวเลือกได้ ทั้ง `title`, `{2}`, `ins={}`, `del={}`, `"ข้อความ"`, `wrap`, `frame`, `showLineNumbers=false` และภาษา `diff` รวมถึงใส่ทั้งหมดพร้อมกัน
- บรรทัดที่เน้นด้วย `{2}`, `ins={}` หรือ `del={}` ยังเห็นสีเดิม ตอนขั้นมาถึงจะมีสีทองซ้อนทับกับขีดด้านซ้าย
- `startLineNumber=40` ให้เขียน `line: 43` ตามเลขที่โชว์ ไม่ใช่ `line: 4`
- `collapse={3-6}` ถ้ามีขั้นไหนอ้างบรรทัดในช่วงที่พับไว้ ช่วงนั้นจะถูกกางออกให้ตั้งแต่แรก ไม่อย่างนั้นบรรทัดจะสว่างโดยที่ไม่มีใครเห็น
- ลากเมาส์เลือกข้อความในโค้ดเพื่อคัดลอกได้ตามปกติ ไม่นับเป็นการกดบรรทัด และปุ่มคัดลอกของ code block ยังใช้ได้

**ตำแหน่งที่วางได้**

- วาง block `memory` (จะมีโค้ดผูกหรือไม่ก็ตาม) ใน callout, ในรายการ (list) หรือใน `<details>` ได้
- เขียนชื่อภาษาเป็น `memory` หรือ `Memory` ก็ได้ ใช้ `~~~` แทน backtick ได้ และตัวเลือกที่พิมพ์ต่อท้ายคำว่า `memory` จะถูกข้าม
- ข้อความใน block แสดงตามที่พิมพ์ทุกตัว HTML กับ Markdown อย่าง `<b>`, `**หนา**`, `{}` ไม่ถูกแปลง

**ลิงก์จากข้อความ**

- `id` ขึ้นต้นด้วยตัวอักษรอังกฤษ ตามด้วย a-z, 0-9, `-` หรือ `_` และห้ามซ้ำกันในหน้าเดียว
- เลขขั้นที่เกินจะไปหยุดที่ขั้นสุดท้าย
- เปิดหน้าด้วย URL ที่ลงท้ายแบบ `#ret2win:3` ภาพจะเริ่มที่ขั้นนั้น ใช้ส่งลิงก์ชี้ไปขั้นที่ต้องการได้

**การเล่น**

- ปุ่มเล่นเดินทีละขั้นทุก 1.8 วินาทีแล้วหยุดที่ขั้นสุดท้าย กดอีกครั้งจะเล่นใหม่จากต้น
- ระหว่างเล่น ถ้ากดปุ่มลูกศร แถบ timeline บรรทัดโค้ด หรือลิงก์ การเล่นจะหยุด
- ลูกศรซ้ายขวาบนคีย์บอร์ดใช้ได้เมื่อกดที่ภาพก่อนหนึ่งครั้ง
- คนที่ตั้งเครื่องให้ลด animation จะเห็นค่าเปลี่ยนทันทีไม่มีการขยับ
- ถ้า JavaScript ไม่ทำงาน คนอ่านจะเห็นข้อความใน block ตามที่เขียน

#### เมื่อเขียนผิด

ภาพจะไม่ถูกวาด และขึ้นแถบแดงบอกเลขบรรทัดใน block แทน

| ข้อความ | สาเหตุ |
| :--- | :--- |
| ไม่มีช่องชื่อ "..." | อ้างชื่อช่องที่ไม่ได้ประกาศในส่วนหัว ต้องสะกดตรงกันทุกตัว |
| ชื่อช่อง "..." ซ้ำ | ประกาศช่องชื่อเดียวกันสองครั้ง |
| ช่อง memory เขียนเป็น ชื่อ \| ค่า | บรรทัดในส่วนหัวไม่มี `\|` หรือพิมพ์คำอย่าง `title:` ผิด |
| ยังไม่มีช่อง memory | block ไม่มีช่องเลย |
| ไม่รู้จัก #... | ใช้สีนอกเหนือจาก `red green blue gold dim none hidden` |
| ช่วง "..." ต้องเป็นช่องที่อยู่ในกลุ่มเดียวกัน | `ก .. ข` ข้ามกลุ่ม หรือมีชื่อที่ไม่มีอยู่ |
| ไม่เข้าใจบรรทัดนี้ | บรรทัดในขั้นไม่ตรงกับรูปแบบไหนเลย |
| line: ใส่เลขบรรทัด | `line:` ต้องเป็น `5`, `3-6`, `3, 7` หรือ `none` |
| code: ใช้ได้แค่ above | ใส่ค่าอื่นหลัง `code:` |
| code: above ต้องมี code block อยู่ติดด้านบน | มีข้อความคั่นอยู่ หรือ code block นั้นถูกภาพอื่นผูกไปแล้ว |
| id ใช้ได้เฉพาะ a-z, 0-9, - และ _ | `id` มีช่องว่าง ภาษาไทย หรือขึ้นต้นด้วยตัวเลข |
| frame: ... | เขียนไม่ครบรูป `frame: ชื่อ = ก .. ข` หรือสองช่องอยู่คนละกลุ่ม หรืออยู่ในกลุ่ม `bytes` |

ในหน้า `/admin/` มีปุ่มบน toolbar ใส่โครงเริ่มต้นให้ และ preview จะจำขั้นที่เปิดค้างไว้ระหว่างพิมพ์

### Block สำหรับสาย pwn

นอกจาก `memory` ยังมี block เฉพาะทางอีกหลายแบบ เขียนเป็นข้อความเหมือนกัน และทุกแบบอยู่ในปุ่ม **Block** บน toolbar ของหน้า `/admin/` (เปิดได้เฉพาะตอนรัน `npm run dev` ในเครื่อง) ถ้าเขียนผิด จะขึ้นกล่องแดงบอกเลขบรรทัดแทน

| Block | ใช้เมื่อ |
| :--- | :--- |
| [`payload`](#payload) | อธิบายว่า payload ประกอบด้วยอะไร ยาวเท่าไหร่ |
| [`memory` + `input:`](#ให้คนอ่านลองเอง) | ให้คนอ่านพิมพ์แล้วเห็นว่าล้นไปถึงไหน |
| [`gdb` / `console`](#gdb-และ-terminal) | แปะผลจาก pwndbg, gef, gdb หรือ shell |
| [`challenge`](#โจทย์) | โจทย์ท้ายบท มีคำใบ้และช่องตรวจ flag |
| [`quiz`](#คำถามสั้น) | ถามเช็คความเข้าใจ |
| [`checksec`](#checksec) | บอกว่าโปรแกรมเปิด mitigation อะไรบ้าง |
| [`vmmap`](#vmmap) | แผนที่ memory ของ process และการสุ่มของ ASLR |
| [`tree`](#โครงสร้างไฟล์) | โครงสร้างโฟลเดอร์ |
| [`stack`](#ภาพนิ่ง-stack-flow-chain) | ภาพ stack หรือ memory layout ภาพเดียว ไม่ต้องขยับ |
| [`flow`](#ภาพนิ่ง-stack-flow-chain) | ขั้นตอนหรือชั้นที่เรียงจากบนลงล่าง |
| [`chain`](#ภาพนิ่ง-stack-flow-chain) | กล่องที่ชี้ต่อกัน เช่น linked list |

#### Payload

````md
```payload title="ret2win"
win = 0x401136
badchars: scanf
mark: 16 = saved rbp
mark: 24 = return address
into: try-bof
"A" * 16 | เต็ม buf #dim
"B" * 8  | ทับ saved rbp #red
p64(win) | ไป win() #green
```
````

```payload title="ret2win"
win = 0x401136
badchars: scanf
mark: 16 = saved rbp
mark: 24 = return address
into: try-bof
"A" * 16 | เต็ม buf #dim
"B" * 8  | ทับ saved rbp #red
p64(win) | ไป win() #green
```

สลับดูได้ 3 แบบ: ทีละท่อน, ตอนลงไปอยู่บน stack, และโค้ด pwntools ที่คัดลอกไปใช้ได้เลย

| เขียน | ผล |
| :--- | :--- |
| `"A" * 32` | ข้อความซ้ำ 32 ครั้ง ใช้ `\x90` `\n` ข้างในได้ |
| `48 31 c0 0f 05` | byte ตรง ๆ เช่น shellcode |
| `p64(0x401136)` | ตัวเลขแบบ little endian มี `p8` `p16` `p32` `p64` |
| `p64(libc + 0x50d70)` | ชื่อที่ไม่รู้ค่าใช้ได้ แสดงเป็น `??` |
| `cyclic(40)` | ลำดับไม่ซ้ำแบบเดียวกับ pwntools |
| `shellcode[24]` | ตัวแปรที่รู้แค่ความยาว |
| `... \| หมายเหตุ #สี` | คำอธิบายและสีของท่อนนั้น |
| `win = 0x401136` | ตั้งชื่อให้ตัวเลข |
| `mark: 24 = return address` | ปักป้ายที่ตำแหน่งนั้น |
| `badchars: scanf` | เตือนถ้ามี byte ที่ทำให้ input ขาด ใช้ `scanf` `gets` `fgets` `strcpy` `read` หรือเลขอย่าง `00 0a` |
| `into: ชื่อ` | เพิ่มปุ่มส่ง payload เข้าภาพ `memory` แบบกรอกได้ที่มี `id` นั้น |
| ```` ```payload word=4 ```` | โจทย์ 32-bit: มุมมองบน stack แบ่งแถวละ 4 byte |

#### ให้คนอ่านลองเอง

ใส่ `input:` ใน block `memory` แทนการเขียนขั้น คนอ่านจะพิมพ์หรือเลื่อนแถบแล้วเห็น byte ไหลลงช่องทันที ลองกด "ลองใส่ใน memory" จาก payload ด้านบนก็ได้

````md
```memory
id: try-bof
title: ลองล้นเอง
input: buf[0:8] .. ret | พิมพ์อะไรก็ได้ หรือเลื่อนแถบ
size: 16
via: scanf
when: ret = 0x401136 | `ret` กลายเป็น address ของ `win()` โปรแกรมกระโดดไปรัน `win` #green
when: ret changed | `ret` ไม่ใช่ address เดิมแล้ว ตอน `return` โปรแกรมจะ crash #red
when: length > 16 | ล้นออกจาก `buf` แล้ว แต่ยังไม่ถึง `ret` #gold
[Stack]
buf[0:8]  | 00 00 00 00 00 00 00 00
buf[8:16] | 00 00 00 00 00 00 00 00
saved rbp | 0x00007fffffffde00
ret       | 0x0000000000401189 | กลับไป main()
```
````

```memory
id: try-bof
title: ลองล้นเอง
input: buf[0:8] .. ret | พิมพ์อะไรก็ได้ หรือเลื่อนแถบ
size: 16
via: scanf
when: ret = 0x401136 | `ret` กลายเป็น address ของ `win()` โปรแกรมกระโดดไปรัน `win` #green
when: ret changed | `ret` ไม่ใช่ address เดิมแล้ว ตอน `return` โปรแกรมจะ crash #red
when: length > 16 | ล้นออกจาก `buf` แล้ว แต่ยังไม่ถึง `ret` #gold
[Stack]
buf[0:8]  | 00 00 00 00 00 00 00 00
buf[8:16] | 00 00 00 00 00 00 00 00
saved rbp | 0x00007fffffffde00
ret       | 0x0000000000401189 | กลับไป main()
```

| เขียน | ผล |
| :--- | :--- |
| `input: ก .. ข \| ข้อความ` | byte ที่พิมพ์ไหลจากช่อง ก ไปถึง ข |
| `size: 16` | ขนาด buffer จริง ส่วนที่เกินจะเป็นสีแดง |
| `via: scanf` | วิธีอ่าน: `scanf` หยุดที่ช่องว่าง, `gets` หยุดที่ขึ้นบรรทัดใหม่, `strcpy` หยุดที่ `\0`, `fgets` หยุดหลังขึ้นบรรทัดใหม่และเก็บตัวนั้นไว้ด้วย ทั้งสี่เติม `\0` ปิดท้าย ส่วน `read` รับทุก byte และไม่เติม |
| `start: AAAA` | ข้อความที่ใส่ไว้ให้ตอนเปิด |
| `when: length > 16 \| ข้อความ #สี` | ข้อความเมื่อยาวเกิน |
| `when: ret = 0x401136 \| ข้อความ` | ข้อความเมื่อช่องมีค่าตรง |
| `when: ret changed \| ข้อความ` | ข้อความเมื่อช่องถูกทับ |

`when:` ใช้ข้อแรกที่ตรงตามลำดับที่เขียน และ `input:` ใช้พร้อมกับ `---` ในภาพเดียวกันไม่ได้

#### ลูกศรระหว่างช่อง

ถ้า `->` อยู่หลังชื่อช่อง จะได้ลูกศรจากช่องหนึ่งไปอีกช่อง เหมาะกับ heap, linked list และ function pointer

````md
```memory
title: tcache poisoning (แบบย่อ ไม่นับ safe-linking)
caption: `free` ไปสอง chunk แล้ว tcache เก็บเป็นลิสต์ต่อกันด้วย `fd`
[tcache]
bin 0x40 | 0x4052a0
[Heap]
chunk A | 0x4052e0 | fd
chunk B | 0x000000 | fd
[เป้าหมาย]
is_admin | 0x000000
bin 0x40 -> chunk A
chunk A -> chunk B
--- use-after-free เขียนทับ `fd` ของ chunk A
chunk A = 0x404040 #red
chunk A -> is_admin #red
chunk B #dim
--- `malloc` ครั้งแรกได้ chunk A ไป ลิสต์เลยเหลือแค่เป้าหมาย
bin 0x40 = 0x404040 #red
bin 0x40 -> is_admin #red
chunk A -> none
chunk A #dim
--- `malloc` ครั้งที่สองได้ address ของ `is_admin` เขียนอะไรลงไปก็ได้
is_admin = 0x000001 #green
```
````

```memory
title: tcache poisoning (แบบย่อ ไม่นับ safe-linking)
caption: `free` ไปสอง chunk แล้ว tcache เก็บเป็นลิสต์ต่อกันด้วย `fd`
[tcache]
bin 0x40 | 0x4052a0
[Heap]
chunk A | 0x4052e0 | fd
chunk B | 0x000000 | fd
[เป้าหมาย]
is_admin | 0x000000
bin 0x40 -> chunk A
chunk A -> chunk B
--- use-after-free เขียนทับ `fd` ของ chunk A
chunk A = 0x404040 #red
chunk A -> is_admin #red
chunk B #dim
--- `malloc` ครั้งแรกได้ chunk A ไป ลิสต์เลยเหลือแค่เป้าหมาย
bin 0x40 = 0x404040 #red
bin 0x40 -> is_admin #red
chunk A -> none
chunk A #dim
--- `malloc` ครั้งที่สองได้ address ของ `is_admin` เขียนอะไรลงไปก็ได้
is_admin = 0x000001 #green
```

ใส่สีต่อท้ายได้ เช่น `a -> b #red` ลบด้วย `a -> none` และถ้าช่องต้นทางหรือปลายทางถูก `#hidden` ลูกศรจะหายไปด้วย

#### gdb และ terminal

````md
```gdb title="หา offset"
$ gdb ./chall
// หยุดก่อน `ret` แล้วดูว่าบน stack มีอะไร
pwndbg> break *main+41
Breakpoint 1 at 0x401175
pwndbg> x/4gx $rsp
0x7fffffffdd60: 0x4141414141414141      0x4141414141414141
0x7fffffffdd70: 0x4242424242424242      0x0000000000401136
pwndbg> info symbol 0x401136
win in section .text
```
````

```gdb title="หา offset"
$ gdb ./chall
// หยุดก่อน `ret` แล้วดูว่าบน stack มีอะไร
pwndbg> break *main+41
Breakpoint 1 at 0x401175
pwndbg> x/4gx $rsp
0x7fffffffdd60: 0x4141414141414141      0x4141414141414141
0x7fffffffdd70: 0x4242424242424242      0x0000000000401136
pwndbg> info symbol 0x401136
win in section .text
```

- บรรทัดที่ขึ้นต้นด้วย prompt เช่น `pwndbg>` `gef➤` `(gdb)` `$` `#` `>>>` คือคำสั่ง ที่เหลือคือผลลัพธ์ คนอ่านคัดลอกได้เฉพาะคำสั่ง
- `// ข้อความ` คือคำอธิบายแทรกระหว่างคำสั่ง
- ผลลัพธ์ที่ขึ้นต้นด้วย `#` `$` หรือ `//` เช่น comment ตอน `cat exploit.py` ให้ใส่ `\` นำหน้า เช่น `\# leak libc` จะได้ไม่ถูกนับเป็นคำสั่ง
- prompt ที่มี venv หรือ zsh เช่น `(venv) kali@kali:~$` และ `kali@kali ~ %` ใช้ได้
- หัวข้อของ pwndbg และ gef อย่าง `[ STACK ]` กลายเป็นหัวข้อที่พับได้ เลือกอันที่เปิดไว้ด้วย `open="STACK,BACKTRACE"`
- ผลลัพธ์ยาวเกิน 16 บรรทัดจะพับให้เอง เปลี่ยนด้วย `fold=30` ปิดด้วย `fold=0`
- เน้นบรรทัดด้วย `{3}` และเน้นคำด้วย `"0x401136"` เหมือน code block
- address มีสีตามที่อยู่: stack เหลือง, heap ฟ้า, โค้ดแดง, library ม่วง

#### โจทย์

ลองส่ง flag `PWN{y0u_w1n}` ดูได้

````md
```challenge
id: ret2win-demo
title: ret2win ด่านแรก
level: ง่าย
goal: ทำให้โปรแกรมพิมพ์ `You win!`
file: /downloads/bof1.zip
build: gcc vuln.c -fno-stack-protector -no-pie -o chall
checksec: canary=off nx=on pie=off relro=partial
hint: นับจากต้น `buf` ถึง return address มีกี่ byte
hint: address ของ `win` ต้องเรียงแบบ little endian
flag: sha256:7c7d45d05236afba5b83745a53d2214e17bb7252644cf121fc938f69de8822db
```
````

```challenge
id: ret2win-demo
title: ret2win ด่านแรก
level: ง่าย
goal: ทำให้โปรแกรมพิมพ์ `You win!`
file: /downloads/bof1.zip
build: gcc vuln.c -fno-stack-protector -no-pie -o chall
checksec: canary=off nx=on pie=off relro=partial
hint: นับจากต้น `buf` ถึง return address มีกี่ byte
hint: address ของ `win` ต้องเรียงแบบ little endian
flag: sha256:7c7d45d05236afba5b83745a53d2214e17bb7252644cf121fc938f69de8822db
```

มีแค่ `title` ที่ต้องใส่ และ `file` `build` `run` `hint` ใส่ซ้ำหลายบรรทัดได้ ระดับมี `ง่าย` `กลาง` `ยาก` `โหด`

> [!IMPORTANT] flag ต้องใส่เป็น hash
> repo นี้เปิดสาธารณะ ถ้าใส่ flag ตรง ๆ ใครก็เปิดดูได้ block จะไม่ยอมแสดง และบอกบรรทัด `flag: sha256:...` ที่ถูกต้องให้คัดลอกไปแทน

#### คำถามสั้น

````md
```quiz
id: offset-demo
`char buf[32]` อยู่ติดกับ saved rbp ต้องเขียนกี่ byte ถึงจะถึง return address?
( ) 32 :: ลืมนับ saved rbp อีก 8 byte
(x) 40
( ) 48 :: เลย return address ไปแล้ว
? `buf` 32 byte + saved rbp 8 byte
```
````

```quiz
id: offset-demo
`char buf[32]` อยู่ติดกับ saved rbp ต้องเขียนกี่ byte ถึงจะถึง return address?
( ) 32 :: ลืมนับ saved rbp อีก 8 byte
(x) 40
( ) 48 :: เลย return address ไปแล้ว
? `buf` 32 byte + saved rbp 8 byte
```

`( )` คือเลือกได้ข้อเดียว ใส่ `(x)` ที่ข้อถูก ถ้าถูกได้หลายข้อใช้ `[ ]` กับ `[x]` ข้อความหลัง `::` จะขึ้นเมื่อเลือกข้อนั้น และบรรทัด `?` คือคำอธิบายหลังตอบถูก

ให้พิมพ์คำตอบเองก็ได้ ใส่คำตอบที่ยอมรับหลายแบบโดยคั่นด้วย `|` ตัวเลขเทียบตามค่า ตอบ `0x36` หรือ `54` จึงถูกทั้งคู่

````md
```quiz
id: endian-demo
`0x401136` เก็บใน memory แล้ว byte แรกคืออะไร?
answer: 0x36
? little endian เก็บ byte ท้ายสุดก่อน
```
````

```quiz
id: endian-demo
`0x401136` เก็บใน memory แล้ว byte แรกคืออะไร?
answer: 0x36
? little endian เก็บ byte ท้ายสุดก่อน
```

โจทย์และคำถามที่ทำถูกแล้วจะจำไว้ในเบราว์เซอร์ของคนอ่าน และนับรวมในหน้า [Pwnbook](/pwnbook/) พร้อมปุ่ม "อ่านจบแล้ว" ท้ายบท คนอ่านย้ายความคืบหน้าไปเครื่องอื่นได้จากหัวข้อ "ความคืบหน้า" ในหน้านั้น

ถ้าคำถามสองข้อในหน้าเดียวกันใช้ข้อความหรือ `id:` เหมือนกัน ข้อหลังจะขึ้นกรอบแดง ให้ตั้ง `id:` คนละชื่อ

#### checksec

````md
```checksec
RELRO:    Partial RELRO
Stack:    No canary found
NX:       NX enabled
PIE:      No PIE (0x400000)
```
````

```checksec
RELRO:    Partial RELRO
Stack:    No canary found
NX:       NX enabled
PIE:      No PIE (0x400000)
```

วางผลจาก `pwn checksec` ได้เลย หรือเขียนสั้น ๆ เป็นบรรทัดเดียวในเนื้อหา

```md
checksec: canary=off nx=on pie=off relro=partial
```

checksec: canary=off nx=on pie=off relro=partial

`aslr=` ใช้เลขแบบเดียวกับ `randomize_va_space` ได้: `0` ปิด, `1` บางส่วน, `2` เปิด

#### vmmap

````md
```vmmap title="PIE + ASLR"
aslr: on
mark: 0x555555555149 = win
mark: 0x7fffffffdd60 = rsp
0x555555554000 0x555555555000 r--p 1000 0 /home/kali/chall
0x555555555000 0x555555556000 r-xp 1000 1000 /home/kali/chall | โค้ดของเรา
0x555555558000 0x555555559000 rw-p 1000 3000 /home/kali/chall
0x555555559000 0x55555557a000 rw-p 21000 0 [heap]
0x7ffff7c00000 0x7ffff7c28000 r--p 28000 0 /usr/lib/libc.so.6
0x7ffff7c28000 0x7ffff7db0000 r-xp 188000 28000 /usr/lib/libc.so.6
0x7ffffffde000 0x7ffffffff000 rw-p 21000 0 [stack]
```
````

```vmmap title="PIE + ASLR"
aslr: on
mark: 0x555555555149 = win
mark: 0x7fffffffdd60 = rsp
0x555555554000 0x555555555000 r--p 1000 0 /home/kali/chall
0x555555555000 0x555555556000 r-xp 1000 1000 /home/kali/chall | โค้ดของเรา
0x555555558000 0x555555559000 rw-p 1000 3000 /home/kali/chall
0x555555559000 0x55555557a000 rw-p 21000 0 [heap]
0x7ffff7c00000 0x7ffff7c28000 r--p 28000 0 /usr/lib/libc.so.6
0x7ffff7c28000 0x7ffff7db0000 r-xp 188000 28000 /usr/lib/libc.so.6
0x7ffffffde000 0x7ffffffff000 rw-p 21000 0 [stack]
```

วางผลจาก `vmmap` ของ pwndbg, gef หรือ `/proc/<pid>/maps` ได้เลย

- `aslr: on` เพิ่มปุ่ม "รันใหม่" ให้เห็นว่า ASLR สุ่มตรงไหน และ offset ในไฟล์เดียวกันไม่เปลี่ยน ถ้าโปรแกรมไม่มี PIE (เริ่มที่ `0x400000`) ส่วนของโปรแกรมจะอยู่ที่เดิม
- `mark: address = ชื่อ` ปักป้ายไว้ในช่วงที่ address นั้นอยู่
- ต่อท้ายบรรทัดด้วย `| หมายเหตุ #สี` ได้
- ช่วงที่ทั้งเขียนและรันได้ (`rwx`) จะขึ้นเตือนสีแดง

#### โครงสร้างไฟล์

````md
```tree
ret2win/
├── vuln.c        # โค้ดของโจทย์
├── chall         # ไฟล์ที่คอมไพล์แล้ว
└── solve/
    └── exploit.py  # สคริปต์ของเรา #gold
```
````

```tree
ret2win/
├── vuln.c        # โค้ดของโจทย์
├── chall         # ไฟล์ที่คอมไพล์แล้ว
└── solve/
    └── exploit.py  # สคริปต์ของเรา #gold
```

วางจากคำสั่ง `tree` ได้เลย หรือจะเขียนด้วยการเว้นวรรคหน้าก็ได้ ข้อความหลัง `#` คือคำอธิบาย

#### ภาพนิ่ง: stack, flow, chain

ถ้าอยากได้ภาพ stack ภาพเดียวที่ไม่ต้องกดดูทีละขั้น ใช้ `stack` จะสั้นกว่า `memory` เขียนบรรทัดละช่องเป็น `address | ข้อมูล | หมายเหตุ` โดย address กับหมายเหตุไม่ใส่ก็ได้

````md
```stack title="Stack ของ vuln()"
rsp+0x00 | buf[32] | `gets` เริ่มเขียนตรงนี้ #gold
...
rsp+0x20 | Saved rbp
! rsp+0x28 | Return Address | เขียนทับตรงนี้
```
````

```stack title="Stack ของ vuln()"
rsp+0x00 | buf[32] | `gets` เริ่มเขียนตรงนี้ #gold
...
rsp+0x20 | Saved rbp
! rsp+0x28 | Return Address | เขียนทับตรงนี้
```

`flow` เขียนเหมือนกัน แต่มีลูกศรคั่นระหว่างแถว เหมาะกับขั้นตอนหรือชั้นของระบบ ส่วน `---` คือเส้นแบ่งเขต จะใส่ข้อความด้วยหรือไม่ก็ได้

````md
```flow title="จาก printf ลงไปถึง kernel"
โปรแกรมเรา | printf()
libc | write() | wrapper ของ syscall
--- syscall
+ kernel | sys_write() | ทำงานใน ring 0
```
````

```flow title="จาก printf ลงไปถึง kernel"
โปรแกรมเรา | printf()
libc | write() | wrapper ของ syscall
--- syscall
+ kernel | sys_write() | ทำงานใน ring 0
```

`chain` คือกล่องที่ต่อกันด้วย `->` บรรทัดละเส้น `ชื่อ { ช่อง | ช่อง }` เป็นกล่องที่มีช่องข้างใน ข้อความเปล่า ๆ เป็นป้าย

````md
```chain title="tcache bin หลัง free สองครั้ง"
tcache[0x20] -> chunk B { fd | key } -> chunk A { fd | key } #dim -> NULL
```
````

```chain title="tcache bin หลัง free สองครั้ง"
tcache[0x20] -> chunk B { fd | key } -> chunk A { fd | key } #dim -> NULL
```

| เขียน | ได้อะไร |
| :--- | :--- |
| `title="..."` หลังชื่อภาษา | คำอธิบายใต้ภาพ (ห้ามมี backtick เพราะ Markdown ไม่ยอม) |
| `...` ทั้งบรรทัด | ช่องที่ข้ามไป |
| `--- ข้อความ` | เส้นแบ่งเขต ใน `stack` และ `flow` |
| ขึ้นต้นด้วย `!` `*` `+` | สีแดง สีธีม สีเขียว |
| ลงท้ายด้วย `#red` `#gold` `#green` `#blue` `#dim` | สีแบบเดียวกับ block อื่น ถ้าใส่ทั้งสองแบบ สีท้ายบรรทัดชนะ |
| `` `code` `` `[ข้อความ](ลิงก์)` `[[คำศัพท์]]` | ใช้ได้ทั้งในช่อง หมายเหตุ และคำอธิบายใต้ภาพ |

เลือกใช้ตามนี้ครับ: ค่าใน memory **เปลี่ยน** ไปทีละขั้น หรืออยากผูกกับบรรทัดโค้ด ใช้ [`memory`](#memory-แบบขยับได้) ถ้าแค่ **ชี้ให้ดู** ว่าอะไรอยู่ตรงไหน ใช้ `stack`

#### แท็บ

ใส่ `tab="ชื่อ"` ให้ block ที่อยู่ติดกัน แล้วจะรวมเป็นชุดแท็บเดียว ใช้ได้กับทุก block ทั้งโค้ด `memory` และ `payload`

````md
```c tab="C"
int add(int a, int b) {
    return a + b;
}
```
```asm tab="Assembly"
add:
    lea eax, [rdi+rsi]
    ret
```
````

```c tab="C"
int add(int a, int b) {
    return a + b;
}
```
```asm tab="Assembly"
add:
    lea eax, [rdi+rsi]
    ret
```

แท็บชื่อเดียวกันทั้งหน้าจะสลับพร้อมกัน

#### กล่องที่พับได้

เติม `-` หลังชนิดของ callout เพื่อพับไว้ก่อน หรือ `+` เพื่อให้พับได้แต่เปิดอยู่ ใช้ได้กับทุกชนิด และมีเพิ่มอีก 3 ชนิดคือ `QUESTION` `HINT` `SOLUTION`

````md
> [!QUESTION]
> ถ้าเปิด canary ไว้ ret2win ยังใช้ได้ไหม?

> [!HINT]- คำใบ้
> ดูว่าอะไรอยู่ระหว่าง `buf` กับ return address

> [!SOLUTION]- เฉลย
> ไม่ได้ตรง ๆ เพราะต้องเขียนผ่าน canary ก่อน ถ้าค่าเปลี่ยนโปรแกรมจะหยุด ต้อง leak canary มาใส่คืนให้ตรง
>
> ```py
> payload = b"A" * 24 + p64(canary) + b"B" * 8 + p64(win)
> ```
````

> [!QUESTION]
> ถ้าเปิด canary ไว้ ret2win ยังใช้ได้ไหม?

> [!HINT]- คำใบ้
> ดูว่าอะไรอยู่ระหว่าง `buf` กับ return address

> [!SOLUTION]- เฉลย
> ไม่ได้ตรง ๆ เพราะต้องเขียนผ่าน canary ก่อน ถ้าค่าเปลี่ยนโปรแกรมจะหยุด ต้อง leak canary มาใส่คืนให้ตรง
>
> ```py
> payload = b"A" * 24 + p64(canary) + b"B" * 8 + p64(win)
> ```

#### ที่ได้เองโดยไม่ต้องทำอะไร

- **เลขฐานสิบหก:** ชี้หรือแตะที่ `0x401136` หรือ `0x20` จะเห็นเลขฐานสิบและ byte แบบ little endian
- **คำศัพท์:** คำใน [อภิธานศัพท์](/glossary/) ที่โผล่ครั้งแรกในหน้าจะมีเส้นประใต้คำ ชี้แล้วเห็นความหมาย เพิ่มคำได้ที่ `src/content/glossary.yaml` บังคับให้ขึ้นด้วย `[[canary]]` หรือ `[[canary|ค่ากันล้น]]` และปิดทั้งหน้าด้วย `glossary: false` ใน frontmatter (ในหัวข้อและลิงก์ `[[canary]]` จะเหลือแค่คำ ไม่มีคำอธิบาย)
- **รูป:** กดเพื่อขยายเต็มจอ และข้อความใต้รูปใส่ลิงก์ได้ เช่น `"ที่มา [writeup](https://...)"`
- **หัวข้อ:** ชี้ที่หัวข้อแล้วกด `#` เพื่อคัดลอกลิงก์มาที่หัวข้อนั้น
- **ค้นหา:** กด <kbd>Ctrl</kbd> + <kbd>K</kbd> หรือ <kbd>/</kbd> ได้จากทุกหน้า

### ตาราง

```md
| Mitigation | ป้องกันอะไร                 | Bypass      |
| :--------- | :-------------------------- | ----------: |
| Canary     | ทับ return address ตรง ๆ    | leak canary |
| NX         | รัน shellcode บน stack      | ROP         |
| PIE        | รู้ address ของโค้ดล่วงหน้า | leak base   |
```

| Mitigation | ป้องกันอะไร                 | Bypass      |
| :--------- | :-------------------------- | ----------: |
| Canary     | ทับ return address ตรง ๆ    | leak canary |
| NX         | รัน shellcode บน stack      | ROP         |
| PIE        | รู้ address ของโค้ดล่วงหน้า | leak base   |

`:---` ชิดซ้าย `---:` ชิดขวา `:---:` กึ่งกลาง ไม่ต้องจัดช่องให้ตรงกันก็ได้ ปุ่มตารางในหน้า `/admin/` สร้างโครงให้เอง

### เส้นคั่น

```md
---
```

---

### Footnote

```md
glibc 2.34 ถอด `__malloc_hook` ออกไปแล้ว[^hook]

[^hook]: ดู release notes ของ glibc 2.34
```

glibc 2.34 ถอด `__malloc_hook` ออกไปแล้ว[^hook]

[^hook]: ดู release notes ของ glibc 2.34

ตัวเลขจะเรียงให้เอง และเนื้อหา footnote ทั้งหมดจะไปรวมกันอยู่ท้ายหน้า

### HTML ที่ใช้ได้

อะไรที่ Markdown ทำไม่ได้ พิมพ์ HTML ลงไปตรง ๆ ได้เลย

```md
กด <kbd>Ctrl</kbd> + <kbd>C</kbd> เพื่อหยุดโปรแกรม

2<sup>64</sup> และ H<sub>2</sub>O

<details>
<summary>เฉลย (กดเพื่อเปิด)</summary>

offset คือ **40** byte

</details>
```

กด <kbd>Ctrl</kbd> + <kbd>C</kbd> เพื่อหยุดโปรแกรม

2<sup>64</sup> และ H<sub>2</sub>O

<details>
<summary>เฉลย (กดเพื่อเปิด)</summary>

offset คือ **40** byte

</details>

ใน `<details>` ต้องเว้นบรรทัดว่างก่อนและหลังเนื้อหา ไม่งั้น Markdown ข้างในจะไม่ถูกแปลง

### ที่ยังใช้ไม่ได้

| พิมพ์แบบนี้ | ผลที่ได้ | ใช้แบบนี้แทน |
| :-- | :-- | :-- |
| `==เน้น==` | ไม่เปลี่ยนเป็นแถบสี | `**ตัวหนา**` |
| `$x^2$` | ไม่มีสมการคณิตศาสตร์ | `x<sup>2</sup>` |
| `:tada:` | ไม่เปลี่ยนเป็น emoji | พิมพ์ 🎉 ลงไปตรง ๆ |
| `H~2~O` | กลายเป็นขีดฆ่า | `H<sub>2</sub>O` |

Happy pwning! 🎯
