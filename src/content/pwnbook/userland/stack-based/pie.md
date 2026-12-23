---
title: PIE (Position Independent Executable)
description: PIE คืออะไร ตรวจสอบยังไง และ bypass ได้อย่างไร
updated: 2025-07-17
order: 30
---

## 📌 PIE ?

**PIE** หรือ **Position Independent Executable**  
คือเทคนิคที่ทำให้ตำแหน่งของโค้ดใน memory **ไม่คงที่** ในทุกครั้งที่รันโปรแกรม  
เป็นส่วนหนึ่งของ Security mitigation ชื่อว่า **`ASLR` (Address Space Layout Randomization)**

> 💡 เมื่อเปิดใช้งาน PIE -> address ของฟังก์ชันใน binary จะสุ่มเปลี่ยนทุกครั้ง

> [!IMPORTANT] PIE VS PIC VS ASLR
> `PIE` เป็นการ Compile โปรแกรม (Executable) ให้สามารถรันที่ตำแหน่งใดก็ได้ใน Memory
> เพื่อให้สามารถทำงานร่วมกับ `ASLR` ของ OS บน **Userspace** ได้อย่างสมบูรณ์
>
> * ซึ่งจะครอบคลุมเฉพาะตัวไฟล์ **Executable** เท่านั้น เช่น .`text`, `.data`, `.bss` \
> พวก `Shared Library` ต่าง ๆ เช่น `.so` หรือ `.dll` จะใช้อีกตัวนึงเรียกว่า`PIC`(Position Independent Code) แทน ใช้หลักการเดียวกันครับแต่จะออกแบบมาให้ตัวโค้ดสามารถแชร์กันระหว่าง Process ได้
>
> ส่วน `ASLR` (Address Space Layout Randomization) คือ Security Mechanism ที่ทำหน้าที่สุ่มตำแหน่งใน Memory ครับ 
> ![aslr](/images/pwnbook/userland/stack-based/pie/aslr.png)
> -  โดยจะส่งผลกับพื้นที่เกือบทุกส่วนใน Virtual Memory เลยครับ เช่น
>     1. Stack
>     2. Heap
>     3. Shared Library
>     4. Executable Base <- ตัวนี้แหละที่ทำงานกับ `PIE`
> 
---

## 🔍 ทำไม PIE ถึงสำคัญ?

ถ้าไม่มี PIE:
- ฟังก์ชันเช่น `win()` จะมี address คงที่ เช่น `0x401136`
- เราสามารถ hardcode address เหล่านี้ใน payload ได้เลย

แต่ถ้ามี PIE:
- Address พวกนี้จะถูกสุ่ม เช่น `0x0000555555555165`เป็นต้น
- เราต้อง **leak base address ของ binary** ก่อนถึงจะเจอ address ที่ต้องการ

---

## ⚙️ วิธีตรวจสอบว่าเปิด PIE หรือไม่

```bash
pwn checksec ./binary
```

ตัวอย่างผลลัพธ์:

```yml "NX enabled"
[*] Stack canary    : No canary found
[*] NX enabled      : NX enabled
[*] PIE enabled     : PIE enabled
```

---

## 🛠️ ถ้าเจอ PIE แล้วทำอะไรได้บ้าง ?

- ถ้าว่ากันตามปกติแล้ว เราต้องเข้าใจก่อนว่า pie มันทำงานยังไง
  ```bash
  gcc main.c -no-pie -fno-stack-protector -o a.out
  && gcc main.c -pie -fno-stack-protector -o b.out
  ```
  ![piebin](/images/pwnbook/pie1.png)
  รูปซ้ายคือ `no-pie` และ ขวาคือ `pie`
  ถ้าสังเกตแล้วจะเห็นตัว Address ฝั่งซ้าย `main` เริ่มต้นที่ `0x401136` และ ฝั่งขวาเริ่มต้นที่ `0x1149`

  ปกติแล้วเวลา Load Binary เข้า Memory เพื่อที่จะ Execute \
  เราจะมีสิ่งที่เรียกว่า `Base Address` อยู่ครับ

  อะ เพื่อยังไม่เห็นภาพ
  ![pie2](/images/pwnbook/pie2.png)
  ทางฝั่งซ้าย(**binary ที่ไม่มี pie**) จะโหลดด้วย `base address` = `0x400000`
  และ ฝั่งขวาจะโหลดด้วย `base address` แบบสุ่ม \
  ทำให้การเข้าถึง `instruction` และพวก `data` ต่างๆ จะใช้เป็น `offset` แทนครับ
- จากที่กล่าวมา จะทำให้เราไม่สามารถเขียน payload buffer overflow และ `ret2win` ตรงๆได้ เพราะว่า address ของ `win` จะถูกสุ่ม
- แต่ก็ยังมีวิธีที่จะ `exploit` อยู่ ถ้าสมมุติเราสามารถ leak อะไรสักอย่างที่ **สามารถคำนวน `offset` ย้อนกลับไปได้** เราก็จะสามารถหา `base address` และ คำนวนเพื่อหา function ที่ต้องการได้ครับ ^^

---

## 📚 สรุป

| ไม่มี PIE        | มี PIE (เปิด)           |
|------------------|--------------------------|
| Address คงที่     | Address เปลี่ยนทุกครั้ง  |
| Exploit ง่าย     | ต้อง leak base address   |
| เหมาะกับฝึก ret2win | เหมาะกับ ret2libc / leak |


## 📦 ทดลอง defeat PIE กันหน่อยไหมครับ?

```c
// vuln.c
#include <stdio.h>

void win()
{
	puts("You sucessfully redirect code execution!");
}

int main(int argc, char** argv) 
{
	char			input[0x10];	
	setbuf(stdin, 0);
	setbuf(stdout, 0);
	printf("Address of win %p", win);
	scanf("%s", input);

}

```
`gcc main.c -o program -fno-stack-protector -pie`

ซึ่งวิธีทำก็เหมือน `ret2win` เลย แค่เปลี่ยน return address เป็น address ที่มี pie ของ win
