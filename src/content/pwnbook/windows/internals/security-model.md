---
title: Security Model
order: 70
draft: true
description: ขโมย Token แล้วได้อะไรมากันแน่ แกะ SID, Token, Privilege, Integrity Level, Security Descriptor และ Protected Process แล้วทดลองว่าใครเปิด Process ของใครได้บ้าง และ เพราะอะไร
cover: /images/pwnbook/windows/internals/security-model/sec.png
downloads:
  - name: win-internals.zip
    url: /downloads/pwnbook/windows/win-internals.zip
author:
  name: Vicxyle
  url: https://github.com/accuratelyzVicxyle
---

# บทนำ

ในส่วน `Kernel` ของคอร์ส เป้าหมายสุดท้ายของเราเหมือนกันทุกบทครับ

```c
our_process->Token = system_process->Token;
```

แล้ว `whoami` ก็ตอบว่า `nt authority\system`

แต่ **Token คืออะไร** ? ทำไม copy pointer ตัวเดียวแล้วสิทธิ์เปลี่ยนทั้ง Process ? แล้ว `SYSTEM` ทำได้ทุกอย่างจริงไหม ?

บทนี้เราจะดูระบบสิทธิ์ของ Windows ทั้งระบบครับ ซึ่งมีตัวละครแค่ 3 ตัว

| ตัวละคร | คืออะไร | อยู่ที่ไหน |
|:---|:---|:---|
| **`SID`** | ชื่อของ "ใคร" | ทุกที่ |
| **`Token`** | บัตรประจำตัวของ **ผู้ขอ** | ติดอยู่กับ Process (และ บางที thread) |
| **`Security Descriptor`** | ป้ายหน้าประตูของ **ของที่ถูกขอ** | ติดอยู่กับ object |

ทุกครั้งที่ใครเปิด object อะไร `Kernel` จะเอาบัตรมาเทียบกับป้าย แค่นั้นเลย

----
# SID

Windows ไม่ได้จำ user ด้วยชื่อครับ มันจำด้วย **`SID`** (Security Identifier)

```text
S-1-5-21-1569163129-2869425301-990760269-500
```

| ส่วน | ค่า | ความหมาย |
|:---|:---|:---|
| `S-1` | | revision 1 |
| `5` | | authority = `NT AUTHORITY` |
| `21-1569163129-2869425301-990760269` | | รหัสประจำเครื่อง (หรือ domain) สุ่มตอนติดตั้ง |
| `500` | **`RID`** | เลขประจำ user ในเครื่องนั้น `500` คือ `Administrator` ตัวแรกเสมอ |

ใน memory `SID` เป็น binary ครับ ไม่ใช่ string นี่คือ `SID` ตัวเดียวกันที่อยู่ใน Token

```text title="WinDbg"
lkd> db poi(poi(ffffac0a4e499730+98)) L1c
ffffac0a`4e499c90  01 05 00 00 00 00 00 05-15 00 00 00 79 87 87 5d  ............y..]
ffffac0a`4e499ca0  95 f4 07 ab 4d cd 0d 3b-f4 01 00 00              ....M..;....
```

| byte | Field | ค่า |
|:---|:---|:---|
| `01` | Revision | 1 |
| `05` | จำนวน sub-authority | 5 ตัว |
| `00 00 00 00 00 05` | Authority | 5 = `NT AUTHORITY` |
| `15 00 00 00` | sub-authority 1 | 21 |
| `79 87 87 5d` | sub-authority 2 | 1569163129 |
| `95 f4 07 ab` | sub-authority 3 | 2869425301 |
| `4d cd 0d 3b` | sub-authority 4 | 990760269 |
| `f4 01 00 00` | sub-authority 5 (`RID`) | 500 |

`SID` ที่ต้องจำหน้าได้ครับ

| `SID` | ใคร |
|:---|:---|
| `S-1-5-18` | **`SYSTEM`** (`LocalSystem`) |
| `S-1-5-32-544` | กลุ่ม `Administrators` |
| `S-1-5-32-545` | กลุ่ม `Users` |
| `S-1-1-0` | `Everyone` |
| `S-1-5-11` | `Authenticated Users` |
| `...-500` | `Administrator` ตัวที่มากับเครื่อง |
| `...-1000` ขึ้นไป | user ที่สร้างเพิ่ม |
| `S-1-16-xxxx` | **ไม่ใช่ user** แต่เป็นระดับ Integrity (เดี๋ยวได้เจอ) |

# Token

ตอน login สำเร็จ Windows สร้าง **`Token`** ให้ 1 อัน แล้ว Process ทุกตัวที่เราเปิดก็ได้ copy ของมันไป Token บอก 3 เรื่องหลัก

1. **เป็นใคร** (`SID` ของ user และ กลุ่มทั้งหมด)
2. **มี `Privilege` อะไรบ้าง**
3. **Integrity Level เท่าไหร่**

`sec.c` ถาม Token ของตัวเองด้วย API ปกติ แล้วลอง `OpenProcess` กับ `PID` ที่เราส่งให้ ด้วยสิทธิ์ 3 ระดับ

```c title="sec.c" {7,23,27,36}
#include <windows.h>
#include <sddl.h>
#include <stdio.h>
#include <stdlib.h>

void try_open(DWORD pid, DWORD access, const char *name) {
    HANDLE h = OpenProcess(access, FALSE, pid);
    if (h) printf("  OpenProcess(%-33s) -> ok\n", name);
    else   printf("  OpenProcess(%-33s) -> error %lu\n", name, GetLastError());
    if (h) CloseHandle(h);
}

int main(int argc, char **argv) {
    HANDLE tok;
    BYTE buf[0x1000];
    DWORD n, i;
    char *s;
    TOKEN_ELEVATION el;
    setvbuf(stdout, NULL, _IONBF, 0);

    OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &tok);

    GetTokenInformation(tok, TokenUser, buf, sizeof(buf), &n);
    ConvertSidToStringSidA(((TOKEN_USER *)buf)->User.Sid, &s);
    printf("user      = %s\n", s);

    GetTokenInformation(tok, TokenIntegrityLevel, buf, sizeof(buf), &n);
    ConvertSidToStringSidA(((TOKEN_MANDATORY_LABEL *)buf)->Label.Sid, &s);
    printf("integrity = %s\n", s);

    GetTokenInformation(tok, TokenElevation, &el, sizeof(el), &n);
    printf("elevated  = %lu\n", el.TokenIsElevated);

    GetTokenInformation(tok, TokenGroups, buf, sizeof(buf), &n);
    printf("groups    = %lu\n", ((TOKEN_GROUPS *)buf)->GroupCount);
    GetTokenInformation(tok, TokenPrivileges, buf, sizeof(buf), &n);
    printf("privileges= %lu\n", ((TOKEN_PRIVILEGES *)buf)->PrivilegeCount);

    for (i = 1; i < (DWORD)argc; i++) {
        DWORD pid = atoi(argv[i]);
        printf("pid %lu\n", pid);
        try_open(pid, PROCESS_QUERY_LIMITED_INFORMATION, "PROCESS_QUERY_LIMITED_INFORMATION");
        try_open(pid, PROCESS_VM_READ, "PROCESS_VM_READ");
        try_open(pid, PROCESS_ALL_ACCESS, "PROCESS_ALL_ACCESS");
    }
    return 0;
}
```

ผมรันมันจาก 2 user ครับ `Administrator` กับ user ธรรมดาที่สร้างเพิ่มชื่อ `student`

```text title="sec.exe (Administrator)"
user      = S-1-5-21-1569163129-2869425301-990760269-500
integrity = S-1-16-12288
elevated  = 1
groups    = 14
privileges= 24
```

```text title="sec.exe (student)"
user      = S-1-5-21-1569163129-2869425301-990760269-1000
integrity = S-1-16-8192
elevated  = 0
groups    = 10
privileges= 2
```

24 privilege กับ 2 privilege และ Integrity คนละระดับ

## Token ใน Kernel

`_EPROCESS.Token` (`+0x4b8`) ไม่ใช่ pointer ธรรมดาครับ มันเป็น `_EX_FAST_REF`

```text title="WinDbg"
lkd> dq ffffe4899ba350c0+4b8 L1
ffffe489`9ba35578  ffffaa8f`dcfda87a
```

**4 bit ล่าง** (`a`) เป็นตัวนับ reference ที่ฝากไว้ใน pointer ต้องปัดทิ้งก่อนถึงจะได้ address จริงของ `_TOKEN` (`ffffaa8fdcfda870`) นี่คือที่มาของ `and cl, 0xf0` ใน shellcode ขโมย Token ของเรา

`!token` พิมพ์ทุกอย่างในนั้นออกมาให้ นี่คือ Token ของ `obj.exe` ที่รันด้วย `Administrator` จากบทที่แล้ว

```text title="WinDbg" {4,9,10,18,19,25,29}
lkd> !token poi(ffffc00e0e142080+4b8)&fffffffffffffff0
_TOKEN 0xffffac0a4e499730
TS Session ID: 0
User: S-1-5-21-1569163129-2869425301-990760269-500
User Groups:
 00 S-1-5-21-1569163129-2869425301-990760269-513
 01 S-1-1-0
 02 S-1-5-114
 03 S-1-5-32-544
    Attributes - Mandatory Default Enabled Owner
 04 S-1-5-32-545
 05 S-1-5-2
 06 S-1-5-11
 07 S-1-5-15
 08 S-1-5-113
 09 S-1-5-5-0-1097510
 10 S-1-5-64-10
 11 S-1-16-12288
    Attributes - GroupIntegrity GroupIntegrityEnabled
Privs:
 05 0x000000005 SeIncreaseQuotaPrivilege          Attributes - Enabled Default
 09 0x000000009 SeTakeOwnershipPrivilege          Attributes - Enabled Default
 10 0x00000000a SeLoadDriverPrivilege             Attributes - Enabled Default
 17 0x000000011 SeBackupPrivilege                 Attributes - Enabled Default
 18 0x000000012 SeRestorePrivilege                Attributes - Enabled Default
 20 0x000000014 SeDebugPrivilege                  Attributes - Enabled Default
 29 0x00000001d SeImpersonatePrivilege            Attributes - Enabled Default
 ...                                              (ทั้งหมด 24 ตัว)
TokenType:                 Primary
```

กลุ่มที่ `03` คือ `Administrators` และ กลุ่มสุดท้าย `S-1-16-12288` คือ Integrity Level ซึ่งถูกเก็บในรูปของ `SID` ปนอยู่ในรายชื่อกลุ่มนั่นเอง

```text title="WinDbg"
lkd> dt nt!_TOKEN ffffac0a4e499730 UserAndGroupCount UserAndGroups IntegrityLevelIndex TokenType Privileges.
   +0x040 Privileges          :
      +0x000 Present             : 0x0000001e`73deff20
      +0x008 Enabled             : 0x0000001e`73deff20
      +0x010 EnabledByDefault    : 0x0000001e`73deff20
   +0x07c UserAndGroupCount   : 0xd
   +0x098 UserAndGroups       : 0xffffac0a`4e499bc0 _SID_AND_ATTRIBUTES
   +0x0c0 TokenType           : 1 ( TokenPrimary )
   +0x0d0 IntegrityLevelIndex : 0xc
```

- `UserAndGroups` คือ array ของ `SID` ตัวแรกเป็น user ตามด้วยกลุ่ม 12 ตัว รวม `0xd` และ `IntegrityLevelIndex = 0xc` บอกว่าตัวที่ 12 ของ array คือ Integrity Level
- `Privileges` เป็น **bitmap 3 ตัว** bit ที่ `n` คือ privilege หมายเลข `n`

เพราะฉะนั้นแล้วตอนเราเปลี่ยน `_EPROCESS.Token` ให้ชี้ไปที่ Token ของ `System` Process ของเราก็ได้ **ทั้งหมดนี้** ไปในทีเดียว ทั้งตัวตน (`S-1-5-18`) กลุ่ม privilege และ Integrity Level

# Privilege

`Privilege` คือสิทธิ์ที่ **ไม่ได้ผูกกับ object ไหน** แต่เป็นสิทธิ์ทำเรื่องระดับระบบ

| Privilege | ทำอะไรได้ | ทำไมอันตราย |
|:---|:---|:---|
| `SeDebugPrivilege` | เปิด Process ไหนก็ได้ ข้ามการตรวจสิทธิ์ | อ่านเขียน memory ของ Process ระดับ `SYSTEM` = ได้ `SYSTEM` |
| `SeImpersonatePrivilege` | สวม Token ของคนอื่นที่มาเชื่อมต่อกับเรา | ที่มาของ exploit ตระกูล Potato (service account → `SYSTEM`) |
| `SeLoadDriverPrivilege` | โหลด `Driver` | โหลด `Driver` ที่มีช่องโหว่เข้ามาเอง |
| `SeBackupPrivilege` / `SeRestorePrivilege` | อ่าน / เขียนไฟล์ไหนก็ได้ ไม่สน `DACL` | อ่านไฟล์ `SAM`, เขียนทับไฟล์ระบบ |
| `SeTakeOwnershipPrivilege` | ยึดความเป็นเจ้าของ object ไหนก็ได้ | เป็นเจ้าของแล้วแก้ `DACL` ได้ |
| `SeTcbPrivilege` | "ทำตัวเป็นส่วนหนึ่งของ OS" | สร้าง Token เองได้ |

privilege มี 2 สถานะที่ต้องแยกให้ออกครับ **มี** (`Present`) กับ **เปิดใช้** (`Enabled`) ซึ่งตรงกับ bitmap 2 ตัวแรกใน `_TOKEN`

ผมรัน `whoami /priv` ด้วย `Administrator` คนเดียวกันจาก 2 ทาง

```text title="cmd บนหน้าจอ desktop" {2}
SeLoadDriverPrivilege                     Load and unload device drivers             Disabled
SeDebugPrivilege                          Debug programs                             Disabled
SeChangeNotifyPrivilege                   Bypass traverse checking                   Enabled
SeImpersonatePrivilege                    Impersonate a client after authentication  Enabled
```

```text title="ผ่าน SSH" {2}
SeLoadDriverPrivilege                     Load and unload device drivers             Enabled
SeDebugPrivilege                          Debug programs                             Enabled
SeChangeNotifyPrivilege                   Bypass traverse checking                   Enabled
SeImpersonatePrivilege                    Impersonate a client after authentication  Enabled
```

user เดียวกัน privilege ชุดเดียวกัน แต่ใน session บน desktop `SeDebugPrivilege` **มีแต่ปิดอยู่** โปรแกรมต้องเรียก `AdjustTokenPrivileges` เปิดเองก่อนถึงจะใช้ได้ (debugger ทุกตัวทำแบบนี้ตอนเริ่ม) เดี๋ยวเราจะเห็นว่าความต่างนี้ส่งผลยังไง

> [!TIP]
> ในบท [Token Privileges](/pwnbook/windows/kernel-data-only/hevd-token-privileges/) เราใช้ Arbitrary Write เขียน bitmap `Present` และ `Enabled` ตรง ๆ ให้เป็น `1` ทุก bit ไม่ต้องขโมย Token ของใครเลย ตอนนี้น่าจะเห็นภาพแล้วครับว่าเขียนอะไรลงไป

# Security Descriptor

ฝั่ง object มี **`Security Descriptor`** ซึ่ง `_OBJECT_HEADER.SecurityDescriptor` ชี้ไปหา ข้างในมี 4 ส่วน

| ส่วน | คืออะไร |
|:---|:---|
| `Owner` | `SID` ของเจ้าของ (เจ้าของแก้ `DACL` ได้เสมอ) |
| `Group` | แทบไม่ได้ใช้ |
| **`DACL`** | รายการ "ใคร ทำอะไรได้" แต่ละบรรทัดเรียกว่า **`ACE`** |
| `SACL` | การบันทึก log และ **Integrity Label** ของ object |

นี่คือ `Security Descriptor` ของ Process `winlogon.exe` ซึ่งรันด้วย `SYSTEM`

```text title="WinDbg" {2,3,4,5,6,7,8}
lkd> !sd poi(ffffe4899ba350c0-30+28)&fffffffffffffff0 1
->Owner   : S-1-5-32-544 (Alias: BUILTIN\Administrators)
->Dacl    : ->Ace[0]: ->Mask : 0x001fffff
->Dacl    : ->Ace[0]: ->SID: S-1-5-18 (Well Known Group: NT AUTHORITY\SYSTEM)
->Dacl    : ->Ace[1]: ->Mask : 0x00121411
->Dacl    : ->Ace[1]: ->SID: S-1-5-32-544 (Alias: BUILTIN\Administrators)
->Sacl    : ->Ace[0]: ->Mask : 0x00000003
->Sacl    : ->Ace[0]: ->SID: S-1-16-16384 (Label: Mandatory Label\System Mandatory Level)
```

(`-30+28` คือถอยจาก object กลับไปที่ header แล้วอ่าน field `SecurityDescriptor` ตามที่ดูกันในบท [Object Manager และ Handle](/pwnbook/windows/internals/object-manager-and-handles/) ส่วน 4 bit ล่างก็เป็นตัวนับเหมือน Token)

อ่านได้ว่า

- `SYSTEM` ได้ `0x1fffff` = `PROCESS_ALL_ACCESS`
- `Administrators` ได้ `0x121411` ซึ่งแตกออกมาได้เป็น

| bit | สิทธิ์ |
|:---|:---|
| `0x100000` | `SYNCHRONIZE` |
| `0x020000` | `READ_CONTROL` |
| `0x001000` | `PROCESS_QUERY_LIMITED_INFORMATION` |
| `0x000400` | `PROCESS_QUERY_INFORMATION` |
| `0x000010` | `PROCESS_VM_READ` |
| `0x000001` | `PROCESS_TERMINATE` |

- คนอื่น **ไม่มีชื่อ** ใน `DACL` เลย = ไม่ได้อะไรสักอย่าง
- Integrity Label ของ object คือ `System` พร้อม mask `3` (`NO_WRITE_UP` + `NO_READ_UP`)

## Integrity Level

`DACL` อย่างเดียวมีจุดอ่อนครับ โปรแกรมทุกตัวที่เรารัน **เป็นเราหมด** browser ที่โดนเจาะก็มีสิทธิ์เท่ากับเรา

Windows Vista เลยเพิ่มอีกชั้นที่ชื่อ **`Mandatory Integrity Control`** Token และ object ทุกตัวมีระดับ

| `SID` | ระดับ | ใครใช้ |
|:---|:---|:---|
| `S-1-16-4096` | Low | sandbox ของ browser |
| `S-1-16-8192` | **Medium** | โปรแกรมปกติของ user (`student` ของเรา) |
| `S-1-16-12288` | **High** | โปรแกรมที่รันแบบ elevated (`Administrator` ของเรา) |
| `S-1-16-16384` | **System** | service และ `Kernel` |

กติกาคือ **ตรวจก่อน `DACL`** ถ้าระดับของผู้ขอ **ต่ำกว่า** ของ object จะเขียนไม่ได้ (`NO_WRITE_UP`) และ ถ้า object ตั้ง `NO_READ_UP` ไว้ด้วย ก็อ่านไม่ได้ ไม่ว่า `DACL` จะว่ายังไง

# ทดลอง: ใครเปิด winlogon ได้บ้าง

มาดูผลของ `OpenProcess` กับ `winlogon.exe` (`PID` 552) จากผู้ขอ 3 แบบครับ

![sec](/images/pwnbook/windows/internals/security-model/sec.png "Administrator บน desktop : ได้แค่ QUERY_LIMITED")

```text title="student (Medium)"
pid 552
  OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION) -> error 5
  OpenProcess(PROCESS_VM_READ                  ) -> error 5
  OpenProcess(PROCESS_ALL_ACCESS               ) -> error 5
```

```text title="Administrator บน desktop (High, SeDebugPrivilege ปิด)"
pid 552
  OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION) -> ok
  OpenProcess(PROCESS_VM_READ                  ) -> error 5
  OpenProcess(PROCESS_ALL_ACCESS               ) -> error 5
```

```text title="Administrator ผ่าน SSH (High, SeDebugPrivilege เปิด)"
pid 552
  OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION) -> ok
  OpenProcess(PROCESS_VM_READ                  ) -> ok
  OpenProcess(PROCESS_ALL_ACCESS               ) -> ok
```

error 5 คือ `ERROR_ACCESS_DENIED` ทีนี้มาอธิบายทีละคนด้วยของที่เพิ่งดูกันไป

| ผู้ขอ | ผล | เพราะ |
|:---|:---|:---|
| `student` | ไม่ได้เลย | ไม่มี `SID` ไหนใน Token ของ `student` ที่ตรงกับ `ACE` ใน `DACL` |
| `Administrator` (desktop) | ได้แค่ `QUERY_LIMITED` | `DACL` ให้ `VM_READ` ก็จริง แต่ผู้ขอเป็น High ส่วน object เป็น System และ ตั้ง `NO_READ_UP` ไว้ เลยโดนชั้น Integrity ตัดสิทธิ์อ่านทิ้งก่อน |
| `Administrator` (SSH) | ได้ทุกอย่าง | **`SeDebugPrivilege` เปิดอยู่** ซึ่งข้ามทั้ง 2 ชั้นสำหรับ object ประเภท Process |

```flow title="Access Check ตอน OpenProcess"
SeDebugPrivilege | เปิดอยู่ไหม ถ้าใช่ ให้ทุกสิทธิ์ที่ขอ | ยกเว้น Protected Process
Integrity Level | ผู้ขอต่ำกว่า object ไหม ถ้าใช่ ตัดสิทธิ์เขียน | และ อ่าน ถ้าตั้ง `NO_READ_UP`
DACL | ไล่ `ACE` ตามลำดับ เทียบกับ `SID` ทุกตัวใน Token | `Deny` ตรงก่อน = จบ, `Allow` สะสม
+ ได้ครบทุก bit ที่ขอ | สร้าง handle พร้อม `GrantedAccess` |
! ไม่ครบ | `STATUS_ACCESS_DENIED` | error 5
```

ส่วน `student` เปิด Process ของตัวเองได้ครบทุกสิทธิ์ครับ เพราะ `DACL` ของ Process ที่เราสร้างเองมี `ACE` ให้ตัวเราอยู่แล้ว

> [!IMPORTANT] Administrator ไม่ได้อยู่เหนือ SYSTEM แต่ก็ห่างกันแค่ก้าวเดียว
> จะเห็นว่า `Administrator` โดน `DACL` และ Integrity กั้นจาก Process ของ `SYSTEM` จริง แต่ `Administrator` **มี** `SeDebugPrivilege` อยู่ในมือ แค่เปิดใช้ก็เดินข้ามกำแพงได้ Microsoft เลยไม่นับการไต่จาก `Administrator` ไป `SYSTEM` (หรือ ไป `Kernel`) ว่าเป็นการข้าม security boundary ขอบเขตจริง ๆ อยู่ที่ระหว่าง user ธรรมดากับ `Administrator`

# Protected Process

แล้วมีอะไรที่ `SeDebugPrivilege` เปิดไม่ได้ไหม ? มีครับ ผมลองกับ `lsass.exe` (`PID` 664) และ `csrss.exe` (`PID` 412) ด้วย `Administrator` ที่เปิด `SeDebugPrivilege` แล้ว

```text title="Administrator ผ่าน SSH" {2,3,4,6,7,8}
pid 664
  OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION) -> ok
  OpenProcess(PROCESS_VM_READ                  ) -> ok
  OpenProcess(PROCESS_ALL_ACCESS               ) -> ok
pid 412
  OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION) -> ok
  OpenProcess(PROCESS_VM_READ                  ) -> error 5
  OpenProcess(PROCESS_ALL_ACCESS               ) -> error 5
```

`csrss.exe` ปฏิเสธ ทั้งที่มันก็รันด้วย `SYSTEM` เหมือน `lsass.exe` ความต่างอยู่ที่ field `Protection` ใน `_EPROCESS` (`+0x87a`)

```text title="WinDbg" {3,4,5,9}
csrss.exe
lkd> dt nt!_PS_PROTECTION ffffe489991709ba
   +0x000 Level            : 0x61 'a'
   +0x000 Type             : 0y001
   +0x000 Signer           : 0y0110
lsass.exe
lkd> dt nt!_PS_PROTECTION ffffe4899ba7ca3a
   +0x000 Level            : 0 ''
```

| Process | `Level` | `Type` | `Signer` |
|:---|:---|:---|:---|
| `csrss.exe` | `0x61` | `1` = `ProtectedLight` (`PPL`) | `6` = `WinTcb` |
| `lsass.exe` | `0` | ไม่ป้องกัน | |

Process ที่เป็น **`PPL`** (Protected Process Light) จะยอมให้เปิดด้วยสิทธิ์ที่อันตราย (อ่านเขียน memory, inject thread) เฉพาะจาก Process ที่มีระดับ `Protection` **สูงกว่าหรือเท่ากัน** เท่านั้น Token ไม่เกี่ยวเลยครับ ต่อให้เป็น `SYSTEM` ก็เปิดไม่ได้

บนเครื่อง Lab `lsass.exe` ไม่ได้ถูกป้องกัน `Administrator` เลยอ่าน memory ของมันได้ ซึ่งคือสิ่งที่เครื่องมือดูดรหัสผ่านอย่าง `mimikatz` ทำ ถ้าเปิด LSA Protection (`RunAsPPL`) `lsass.exe` ก็จะกลายเป็น `PPL` เหมือน `csrss.exe`

> [!WARNING]
> `PPL` กันได้แค่คนที่อยู่ใน User Mode ครับ `Protection` เป็นแค่ **1 byte ใน `_EPROCESS`** ถ้ามี Arbitrary Write ใน `Kernel` ก็เขียน `0` ทับได้เหมือน field อื่น ๆ (ผมยังไม่ได้ทดลองท่านี้ในคอร์ส) นี่คือเหตุผลที่คนโจมตีจริง ๆ ชอบพก `Driver` ที่มีช่องโหว่ติดตัวไปด้วย

# ไฟล์ก็ใช้ระบบเดียวกัน

`Security Descriptor` ไม่ได้มีแค่กับ Process ครับ ไฟล์, registry key, `Device` ก็มีเหมือนกันหมด คำสั่ง `icacls` พิมพ์ `DACL` ของไฟล์ให้ดู

```text title="cmd" {2,3,5}
C:\> icacls C:\Windows\System32\kernel32.dll
C:\Windows\System32\kernel32.dll NT SERVICE\TrustedInstaller:(F)
                                 BUILTIN\Administrators:(RX)
                                 NT AUTHORITY\SYSTEM:(RX)
                                 BUILTIN\Users:(RX)

C:\> icacls C:\pwn\in\sec.exe
C:\pwn\in\sec.exe NT AUTHORITY\SYSTEM:(I)(F)
                  BUILTIN\Administrators:(I)(F)
                  BUILTIN\Users:(I)(RX)
```

`(F)` = Full, `(RX)` = Read + Execute, `(I)` = สืบทอดมาจาก directory แม่

ไฟล์ระบบอย่าง `kernel32.dll` แม้แต่ `Administrators` และ `SYSTEM` ก็ได้แค่ `(RX)` คนเดียวที่เขียนได้คือ `TrustedInstaller` (service ที่ติดตั้ง update)

นี่คือสิ่งที่เราต้องดูเวลาหา `DLL Hijacking` จากบท [Windows Loader](/pwnbook/windows/internals/windows-loader/) ครับ directory ที่โปรแกรมสิทธิ์สูงโหลด `DLL` มา ถ้ามี `ACE` ที่ให้ `Users` เขียนได้ ก็คือช่องโหว่ และ `Device` ของ `Driver` ก็เหมือนกัน ถ้า `DACL` เปิดให้ทุกคน `CreateFile` ได้ (อย่าง `HEVD`) บัคใน `Driver` นั้นก็เข้าถึงได้จาก user ธรรมดา

# กลับมาที่ Token Stealing

ทีนี้ลองมองท่าประจำของเราอีกรอบครับ

| ก่อน | หลัง copy pointer |
|:---|:---|
| User = `...-1000` (`student`) | User = `S-1-5-18` (`SYSTEM`) |
| กลุ่ม `Users` | กลุ่ม `Administrators` |
| 2 privilege | ทุก privilege รวม `SeDebugPrivilege`, `SeTcbPrivilege` |
| Integrity Medium | Integrity System |

`Kernel` ตรวจสิทธิ์จาก Token **ทุกครั้งที่มีการเปิด object ใหม่** และ มันอ่าน Token ผ่าน pointer ใน `_EPROCESS` ตัวนี้ เพราะฉะนั้นแล้วแค่เปลี่ยน pointer ทุกการตรวจหลังจากนั้นก็เห็นเราเป็น `SYSTEM` ทันที

สิ่งเดียวที่ไม่ได้มาด้วยคือ `PPL` ครับ เพราะมันอยู่ที่ `_EPROCESS.Protection` ไม่ได้อยู่ใน Token

> [!NOTE]
> thread แต่ละตัวมี Token ของตัวเองได้ด้วย เรียกว่า **Impersonation Token** service ใช้มันเพื่อ "สวมรอย" เป็น client ที่เชื่อมต่อเข้ามาชั่วคราว จะได้เปิดไฟล์ด้วยสิทธิ์ของ client ไม่ใช่ของ service เอง exploit ตระกูล Potato คือการหลอกให้ service ระดับ `SYSTEM` มาเชื่อมต่อกับเรา แล้วสวม Token ของมัน (ต้องมี `SeImpersonatePrivilege`) ผมไม่ได้ลงรายละเอียดในคอร์สนี้ครับ

# แล้วมันเกี่ยวอะไรกับ Pwn

| ของในบทนี้ | ไปโผล่ที่ไหน |
|:---|:---|
| `_EPROCESS.Token` เป็น `_EX_FAST_REF` | Token Stealing และ การปัด 4 bit ล่าง |
| bitmap `Privileges` ใน `_TOKEN` | เขียนทับเพื่อเปิดทุก privilege |
| `SeDebugPrivilege` | จาก `Administrator` ไป `SYSTEM` โดยไม่ต้องมีบัค |
| Integrity Level | sandbox ระดับ Low และ เหตุผลที่ exploit ของ browser ต้องมี sandbox escape ต่ออีกขั้น |
| `_EPROCESS.Protection` | ปลด `PPL` ด้วย Arbitrary Write |
| `DACL` ของไฟล์, directory และ `Device` | หา attack surface: `DLL Hijacking`, `Driver` ที่ user ธรรมดาเปิดได้ |

# สรุป

- `SID` คือชื่อของผู้ใช้ และ กลุ่ม, `Token` คือบัตรของผู้ขอ, `Security Descriptor` คือป้ายของ object
- Token เก็บ user, กลุ่ม, privilege (bitmap `Present` / `Enabled`) และ Integrity Level
- Access Check ดู Integrity ก่อน แล้วไล่ `ACE` ใน `DACL` ตามลำดับ ส่วน privilege อย่าง `SeDebugPrivilege` ข้ามได้ทั้งคู่
- privilege ที่ **มี** แต่ยังไม่ **เปิด** ใช้ไม่ได้ ผล `OpenProcess` ของ `Administrator` คนเดียวกันเลยต่างกันได้
- `PPL` เป็นการป้องกันอีกชั้นที่ไม่ขึ้นกับ Token แต่เป็นแค่ 1 byte ใน `_EPROCESS`

# อ้างอิง

- *Windows Internals, 7th Edition, Part 1* บทที่ 7 Security
- [Access Tokens](https://learn.microsoft.com/en-us/windows/win32/secauthz/access-tokens), [How AccessCheck Works](https://learn.microsoft.com/en-us/windows/win32/secauthz/how-dacls-control-access-to-an-object) และ [Mandatory Integrity Control](https://learn.microsoft.com/en-us/windows/win32/secauthz/mandatory-integrity-control) ใน Microsoft Learn
- [Well-known SIDs](https://learn.microsoft.com/en-us/windows/win32/secauthz/well-known-sids) ใน Microsoft Learn
- [The Evolution of Protected Processes](https://www.crowdstrike.com/en-us/blog/evolution-protected-processes-part-1-pass-hash-mitigations-windows-81/) ของ Alex Ionescu

ประมาณนี้ครับ!
