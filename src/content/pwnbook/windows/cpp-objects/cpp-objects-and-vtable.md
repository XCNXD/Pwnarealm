---
title: C++ Object และ vtable
order: 10
draft: true
description: object ของ C++ หน้าตาเป็นยังไงใน memory virtual function ถูกเรียกยังไง และ ทำไมคนเขียน exploit ถึงชอบมันนัก
cover: /images/pwnbook/windows/cpp-objects/cpp-objects-and-vtable/cover.png
downloads:
  - name: win-cpp-vtable.zip
    url: /downloads/pwnbook/windows/win-cpp-vtable.zip
author:
  name: Vicxyle
  url: https://github.com/accuratelyzVicxyle
---

# บทนำ

โจทย์ที่ผ่านมาทั้งหมดเขียนด้วยภาษา C ครับ เป้าหมายที่เราเขียนทับเลยเป็น `Return Address` บ้าง function pointer ใน struct บ้าง

แต่โปรแกรมบน Windows ที่คนใช้กันจริง ๆ ไม่ว่าจะเป็น browser, Office หรือ โปรแกรมอ่าน PDF ส่วนใหญ่เขียนด้วย **C++** และ ใน C++ มีของอย่างหนึ่งที่อยู่ในแทบทุก object ชื่อว่า **`vtable`**

ในบท [Heap Overflow](/pwnbook/windows/heap-based/heap-overflow/) ผมเขียนไว้ในตาราง "ของน่าทับ" ว่า "`vtable` ของ object ใน C++" แล้วก็ข้ามไปเลย 555 บทนี้เรามาดูกันครับว่ามันคืออะไร โดยยังไม่ exploit อะไรทั้งนั้น แค่เปิด `WinDbg` ดูให้เห็นกับตา

----
# virtual function

```cpp title="zoo.cpp" {9,10,36,37}
// zoo.cpp
#include <stdio.h>
#include <string.h>

class Animal {
public:
    char name[16];
    Animal(const char *n) { strcpy(name, n); }
    virtual void speak() { printf("%s: ...\n", name); }
    virtual void eat()   { printf("%s is eating\n", name); }
};

class Dog : public Animal {
public:
    Dog(const char *n) : Animal(n) {}
    void speak() { printf("%s: woof!\n", name); }
};

class Cat : public Animal {
public:
    Cat(const char *n) : Animal(n) {}
    void speak() { printf("%s: meow!\n", name); }
    void eat()   { printf("%s refuses to eat\n", name); }
};

int main() {
    Animal *zoo[3];

    setvbuf(stdout, NULL, _IONBF, 0);
    zoo[0] = new Dog("mochi");
    zoo[1] = new Cat("tofu");
    zoo[2] = new Dog("bao");

    for (int i = 0; i < 3; i++) {
        printf("zoo[%d] = %p (%zu bytes)\n", i, zoo[i], sizeof(*zoo[i]));
        zoo[i]->speak();                // virtual call
        zoo[i]->eat();                  // virtual call
    }
    return 0;
}
```

```bash title="x64 Native Tools Command Prompt"
cl /GS- /Od /Zi zoo.cpp /Fe:zoo.exe /link /DYNAMICBASE:NO /FIXED /DEBUG
```

```text title="PowerShell"
PS C:\pwn> .\zoo.exe
zoo[0] = 000000000047BEA0 (24 bytes)
mochi: woof!
mochi is eating
zoo[1] = 000000000047BFA0 (24 bytes)
tofu: meow!
tofu refuses to eat
zoo[2] = 000000000047C020 (24 bytes)
bao: woof!
bao is eating
```

ใน `main` ตัวแปร `zoo[i]` มี type เป็น `Animal *` ทุกตัวครับ แต่พอเรียก `zoo[i]->speak()` หมากลับเห่า แมวกลับร้องเหมียว

> 🤔 "compiler รู้ได้ยังไงว่า `zoo[1]` เป็นแมว ในเมื่อ type ของมันคือ `Animal *` ?"

compiler **ไม่รู้** ครับ และ ไม่มีทางรู้ด้วย เพราะ object ถูกสร้างตอนโปรแกรมรัน เพราะฉะนั้นแล้วคนที่ต้องรู้คือ **ตัว object เอง** มันต้องพกข้อมูลติดตัวไว้ว่า "function ของฉันอยู่ที่ไหน"

ข้อมูลนั้นแหละครับคือ `vtable`

# object หน้าตาเป็นยังไง

สังเกตว่าโปรแกรมบอกว่า object มีขนาด **24 byte** ทั้งที่ใน class มีแค่ `char name[16]`

อีก 8 byte ที่งอกมาคือ pointer ที่ compiler แอบใส่ไว้ **ตัวแรกสุด** ของ object ครับ ชื่อเล่นของมันคือ **`vptr`** (ใน `WinDbg` จะเห็นชื่อ `__VFN_table`)

```text title="WinDbg"
0:000> dt zoo!Dog @@c++(zoo[0])
   +0x000 __VFN_table : 0x00000001`4005e418
   +0x008 name             : [16]  "mochi"
```

แค่ทฤษฎีเฉย ๆ อาจจะไม่เห็นภาพ เรามาดูของจริงกันดีกว่าครับ ผมหยุดโปรแกรมไว้ตรง `zoo[0]->eat()` พอดี

![windbg](/images/pwnbook/windows/cpp-objects/cpp-objects-and-vtable/zoo-windbg.png "object ของ mochi และ vtable ของ Dog")

ไล่ดูทีละคำสั่งนะครับ

- `dps @rcx L3` คือตัว object ช่องแรกคือ `vptr` ซึ่ง `WinDbg` บอกชื่อให้เลยว่าชี้ไปที่ `` zoo!Dog::`vftable' `` ถัดไปคือ `name` (`"mochi"`)
- `dps @rax L2` คือ `vtable` ของ `Dog` ข้างในเป็น **array ของ function pointer** ช่องที่ 0 คือ `Dog::speak` ช่องที่ 1 คือ `Animal::eat`

```memory
id: vtable-layout
title: จาก object ไปถึง function
caption: object ของ `mochi` อยู่บน Heap ส่วน `vtable` ของ `Dog` อยู่ในตัวไฟล์ `.exe`
[object ของ mochi (Heap)]
vptr | 0x14005e418 | ชี้ไปที่ vtable ของ Dog
name | "mochi" | 16 byte
[vtable ของ Dog (.rdata)]
ช่อง 0 | 0x140001300 | Dog::speak
ช่อง 1 | 0x140001240 | Animal::eat
--- ขั้นที่ 1 : อ่าน 8 byte แรกของ object จะได้ address ของ `vtable`
vptr #gold
--- ขั้นที่ 2 : `speak` คือ virtual function ตัวแรกของ class เลยอยู่ช่องที่ 0 อ่านช่องนั้นออกมา
ช่อง 0 #gold
--- ขั้นที่ 3 : `call` ไปที่ค่าที่อ่านได้ ซึ่งก็คือ `Dog::speak`
ช่อง 0 #green
--- ถ้าเป็น `eat` ก็ทำเหมือนกัน แต่อ่านช่องที่ 1 แทน `Dog` ไม่ได้เขียน `eat` เอง ช่องนี้เลยชี้ไปที่ของ `Animal`
ช่อง 1 #green
```

## แต่ละ class มี vtable ของตัวเอง

| class | `vtable` อยู่ที่ | ช่อง 0 (`speak`) | ช่อง 1 (`eat`) |
|:---|:---|:---|:---|
| `Animal` | `0x14005e3e0` | `Animal::speak` | `Animal::eat` |
| `Dog` | `0x14005e418` | **`Dog::speak`** | `Animal::eat` |
| `Cat` | `0x14005e440` | **`Cat::speak`** | **`Cat::eat`** |

`Dog` override แค่ `speak` ช่องที่ 1 ของมันเลยยังชี้ไปที่ `Animal::eat` ส่วน `Cat` override ทั้งคู่ครับ

และ สิ่งที่ต้องจำคือ **`vtable` มี 1 ชุดต่อ 1 class ไม่ใช่ต่อ 1 object** หมา 2 ตัวของเราใช้ `vtable` ชุดเดียวกัน

```text title="WinDbg" {2,4}
0:000> dps @@c++(zoo[0]) L1
00000000`0050bef0  00000001`4005e418 zoo!Dog::`vftable'
0:000> dps @@c++(zoo[2]) L1
00000000`0050a810  00000001`4005e418 zoo!Dog::`vftable'
```

# virtual call ใน Assembly

```asm title="WinDbg : zoo[i]->speak()" {5,6}
zoo!main+0x13e:
    movsxd  rax,dword ptr [rsp+20h]
    mov     rax,qword ptr [rsp+rax*8+58h]       ; rax = zoo[i]
    movsxd  rcx,dword ptr [rsp+20h]
    mov     rcx,qword ptr [rsp+rcx*8+58h]       ; rcx = zoo[i]  (this)
    mov     rax,qword ptr [rax]                 ; rax = vptr
    call    qword ptr [rax]                     ; call vtable[0]
```

2 บรรทัดสุดท้ายคือหัวใจของบทนี้ครับ และ ถ้าเป็น `eat()` บรรทัดสุดท้ายจะเป็น `call qword ptr [rax+8]` (ช่องที่ 1)

ลองหยุดตรง `call` แล้วดู register

```text title="WinDbg" {2,6}
zoo!main+0x16e:
00000001`4000116e ff5008          call    qword ptr [rax+8] ds:00000001`4005e420={zoo!Animal::eat (00000001`40001240)}
0:000> r rax, rcx
rax=000000014005e418 rcx=000000000052c070
0:000> t
zoo!Animal::eat:
0:000> r rip, rcx
rip=0000000140001240 rcx=000000000052c070
```

`rax` คือ `vtable` และ **`rcx` คือ address ของ object** ครับ จำ calling convention ของ Windows x64 ได้ไหม argument ตัวแรกอยู่ใน `rcx` member function ของ C++ ก็ใช้กฎเดียวกัน โดย argument ตัวแรก (ที่เรามองไม่เห็นใน source) คือ **`this`**

> [!TIP] เจอ 2 บรรทัดนี้เมื่อไหร่ รู้เลยว่าเป็น C++
> `mov rax, [rcx]` ตามด้วย `call [rax+N]` คือลายเซ็นของ virtual call ครับ เวลา reverse โปรแกรมจริง ถ้าเห็นหน้าตาแบบนี้ `rcx` คือ object และ `N / 8` คือ virtual function ตัวที่เท่าไหร่ของ class

> [!NOTE]
> address ของ object ในแต่ละ block ไม่เหมือนกันนะครับ (`0x50bef0`, `0x52c070`, ...) เพราะผมรันหลายรอบ และ Heap เปลี่ยนที่ทุกรอบ ส่วน address ของ `vtable` กับ function เหมือนเดิมตลอดเพราะเรา compile แบบปิด `ASLR`

# อะไรแก้ได้ อะไรแก้ไม่ได้

มาถึงคำถามของคนเขียน exploit ครับ ในเส้นทาง object → `vtable` → function เราเขียนทับตรงไหนได้บ้าง ?

```text title="WinDbg" {4,9}
0:000> !vprot poi(@@c++(zoo[0]))
BaseAddress:       000000014005e000
AllocationBase:    0000000140000000
Protect:           00000002  PAGE_READONLY
Type:              01000000  MEM_IMAGE
0:000> !vprot @@c++(zoo[0])
BaseAddress:       000000000052c000
AllocationBase:    0000000000520000
Protect:           00000004  PAGE_READWRITE
Type:              00020000  MEM_PRIVATE
```

| | อยู่ที่ไหน | สิทธิ์ | เขียนทับได้ไหม |
|:---|:---|:---|:---|
| `vtable` | section `.rdata` ของ `.exe` | `PAGE_READONLY` | ไม่ได้ |
| object (รวม `vptr`) | Heap | `PAGE_READWRITE` | **ได้** |

`vtable` ตัวจริงแก้ไม่ได้ครับ แต่ `vptr` ที่อยู่ใน object **อยู่บน Heap ซึ่งเขียนได้** และ มันอยู่ที่ offset `0` ของ object ด้วย

เพราะฉะนั้นแล้วคนโจมตีไม่ได้แก้ `vtable` ครับ เขา **เปลี่ยน `vptr` ให้ชี้ไปที่ `vtable` ปลอม** ที่เขาสร้างขึ้นมาเอง แล้วรอให้โปรแกรมเรียก virtual function สักตัว

```flow title="ถ้าเราคุม vptr ได้"
vptr | 8 byte แรกของ object | เขียนทับด้วย Heap Overflow, Use After Free, Type Confusion
vtable ปลอม | memory ที่เราคุมข้อมูลได้ | ใส่ address ที่อยากให้ไปลงในช่องที่จะถูกเรียก
! call [rax+N] | โปรแกรมเรียก virtual function | คุม `RIP` ได้ และ `rcx` ยังชี้มาที่ object ของเราด้วย
```

เทียบกับ function pointer ธรรมดาที่เราทำในบท Heap Overflow ครับ

| | function pointer ใน struct | `vptr` |
|:---|:---|:---|
| ต้อง dereference กี่ชั้น | 1 ชั้น (เขียน address ปลายทางลงไปตรง ๆ) | **2 ชั้น** (เขียน address ของ **ที่ที่เก็บ** address ปลายทาง) |
| ต้องรู้ address อะไรบ้าง | ปลายทาง | ปลายทาง **และ** memory ที่เราวาง `vtable` ปลอมไว้ |
| เจอบ่อยแค่ไหน | แล้วแต่โปรแกรม | ทุก object ที่มี virtual function |

แถวที่ 2 คือความยากที่เพิ่มขึ้นมาครับ เดี๋ยวบทหน้าเราจะเจอกับมันจริง ๆ

# สรุป

- class ที่มี virtual function จะมี `vtable` 1 ชุด เป็น array ของ function pointer อยู่ใน `.rdata` (อ่านได้อย่างเดียว)
- ทุก object ของ class นั้นมี `vptr` ขนาด 8 byte อยู่ที่ offset `0` ชี้ไปที่ `vtable` ของ class ตัวเอง
- virtual call คือ `mov rax, [rcx]` แล้ว `call [rax+N]` โดย `rcx` คือ `this`
- `vtable` แก้ไม่ได้ แต่ `vptr` อยู่ใน object ซึ่งแก้ได้ นี่คือเป้าหมายของบทถัดไปครับ

ประมาณนี้ครับ!
