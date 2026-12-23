---
title: "PwnArEalm โฉมใหม่"
date: 2026-12-21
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

กล่องข้อความมี 5 แบบ เขียนเหมือน quote แต่บรรทัดแรกเป็น `[!ชนิด]`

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

ภาษาที่ใช้บ่อย: `c`, `cpp`, `py`, `asm`, `bash`, `diff`, `json`, `md`, `text` โดย `x86asm`, `assembly`, `nasm` และ `gdb` จะลงสีแบบ `asm` ส่วน `sh` กับ `shell` จะเป็น `bash`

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
