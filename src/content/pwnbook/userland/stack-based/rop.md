---
title: ROP (Return Oriented Programming)
description: ต่อ gadget เล็ก ๆ ที่มีอยู่แล้วในโปรแกรมให้กลายเป็น exploit
updated: 2025-07-24
order: 50
---

> [!TIP] 💡 แนวคิด
>ปกติแล้วในการ exploit เราก็ไม่ได้มี `stack executable` หรือ `win` ฟังก์ชั่นเสมอไป \
แต่เราก็ยังสามารถประกอบส่วนเล็กส่วนน้อยของโปรแกรมขึ้นมาเป็น **"โปรแกรม"** อีกโปรแกรมนึง ซึ่งสามารถทำงานโค้ดที่เราต้องการได้

## 📌 ROP ?

**ROP** หรือ **Return Oriented Programming**  
คือเทคนิคในที่คล้ายๆกับ ret2win แต่ ยืดหยุ่นและทรงพลังมากกว่า

ในทุกๆครั้งของการ `ret` จะใช้ address ที่อยู่บน top stack `rsp` เพื่อ `jmp` ไปทำงานโค้ดต่อไป\
แต่ถ้าสมมุติว่าเกิด `buffer overflow` บน stack เท่ากับว่า เราสามารถควบคุมข้อมูลหลังการ `ret`ได้
![retret](/images/pwnbook/rop1.png)
และถ้าหลังจากเรา เปลี่ยน `return address` ไปแล้ว มันมีการเรียกใช้ `ret` อีกครั้ง \
เราก็สามารถกำหนดตำแหน่งการ `ret` ครั้งต่อไปได้ครับ

---

## 🔍 Gadget & ROP Chain?

![gadget](/images/pwnbook/rop2.png)
**`gadget`** คือ `statement` ใน assembly ที่มีอยู่แล้วใน binary และ ประกอบไปด้วย `instruction` ที่มีความสามารถในการควบคุม Flow เช่น `jmp` `ret` `call` อย่างน้อย 1 ตัว \
ยกตัวอย่าง gadget เช่น 
`pop rbx; ret`, `pop rdi; jmp rax`

โดยที่ ถ้าเรานำ `gadget` พวกนี้มาเชื่อมกัน(Chain) เราก็จะได้โปรแกรมเล็ก ๆ อันนึง ที่สามารถทำตามสิ่งที่เราต้องการได้

---
## 📦 ตัวอย่าง
```c
#include <stdio.h>
int G_Count = 0;

void run()
{
	G_Count+=1;
}

void win()
{
	if (G_Count == 4)
	{
		puts("Congrats!");
	}
}

int main(int argc, char** argv)
{
	char			input[0x10];
	scanf("%s", input);
}
```
```bash
gcc main.c -o out -fno-stack-protector -g -no-pie
```
ตัวโค้ดบอกว่าต้องการ `G_Count` ให้เป็น 4 ซึ่ง `G_Count` สามารถเพิ่มได้ด้วยการเรียกใช้ `run()` 4 ครั้ง

หน้าตา stack หลัง buffer overflow ก็จะเป็นแบบนี้ครับ
![stack](/images/pwnbook/rop3.png)
`ret` ทำงานฟังก์ชั่น `run` 4 รอบ แล้วหลังจากนั้นก็ค่อยไปที่ `win()`
