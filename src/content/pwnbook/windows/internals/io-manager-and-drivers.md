---
title: I/O Manager และ Driver
order: 80
draft: true
description: DeviceIoControl 1 ครั้งเดินทางยังไงถึง function ของ Driver แกะ Driver Object, Device Object, IRP, I/O Stack Location และ รหัส IOCTL ทีละ bit โดยใช้ HEVD เป็นตัวอย่าง
cover: /images/pwnbook/windows/internals/io-manager-and-drivers/ioc.png
downloads:
  - name: win-internals.zip
    url: /downloads/pwnbook/windows/win-internals.zip
author:
  name: Vicxyle
  url: https://github.com/accuratelyzVicxyle
---

# บทนำ

ในบท [Introduction to Windows Kernel Exploitation](/pwnbook/windows/kernel-fundamental/introduction-to-windows-kernel-exploitation/) เรารู้แค่ว่า "เปิด device แล้วส่ง `IOCTL` เข้าไป `Driver` จะได้รับเป็น `IRP`" แล้วเราก็ใช้ความรู้เท่านั้นเจาะ `HEVD` มาสิบกว่าบท

บทสุดท้ายของชุด Windows Internals เราจะเปิดดูกลไกนั้นให้ครบครับ

- เลข `0x222003` มาจากไหน ทำไมต้องเป็นเลขนี้ ?
- buffer ของเราไปถึง `Driver` ในสภาพไหน ถูก copy ไหม ?
- `Driver` รู้ได้ยังไงว่าเราส่งคำสั่งอะไรมา ?
- ถ้าจะหาบัคใน `Driver` ตัวอื่นที่ไม่ใช่ `HEVD` ต้องเริ่มดูตรงไหน ?

----
# Driver คืออะไร

`Driver` คือไฟล์ `PE` ธรรมดา (นามสกุล `.sys`) ที่ถูกโหลดเข้าไปรันใน **Kernel space** ครับ ลองเอา `pe.exe` จากบท [PE Format](/pwnbook/windows/internals/pe-format/) ไปส่อง `HEVD.sys`

```text title="pe.exe HEVD.sys" {3,7,8,10}
[NT]   Signature = PE   Machine = 0x8664   NumberOfSections = 7   Characteristics = 0x22
[OPT]  Magic = 0x20b   AddressOfEntryPoint = 0x8a134   ImageBase = 0x140000000
       Subsystem = 1   DllCharacteristics = 0x160   SizeOfStackReserve = 0x100000   SizeOfStackCommit = 0x1000
[SECTIONS]
       name      RVA       VirtSize  FileOff   FileSize  perm
       .text     1000      5e9       400       600       r-x
       PAGE      85000     4bb5      1a00      4c00      r-x
       INIT      8a000     68a       6600      800       r-x
[IMPORT]
       ntoskrnl.exe                             ILT = 8a4c8  IAT = 2000   : RtlInitUnicodeString DbgPrintEx IofCompleteRequest ... (16)
```

ต่างจาก `.exe` ปกติ 3 จุด

| | `.exe` | `.sys` |
|:---|:---|:---|
| `Subsystem` | `3` (Console) หรือ `2` (GUI) | **`1` (Native)** |
| import จาก | `kernel32.dll`, `ntdll.dll` | **`ntoskrnl.exe`** (ตัว `Kernel` เอง) |
| section พิเศษ | | `PAGE` (โค้ดที่ยอมให้ swap ออกได้), `INIT` (โค้ดที่ใช้ครั้งเดียวตอนโหลด แล้วทิ้ง) |

`Driver` ไม่มี `printf`, `malloc` หรือ Win32 API ใด ๆ ครับ มันเรียก function ของ `Kernel` ตรง ๆ (`ExAllocatePoolWithTag`, `DbgPrintEx`, ...)

## Driver เป็น Service

Windows จัดการ `Driver` ผ่านระบบเดียวกับ service ครับ มันคือ key ใน registry

```text title="cmd" {3,4,5}
C:\> sc qc HEVD
SERVICE_NAME: HEVD
        TYPE               : 1  KERNEL_DRIVER
        START_TYPE         : 3   DEMAND_START
        BINARY_PATH_NAME   : \??\C:\pwn\hevd\HEVD.sys

C:\> reg query HKLM\SYSTEM\CurrentControlSet\Services\HEVD
    Type    REG_DWORD    0x1
    Start    REG_DWORD    0x3
    ErrorControl    REG_DWORD    0x1
    ImagePath    REG_EXPAND_SZ    \??\C:\pwn\hevd\HEVD.sys
```

`sc start HEVD` ที่เราพิมพ์ทุกครั้งหลัง boot จบที่ System Call `NtLoadDriver` ซึ่งต้องใช้ `SeLoadDriverPrivilege` (บท [Security Model](/pwnbook/windows/internals/security-model/)) และ บนเครื่องปกติไฟล์ต้องมีลายเซ็นที่ Microsoft ยอมรับด้วย (`DSE`) เครื่อง Lab ของเราเปิด Test Mode ไว้เลยโหลด `HEVD` ได้

# DriverEntry

พอ `Kernel` map ไฟล์เข้ามา ทำ relocation และ เติม `IAT` เสร็จ (งานเดียวกับที่ `Loader` ทำในฝั่ง User) มันจะสร้าง **`_DRIVER_OBJECT`** เปล่า ๆ ให้ 1 ตัว แล้วเรียก Entry Point ของ `Driver` ซึ่งมีชื่อตามธรรมเนียมว่า `DriverEntry`

งานของ `DriverEntry` มี 3 อย่าง นี่คือของ `HEVD` แบบย่อ

```c title="DriverEntry ของ HEVD (ย่อ)"
NTSTATUS DriverEntry(PDRIVER_OBJECT DriverObject, PUNICODE_STRING RegistryPath) {
    // [1] สร้าง Device
    IoCreateDevice(DriverObject, 0, L"\\Device\\HackSysExtremeVulnerableDriver",
                   FILE_DEVICE_UNKNOWN, FILE_DEVICE_SECURE_OPEN, FALSE, &DeviceObject);

    // [2] บอกว่า function ไหนรับคำขอประเภทไหน
    for (i = 0; i <= IRP_MJ_MAXIMUM_FUNCTION; i++)
        DriverObject->MajorFunction[i] = IrpNotImplementedHandler;
    DriverObject->MajorFunction[IRP_MJ_CREATE]         = IrpCreateCloseHandler;
    DriverObject->MajorFunction[IRP_MJ_CLOSE]          = IrpCreateCloseHandler;
    DriverObject->MajorFunction[IRP_MJ_DEVICE_CONTROL] = IrpDeviceIoCtlHandler;
    DriverObject->DriverUnload                         = DriverUnloadHandler;

    // [3] สร้างทางลัดให้ฝั่ง User เปิดได้
    IoCreateSymbolicLink(L"\\DosDevices\\HackSysExtremeVulnerableDriver",
                         L"\\Device\\HackSysExtremeVulnerableDriver");
    return STATUS_SUCCESS;
}
```

`[3]` คือ `SymbolicLink` ใน `\GLOBAL??` ที่เราไปเจอมาในบท [Object Manager และ Handle](/pwnbook/windows/internals/object-manager-and-handles/) ส่วน `[1]` และ `[2]` เราไปดูผลของมันใน memory กันครับ

# Driver Object และ Device Object

```text title="WinDbg" {3,10,11,12}
lkd> !devobj ffffc00e1376eab0
Device object (ffffc00e1376eab0) is for:
 HackSysExtremeVulnerableDriver \Driver\HEVD DriverObject ffffc00e13b19e30
Current Irp 00000000 RefCount 1 Type 00000022 Flags 00000050
SecurityDescriptor ffffac0a48b93ba0 DevExt 00000000 DevObjExt ffffc00e1376ec00
ExtensionFlags (0x00000800)  DOE_DEFAULT_SD_PRESENT
Characteristics (0x00000100)  FILE_DEVICE_SECURE_OPEN

lkd> dt nt!_DRIVER_OBJECT ffffc00e13b19e30 DriverStart DriverSize DriverName DriverInit DriverUnload DeviceObject
   +0x008 DeviceObject : 0xffffc00e`1376eab0 _DEVICE_OBJECT
   +0x018 DriverStart  : 0xfffff801`24400000 Void
   +0x020 DriverSize   : 0x8c000
   +0x038 DriverName   : _UNICODE_STRING "\Driver\HEVD"
   +0x058 DriverInit   : 0xfffff801`2448a134     long  HEVD!GsDriverEntry+0
   +0x068 DriverUnload : 0xfffff801`24485000     void  HEVD!DriverUnloadHandler+0
```

| Object | มีกี่ตัว | คืออะไร |
|:---|:---|:---|
| **`_DRIVER_OBJECT`** | 1 ตัวต่อ `Driver` | ตัวแทนของ **โค้ด**: base (`DriverStart`), ขนาด และ ตาราง function |
| **`_DEVICE_OBJECT`** | กี่ตัวก็ได้ | ตัวแทนของ **ปลายทาง** ที่เปิดได้ `Driver` ตัวเดียวอาจสร้างหลาย device |

สังเกต `DriverInit` = `DriverStart + 0x8a134` ครับ ตรงกับ `AddressOfEntryPoint = 0x8a134` ที่ `pe.exe` อ่านได้จากไฟล์ และ `DriverSize` = `0x8c000` ก็คือ `SizeOfImage`

`DriverStart` คือ **base ของ `Driver` ใน `Kernel`** ซึ่งเป็นสิ่งที่ `EnumDeviceDrivers` คืนให้เราในบท [Kernel Address Leaks](/pwnbook/windows/kernel-data-only/kernel-address-leaks/)

## MajorFunction

ตารางที่ `DriverEntry` เติมไว้อยู่ที่ `_DRIVER_OBJECT + 0x70` มี 28 ช่อง

```text title="WinDbg" {2,4,16}
lkd> dps ffffc00e13b19e30+70 L1c
ffffc00e`13b19ea0  fffff801`24485058 HEVD!IrpCreateCloseHandler
ffffc00e`13b19ea8  fffff801`2448574c HEVD!IrpNotImplementedHandler
ffffc00e`13b19eb0  fffff801`24485058 HEVD!IrpCreateCloseHandler
ffffc00e`13b19eb8  fffff801`2448574c HEVD!IrpNotImplementedHandler
ffffc00e`13b19ec0  fffff801`2448574c HEVD!IrpNotImplementedHandler
ffffc00e`13b19ec8  fffff801`2448574c HEVD!IrpNotImplementedHandler
ffffc00e`13b19ed0  fffff801`2448574c HEVD!IrpNotImplementedHandler
ffffc00e`13b19ed8  fffff801`2448574c HEVD!IrpNotImplementedHandler
ffffc00e`13b19ee0  fffff801`2448574c HEVD!IrpNotImplementedHandler
ffffc00e`13b19ee8  fffff801`2448574c HEVD!IrpNotImplementedHandler
ffffc00e`13b19ef0  fffff801`2448574c HEVD!IrpNotImplementedHandler
ffffc00e`13b19ef8  fffff801`2448574c HEVD!IrpNotImplementedHandler
ffffc00e`13b19f00  fffff801`2448574c HEVD!IrpNotImplementedHandler
ffffc00e`13b19f08  fffff801`2448574c HEVD!IrpNotImplementedHandler
ffffc00e`13b19f10  fffff801`24485078 HEVD!IrpDeviceIoCtlHandler
ffffc00e`13b19f18  fffff801`2448574c HEVD!IrpNotImplementedHandler
...
```

| ช่อง | ชื่อ | ฝั่ง User เรียก | `HEVD` |
|:---|:---|:---|:---|
| `0x00` | `IRP_MJ_CREATE` | `CreateFile` | `IrpCreateCloseHandler` |
| `0x02` | `IRP_MJ_CLOSE` | `CloseHandle` | `IrpCreateCloseHandler` |
| `0x03` | `IRP_MJ_READ` | `ReadFile` | ไม่รองรับ |
| `0x04` | `IRP_MJ_WRITE` | `WriteFile` | ไม่รองรับ |
| **`0x0e`** | **`IRP_MJ_DEVICE_CONTROL`** | `DeviceIoControl` | **`IrpDeviceIoCtlHandler`** |

ตรงกับ loop ใน `DriverEntry` เป๊ะ ^^

> [!TIP]
> เวลาเจอ `Driver` ที่ไม่มี source ตารางนี้คือ **แผนที่ attack surface** ครับ ช่องไหนที่ไม่ได้ชี้ไปที่ function "ไม่รองรับ" คือทางเข้า และ ช่อง `0x0e` คือที่ที่บัคส่วนใหญ่อยู่ ใน `WinDbg` ใช้ `!drvobj <ชื่อ> 2` ดูได้เลย

# IRP

ทุกคำขอ I/O ถูกห่อเป็น struct ที่ชื่อ **`_IRP`** (I/O Request Packet) ซึ่ง `I/O Manager` สร้างขึ้นมาใน pool แล้วส่งให้ function ใน `MajorFunction`

```c
NTSTATUS Handler(PDEVICE_OBJECT DeviceObject, PIRP Irp);   // หน้าตาของ handler ทุกตัว
```

`_IRP` มี 2 ส่วนครับ **ส่วนหัว** ขนาด `0xd0` byte และ ต่อท้ายด้วย array ของ **`_IO_STACK_LOCATION`** (ตัวละ `0x48` byte)

```text title="WinDbg"
lkd> dt nt!_IRP ...
   +0x008 MdlAddress     : Ptr64 _MDL
   +0x018 AssociatedIrp  :
      +0x000 SystemBuffer   : Ptr64 Void
   +0x030 IoStatus       : _IO_STATUS_BLOCK
   +0x040 RequestorMode  : Char
   +0x042 StackCount     : Char
   +0x070 UserBuffer     : Ptr64 Void
   +0x078 Tail           :
      +0x000 Overlay        :
         +0x040 CurrentStackLocation : Ptr64 _IO_STACK_LOCATION

lkd> dt nt!_IO_STACK_LOCATION ...
   +0x000 MajorFunction               : UChar
   +0x008 Parameters                  :
      +0x000 DeviceIoControl             :
         +0x000 OutputBufferLength          : Uint4B
         +0x008 InputBufferLength           : Uint4B
         +0x010 IoControlCode               : Uint4B
         +0x018 Type3InputBuffer            : Ptr64 Void
   +0x028 DeviceObject                : Ptr64 _DEVICE_OBJECT
   +0x030 FileObject                  : Ptr64 _FILE_OBJECT
```

| Field | คืออะไร |
|:---|:---|
| `AssociatedIrp.SystemBuffer` (`+0x18`) | buffer ที่ `Kernel` copy ให้ (ถ้าใช้ `METHOD_BUFFERED`) |
| `IoStatus` (`+0x30`) | ผลลัพธ์: `Status` และ `Information` (จำนวน byte ที่ส่งกลับ) |
| `RequestorMode` (`+0x40`) | คำขอมาจาก `UserMode` หรือ `KernelMode` |
| `UserBuffer` (`+0x70`) | pointer ของ output buffer ฝั่ง User **ตรง ๆ** |
| `CurrentStackLocation` (`+0xb8`) | ชี้ไปที่ `_IO_STACK_LOCATION` ของ `Driver` ตัวที่กำลังทำงาน |
| `Parameters.DeviceIoControl` | parameter ของ `DeviceIoControl`: ขนาด input, ขนาด output, **รหัส `IOCTL`** และ pointer ของ input |

> 🤔 "ทำไมต้องแยก parameter ไปไว้ใน `_IO_STACK_LOCATION` ?"

เพราะคำขอ 1 อันอาจเดินผ่าน `Driver` หลายตัวที่ซ้อนกันเป็นชั้น (เช่น filter ของ antivirus → filesystem → disk) แต่ละชั้นได้ `_IO_STACK_LOCATION` ของตัวเอง 1 ตัวใน `IRP` เดียวกัน `HEVD` มีชั้นเดียว (`StackSize = 1`) เลยมีตัวเดียว

## ดูของจริงใน HEVD

offset พวกนี้ไม่ใช่แค่ทฤษฎีครับ ไปดูใน assembly ของ `HEVD` เลย (`rcx` = `DeviceObject`, `rdx` = `Irp`)

```asm title="HEVD!IrpDeviceIoCtlHandler" {8,10,13,14,15}
00000001`40085078 488bc4          mov     rax,rsp
00000001`4008507b 48895808        mov     qword ptr [rax+8],rbx
00000001`4008507f 48896810        mov     qword ptr [rax+10h],rbp
00000001`40085083 48897018        mov     qword ptr [rax+18h],rsi
00000001`40085087 48897820        mov     qword ptr [rax+20h],rdi
00000001`4008508b 4156            push    r14
00000001`4008508d 4883ec20        sub     rsp,20h
00000001`40085091 4c8bb2b8000000  mov     r14,qword ptr [rdx+0B8h]
00000001`40085098 488bea          mov     rbp,rdx
00000001`4008509b bebb0000c0      mov     esi,0C00000BBh
00000001`400850a0 4d85f6          test    r14,r14
00000001`400850a3 0f8472060000    je      HEVD!IrpDeviceIoCtlHandler+0x6a3
00000001`400850a9 458b4e18        mov     r9d,dword ptr [r14+18h]
00000001`400850ad b83b202200      mov     eax,22203Bh
00000001`400850b2 443bc8          cmp     r9d,eax
...
00000001`400850d8 81e903202200    sub     ecx,222003h
00000001`400850de 0f844b010000    je      HEVD!IrpDeviceIoCtlHandler+0x1b7
```

| คำสั่ง | ความหมาย |
|:---|:---|
| `mov r14, [rdx+0B8h]` | `IrpSp = Irp->Tail.Overlay.CurrentStackLocation` |
| `mov esi, 0C00000BBh` | ค่าเริ่มต้นของผลลัพธ์ = `STATUS_NOT_SUPPORTED` |
| `mov r9d, [r14+18h]` | `IoControlCode` (`0x8 + 0x10`) |
| `cmp r9d, 22203Bh` ... `sub ecx, 222003h` | `switch (IoControlCode)` ที่ compiler แปลงเป็นการเทียบทีละช่วง |

แล้ว handler ของบัคแต่ละตัวก็หยิบ buffer ของเราออกมา

```asm title="HEVD!BufferOverflowStackIoctlHandler" {2,4,6}
00000001`40086594 4883ec28        sub     rsp,28h
00000001`40086598 488b4a20        mov     rcx,qword ptr [rdx+20h]
00000001`4008659c b8010000c0      mov     eax,0C0000001h
00000001`400865a1 8b5210          mov     edx,dword ptr [rdx+10h]
00000001`400865a4 4885c9          test    rcx,rcx
00000001`400865a9 e806000000      call    HEVD!TriggerBufferOverflowStack
```

(ตรงนี้ `rdx` คือ `IrpSp`) `[rdx+20h]` คือ `Type3InputBuffer` และ `[rdx+10h]` คือ `InputBufferLength` 2 ค่านี้ถูกส่งต่อให้ `TriggerBufferOverflowStack(UserBuffer, Size)` ซึ่งเป็น function ที่มีบัคในบท [HEVD Stack Buffer Overflow](/pwnbook/windows/kernel-stack-based/hevd-stack-buffer-overflow/)

**pointer และ ขนาดที่เราใส่ใน `DeviceIoControl` ไปถึง function ที่มีบัคโดยไม่มีใครแตะเลย** ทำไมถึงเป็นแบบนั้น คำตอบอยู่ในรหัส `IOCTL` ครับ

# รหัส IOCTL

`0x222003` ไม่ใช่เลขสุ่ม มันคือ 4 field ที่อัดอยู่ใน 32 bit

```c
#define CTL_CODE(DeviceType, Function, Method, Access) \
    ((DeviceType) << 16 | (Access) << 14 | (Function) << 2 | (Method))
```

| bit | Field | ความหมาย |
|:---|:---|:---|
| 31-16 | `DeviceType` | ประเภทอุปกรณ์ (`0x22` = `FILE_DEVICE_UNKNOWN` ที่ `Driver` ทั่วไปใช้) |
| 15-14 | `Access` | ต้องเปิด handle ด้วยสิทธิ์อะไรถึงจะส่งรหัสนี้ได้ |
| 13-2 | `Function` | เลขคำสั่ง (ของที่ `Driver` นิยามเองเริ่มที่ `0x800`) |
| 1-0 | **`Method`** | **วิธีส่ง buffer** |

`ioc.c` แตกรหัสออกมาให้ดู

```c title="ioc.c"
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>

// CTL_CODE(DeviceType, Function, Method, Access) =
//   (DeviceType << 16) | (Access << 14) | (Function << 2) | Method
const char *method[] = { "METHOD_BUFFERED", "METHOD_IN_DIRECT", "METHOD_OUT_DIRECT", "METHOD_NEITHER" };
const char *access[] = { "FILE_ANY_ACCESS", "FILE_READ_ACCESS", "FILE_WRITE_ACCESS", "READ | WRITE" };

int main(int argc, char **argv) {
    int i;
    printf("%-10s  %-10s  %-8s  %-18s  %s\n", "IOCTL", "DeviceType", "Function", "Method", "Access");
    for (i = 1; i < argc; i++) {
        DWORD c = strtoul(argv[i], NULL, 16);
        printf("%#-10lx  %#-10lx  %#-8lx  %-18s  %s\n", c, c >> 16, (c >> 2) & 0xfff, method[c & 3], access[(c >> 14) & 3]);
    }
    return 0;
}
```

![ioc](/images/pwnbook/windows/internals/io-manager-and-drivers/ioc.png "รหัส IOCTL ของ HEVD 4 ตัว และ ของ Windows เอง 2 ตัว")

```text title="ioc.exe 222003 22200B 22203F 22204B 2D1400 70000"
IOCTL       DeviceType  Function  Method              Access
0x222003    0x22        0x800     METHOD_NEITHER      FILE_ANY_ACCESS
0x22200b    0x22        0x802     METHOD_NEITHER      FILE_ANY_ACCESS
0x22203f    0x22        0x80f     METHOD_NEITHER      FILE_ANY_ACCESS
0x22204b    0x22        0x812     METHOD_NEITHER      FILE_ANY_ACCESS
0x2d1400    0x2d        0x500     METHOD_BUFFERED     FILE_ANY_ACCESS
0x70000     0x7         0         METHOD_BUFFERED     FILE_ANY_ACCESS
```

รหัสของ `HEVD` ทุกตัวเรียงกันทีละ 4 (`Function` เพิ่มทีละ 1) และ ทุกตัวลงท้ายด้วย `3` = **`METHOD_NEITHER`** ส่วน 2 ตัวล่างเป็นของ Windows เอง (`IOCTL_STORAGE_QUERY_PROPERTY` และ `IOCTL_DISK_GET_DRIVE_GEOMETRY`) ซึ่งใช้ `METHOD_BUFFERED`

## Method: buffer ไปถึง Driver ยังไง

นี่คือ 2 bit ที่สำคัญที่สุดสำหรับคนหาบัคครับ

| `Method` | Input | Output | ใครตรวจ pointer |
|:---|:---|:---|:---|
| `0` `METHOD_BUFFERED` | `I/O Manager` **copy** เข้ามาไว้ใน pool → `SystemBuffer` | `Driver` เขียนลง `SystemBuffer` แล้ว `I/O Manager` copy กลับให้ | `I/O Manager` |
| `1` `METHOD_IN_DIRECT` / `2` `METHOD_OUT_DIRECT` | copy เหมือนข้างบน | lock page ของ User ไว้ แล้วให้ `Driver` เข้าถึงผ่าน `MDL` | `I/O Manager` |
| **`3` `METHOD_NEITHER`** | **pointer ของ User ดิบ ๆ** → `Type3InputBuffer` | **pointer ของ User ดิบ ๆ** → `Irp->UserBuffer` | **`Driver` ต้องทำเองทั้งหมด** |

```flow title="METHOD_BUFFERED"
User | `DeviceIoControl(h, code, in, in_len, out, out_len)` |
I/O Manager | จอง pool แล้ว copy `in` เข้าไป | ขนาด `max(in_len, out_len)`
Driver | อ่าน และ เขียนที่ `Irp->AssociatedIrp.SystemBuffer` | ไม่เคยแตะ memory ของ User
+ I/O Manager | copy `IoStatus.Information` byte กลับไปที่ `out` |
```

```flow title="METHOD_NEITHER (ที่ HEVD ใช้)"
User | `DeviceIoControl(h, code, in, in_len, out, out_len)` |
I/O Manager | แค่ใส่ pointer ลงใน `IRP` | ไม่ตรวจ ไม่ copy
! Driver | ได้ `Type3InputBuffer = in` และ `UserBuffer = out` | ต้อง `ProbeFor...` และ `__try` เอง
```

`METHOD_NEITHER` เร็วที่สุดเพราะไม่มีการ copy แต่โยนภาระทั้งหมดให้คนเขียน `Driver` ซึ่งต้องทำตามกติกาที่เราดูกันในบท [System Call](/pwnbook/windows/internals/system-calls/) ให้ครบทุกข้อ ลืมข้อเดียวก็เป็นช่องโหว่

> [!IMPORTANT] METHOD_BUFFERED ก็มีบัคประจำตัว
> ถึง `I/O Manager` จะดูแล pointer ให้ แต่ `SystemBuffer` มีขนาดแค่ `max(in_len, out_len)` ที่ **เราเป็นคนกำหนด** ถ้า `Driver` สมมติเอาเองว่า buffer ใหญ่พอ (เช่น cast เป็น struct แล้วอ่าน field ที่อยู่เลยขนาดจริง) ก็กลายเป็นอ่านเขียนเกินใน pool และ ถ้า `Driver` ตั้ง `Information` ไว้มากกว่าที่เขียนจริง ข้อมูลเก่าใน pool ก็หลุดกลับไปหา User ได้

## Access

2 bit ของ `Access` บอกว่าต้องเปิด handle ด้วยสิทธิ์อะไรถึงจะใช้รหัสนี้ได้ `I/O Manager` เทียบกับ `GrantedAccess` ของ handle ให้

ของ `HEVD` เป็น `FILE_ANY_ACCESS` ทุกตัว แปลว่า **เปิด handle ได้ด้วยสิทธิ์อะไรก็ส่งได้**

# ทางเดินทั้งหมด

เอาทุกบทในชุดนี้มาต่อกันครับ

```flow title="DeviceIoControl(h, 0x222003, buf, size, ...)"
KERNELBASE!DeviceIoControl | เรียก `ntdll!NtDeviceIoControlFile` | stub ใส่เลข `0x7` แล้ว `syscall`
nt!KiSystemCall64 | สลับ Stack, สร้าง Trap Frame, เปิด `SSDT` ช่องที่ 7 | บท System Call
nt!NtDeviceIoControlFile | แปลง handle เป็น `_FILE_OBJECT` ผ่าน Handle Table | บท Object Manager
I/O Manager | เทียบ `Access` ของรหัสกับ `GrantedAccess` | ตรวจสิทธิ์
I/O Manager | สร้าง `_IRP` และ จัดการ buffer ตาม `Method` |
* nt!IofCallDriver | เรียก `DriverObject->MajorFunction[0x0e](DeviceObject, Irp)` |
HEVD!IrpDeviceIoCtlHandler | อ่าน `IoControlCode` แล้ว `switch` |
! handler ของบัค | ส่ง `Type3InputBuffer` และ `InputBufferLength` ต่อ | `BufferOverflowStackIoctlHandler`
+ nt!IofCompleteRequest | `Driver` ใส่ผลลัพธ์ใน `IoStatus` แล้วคืน `IRP` | ค่า `Status` กลายเป็นค่าที่ System Call คืน
```

ผมมีหลักฐานของทางเดินนี้จากของจริงด้วยครับ ตอนทำบท [Pool Overflow](/pwnbook/windows/kernel-data-only/hevd-pool-overflow/) ผมทำเครื่องจอฟ้าระหว่างที่ `HEVD` กำลังทำงานอยู่ Call Stack ใน crash dump เลยเก็บทุกขั้นไว้ให้ดู (อ่านจากล่างขึ้นบน)

```text title="WinDbg (minidump)" {2,3,4,5,6,7,8,9}
Child-SP          RetAddr           Call Site
ffff828e`33b97078 fffff800`68df6e55 HEVD!memcpy+0xa5
ffff828e`33b97080 fffff800`68df6cde HEVD!TriggerMemoryDisclosureNonPagedPool+0x171
ffff828e`33b970c0 fffff800`68df556b HEVD!MemoryDisclosureNonPagedPoolIoctlHandler+0x1a
ffff828e`33b970f0 fffff800`4ca4f8f5 HEVD!IrpDeviceIoCtlHandler+0x4f3
ffff828e`33b97120 fffff800`4ceb9aae nt!IofCallDriver+0x55
ffff828e`33b97160 fffff800`4ceaa18d nt!IopSynchronousServiceTail+0x33e
ffff828e`33b97200 fffff800`4ceaa246 nt!IopXxxControlFile+0xc7d
ffff828e`33b97340 fffff800`4cc59be5 nt!NtDeviceIoControlFile+0x56
ffff828e`33b973b0 00007ff9`4eb20464 nt!KiSystemServiceCopyEnd+0x25
```

ขั้นสุดท้ายเห็นได้ใน handler ที่ง่ายที่สุดของ `HEVD`

```asm title="HEVD!IrpCreateCloseHandler" {2,4,6,7}
00000001`40085058 4883ec28        sub     rsp,28h
00000001`4008505c 4883623800      and     qword ptr [rdx+38h],0
00000001`40085061 488bca          mov     rcx,rdx
00000001`40085064 83623000        and     dword ptr [rdx+30h],0
00000001`40085068 33d2            xor     edx,edx
00000001`4008506a ff15a0cff7ff    call    qword ptr [HEVD!_imp_IofCompleteRequest]
00000001`40085070 33c0            xor     eax,eax
00000001`40085072 4883c428        add     rsp,28h
00000001`40085076 c3              ret
```

```c
Irp->IoStatus.Information = 0;              // [rdx+38h]
Irp->IoStatus.Status = STATUS_SUCCESS;      // [rdx+30h]
IoCompleteRequest(Irp, IO_NO_INCREMENT);
return STATUS_SUCCESS;
```

handler นี้ตอบ "สำเร็จ" กับทุกคนที่มา `CreateFile` โดยไม่ถามอะไรเลยครับ

# ใครเปิด Device ได้

บัคใน `Driver` จะอันตรายแค่ไหนขึ้นกับว่า **ใครเปิด device ได้** `_DEVICE_OBJECT` มี `Security Descriptor` เหมือน object อื่น ๆ และ `HEVD` สร้าง device ด้วย `IoCreateDevice` แบบไม่ได้กำหนดอะไรเป็นพิเศษ (ในผลของ `!devobj` เห็น flag `DOE_DEFAULT_SD_PRESENT`)

ผมรัน `obj.exe` จากบท Object Manager ด้วย user `student` (Integrity Medium, 2 privilege)

```text title="obj.exe (student)" {6,7}
pid     = 4520
event   = 00000000000000C8 (PwnEvent)
event2  = 00000000000000CC (duplicate)
process = 00000000000000D0
token   = 00000000000000D4
file    = FFFFFFFFFFFFFFFF
device  = 00000000000000D8
```

`file` ได้ `INVALID_HANDLE_VALUE` เพราะ `student` ไม่มีสิทธิ์เขียนใน `C:\pwn\in` แต่ **`device` เปิดได้**

เพราะฉะนั้นแล้ว user ที่ไม่มีสิทธิ์อะไรเลยส่ง `IOCTL` ทุกตัวไปหา `HEVD` ได้ และ นี่คือสิ่งที่ทำให้บัคใน `Driver` กลายเป็น **Local Privilege Escalation**: จาก user ธรรมดาไปเป็น `SYSTEM`

`Driver` ที่เขียนอย่างระวังจะใช้ `IoCreateDeviceSecure` กำหนด `DACL` ให้เฉพาะ `SYSTEM` และ `Administrators` เปิดได้ครับ

# checklist เวลาเจอ Driver ตัวใหม่

เอาทั้งบทมาสรุปเป็นขั้นตอนที่ใช้ได้จริง

| ขั้น | ดูอะไร | เครื่องมือ |
|:---|:---|:---|
| 1 | `Driver` สร้าง device ชื่ออะไร และ มี `SymbolicLink` ใน `\GLOBAL??` ไหม | WinObj, หา string `\Device\` และ `\DosDevices\` ในไฟล์ |
| 2 | ใครเปิด device ได้ | ลอง `CreateFile` จาก user ธรรมดา, ดูว่าใช้ `IoCreateDevice` หรือ `IoCreateDeviceSecure` |
| 3 | `MajorFunction` ช่องไหนมี handler | `!drvobj <ชื่อ> 2` หรือ ดูใน `DriverEntry` |
| 4 | handler ของ `IRP_MJ_DEVICE_CONTROL` รองรับรหัสอะไรบ้าง | reverse `switch` (มองหา `[IrpSp+18h]`) |
| 5 | แต่ละรหัสใช้ `Method` อะไร | 2 bit ล่างของรหัส |
| 6 | ถ้า `METHOD_NEITHER`: มี `ProbeForRead` / `ProbeForWrite` ไหม อ่าน memory ของ User กี่รอบ | บัคแบบ Arbitrary Write, Double Fetch |
| 7 | ถ้า `METHOD_BUFFERED`: เช็ค `InputBufferLength` / `OutputBufferLength` ก่อนใช้ `SystemBuffer` ไหม | บัคแบบ Pool Overflow, Memory Disclosure |
| 8 | ขนาด หรือ index ที่มาจาก buffer ของเรา ถูกตรวจก่อนใช้ไหม | บัคทุกแบบที่เราเรียนมา |

`HEVD` ตั้งใจทำผิดทุกข้อให้เราฝึกครับ แต่ `Driver` จริงจากผู้ผลิต hardware, โปรแกรม anti-cheat หรือ เครื่องมือ overclock ก็ทำผิดข้อ 2, 6 และ 7 กันเป็นประจำ และ เพราะ `Driver` พวกนั้นมีลายเซ็นถูกต้อง คนโจมตีเลยพกมันไปติดตั้งบนเครื่องเหยื่อเองได้ ท่านี้มีชื่อว่า **`BYOVD`** (Bring Your Own Vulnerable Driver)

# สรุป

- `Driver` คือไฟล์ `PE` (`Subsystem = 1`) ที่ import จาก `ntoskrnl.exe` และ ถูกโหลดเป็น service
- `DriverEntry` สร้าง `_DEVICE_OBJECT`, เติมตาราง `MajorFunction` ใน `_DRIVER_OBJECT` และ สร้าง `SymbolicLink`
- คำขอ I/O ทุกอันเป็น `_IRP` parameter ของ `DeviceIoControl` อยู่ใน `_IO_STACK_LOCATION` ที่ `Irp+0xb8` ชี้ไป
- รหัส `IOCTL` ประกอบด้วย `DeviceType`, `Access`, `Function` และ `Method` โดย 2 bit ล่างบอกว่า buffer ถูกส่งแบบไหน
- `METHOD_NEITHER` ส่ง pointer ของ User ให้ `Driver` ดิบ ๆ ถ้า `Driver` ไม่ตรวจเองก็เป็นช่องโหว่ และ ถ้า user ธรรมดาเปิด device ได้ บัคนั้นก็คือ Privilege Escalation

จบชุด Windows Internals แล้วครับ ถ้าย้อนกลับไปอ่าน exploit ของ `HEVD` บทไหนก็ได้ตอนนี้ ทุกบรรทัดตั้งแต่ `CreateFileA` จนถึง Token ที่ถูกเปลี่ยน น่าจะมีที่มาที่ไปครบหมดแล้ว ^^

# อ้างอิง

- *Windows Internals, 7th Edition, Part 1* บทที่ 6 I/O System
- [Defining I/O Control Codes](https://learn.microsoft.com/en-us/windows-hardware/drivers/kernel/defining-i-o-control-codes) และ [Buffer Descriptions for I/O Control Codes](https://learn.microsoft.com/en-us/windows-hardware/drivers/kernel/buffer-descriptions-for-i-o-control-codes) ใน Microsoft Learn
- [Controlling Device Access](https://learn.microsoft.com/en-us/windows-hardware/drivers/kernel/controlling-device-access) ใน Microsoft Learn
- [HackSys Extreme Vulnerable Driver](https://github.com/hacksysteam/HackSysExtremeVulnerableDriver) ของ HackSys Team (source ของ `DriverEntry` และ handler)
- [LOLDrivers](https://www.loldrivers.io/) รายชื่อ `Driver` ที่มีช่องโหว่ และ ถูกนำไปใช้จริง

ประมาณนี้ครับ!
