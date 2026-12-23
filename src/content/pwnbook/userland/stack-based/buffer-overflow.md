---
title: Buffer Overflow
description: เขียนข้อมูลเกินขนาด buffer จนล้นไปทับข้อมูลอื่นบน stack
downloads:
  - name: bof1.zip
    url: /downloads/bof1.zip
updated: 2025-07-16
order: 10
---

## 🔍 Buffer Overflow คืออะไร?

**Buffer Overflow** คือการที่โปรแกรมเขียน data ไปที่ `buffer` แต่มากกว่าขนาดของ `buffer` ทำให้ข้อมูลจะล้น หรือ`overflow` ไปบนส่วนอื่นของหน่วยความจำ `Memory`
> [!NOTE]
"ส่วนมากจะเกิดจากการ ไม่ตรวจสอบขนาด input อย่างรอบคอบ"

---

## 🛠️ ยกตัวอย่าง code

```c
#include <stdio.h>
#include <string.h>

int main() {
  volatile unsigned int B = 0x12345678;
  char A[4] = "";
}
```

ด้านใน Memory ก็จะมีหน้าตาเป็นแบบนี้

![bof1](/images/pwnbook/bof1.png)

แล้ว ถ้าสมมุติว่าเราเพิ่มโค้ดลงไป
```c ins={7}
#include <stdio.h>
#include <string.h>

int main() {
  volatile unsigned int B = 0x12345678;
  char A[4] = "";
  strcpy(A, "ABCDE");
}
```
ใน บรรทัดที่ 7 หน้าที่ของโค้ดนี้ คือการใส่ `"ABCDE"` เข้าไปในตัวแปร `A`ครับ \
และหน้าตาของ Memory ก็จะถูกเปลี่ยนไปเป็นแบบนี้ครับ

![bof2](/images/pwnbook/bof2.png)


---

## 🤔 แล้วทำไมมันสำคัญ?

- ถ้าเราเข้าใจตัวอย่างแล้ว เราก็จะเห็นว่า**ข้อมูลที่อยู่ข้างเคียงถูก `Corrupt` จาก Buffer Overflow** 
- ใน Memory อาจจะมีข้อมูลสำคัญหลายๆอย่างอยู่ เช่น **ตัวแปรอื่นๆ**, **return address** หรือ **struct data** เป็นต้น

สรุป ๆ ง่าย ๆ ก็คือ เขียนทับข้อมูลอื่น ๆ นั่นแหละ 5555

แล้วทำไมเราไม่ลองมาแก้โจทย์ดูกันบ้างล่ะ?
[📁 bof1.zip](/downloads/bof1.zip)
