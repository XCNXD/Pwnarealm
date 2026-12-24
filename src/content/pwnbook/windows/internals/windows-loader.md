---
title: Windows Loader
order: 30
draft: true
description: ตั้งแต่ดับเบิลคลิกจนถึงบรรทัดแรกของ main เกิดอะไรขึ้นบ้าง ตาม Loader ใน ntdll ไปดู TLS Callback, PEB->Ldr, การหา function เอง และ ลำดับการหา DLL ที่นำไปสู่ DLL Hijacking
cover: /images/pwnbook/windows/internals/windows-loader/ldr.png
downloads:
  - name: win-internals.zip
    url: /downloads/pwnbook/windows/win-internals.zip
author:
  name: Vicxyle
  url: https://github.com/accuratelyzVicxyle
---

# บทนำ

บทที่แล้วเราอ่านไฟล์ `PE` กันเองไปแล้วครับ แต่ไฟล์บน disk ยังไม่ใช่ Process มีใครบางคนต้อง

- เอา section ต่าง ๆ มาวางใน memory
- โหลด `DLL` ที่ต้องการให้ครบ (และ `DLL` ที่ `DLL` พวกนั้นต้องการ ...)
- เติม `IAT`, ทำ relocation, สุ่ม Stack Cookie
- เรียกโค้ดเริ่มต้นของ `DLL` ทุกตัว แล้วค่อยกระโดดไป Entry Point

คนนั้นคือ **`Loader`** ครับ และ ที่น่าสนใจคือมัน **ไม่ได้อยู่ใน `Kernel`** มันคือกลุ่ม function ชื่อ `Ldr...` ใน `ntdll.dll` ซึ่งรันใน User Mode ของ Process เราเอง

เพราะฉะนั้นแล้วข้อมูลทุกอย่างที่ `Loader` จดไว้ เราอ่านได้หมด และ นั่นคือสิ่งที่ shellcode ใช้หา `kernel32.dll` ครับ

----
# ก่อนถึง main

โปรแกรมตัวอย่างของบทนี้คือ `ldr.c` มี 4 ส่วน เดี๋ยวเราไล่ดูทีละส่วน

```c title="ldr.c" collapse={6-23}
#include <windows.h>
#include <stdio.h>
#include <string.h>
#include <intrin.h>

typedef struct { USHORT Length, MaximumLength; PWSTR Buffer; } USTR;
typedef struct {
    LIST_ENTRY InLoadOrderLinks;            // +0x00
    LIST_ENTRY InMemoryOrderLinks;          // +0x10
    LIST_ENTRY InInitializationOrderLinks;  // +0x20
    PVOID DllBase;                          // +0x30
    PVOID EntryPoint;                       // +0x38
    ULONG SizeOfImage;                      // +0x40
    USTR FullDllName;                       // +0x48
    USTR BaseDllName;                       // +0x58
} LDR_ENTRY;
typedef struct {
    ULONG Length; BOOLEAN Initialized; HANDLE SsHandle;
    LIST_ENTRY InLoadOrderModuleList;            // +0x10
    LIST_ENTRY InMemoryOrderModuleList;          // +0x20
    LIST_ENTRY InInitializationOrderModuleList;  // +0x30
} LDR_DATA;

// TLS callback: Loader เรียกก่อน Entry Point
void NTAPI tls_callback(PVOID dll, DWORD reason, PVOID reserved) {
    DWORD n;
    if (reason == DLL_PROCESS_ATTACH)
        WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), "[0] TLS callback runs before main\n", 34, &n, NULL);
}
#pragma comment(linker, "/INCLUDE:_tls_used")
#pragma comment(linker, "/INCLUDE:tls_entry")
#pragma const_seg(".CRT$XLB")
EXTERN_C const PIMAGE_TLS_CALLBACK tls_entry = tls_callback;
#pragma const_seg()

// GetProcAddress ที่เขียนเอง
void *my_GetProcAddress(char *base, const char *name) {
    IMAGE_NT_HEADERS *nt = (IMAGE_NT_HEADERS *)(base + ((IMAGE_DOS_HEADER *)base)->e_lfanew);
    IMAGE_DATA_DIRECTORY *dir = &nt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_EXPORT];
    IMAGE_EXPORT_DIRECTORY *e = (IMAGE_EXPORT_DIRECTORY *)(base + dir->VirtualAddress);
    DWORD *names = (DWORD *)(base + e->AddressOfNames), *funcs = (DWORD *)(base + e->AddressOfFunctions);
    WORD *ords = (WORD *)(base + e->AddressOfNameOrdinals);
    DWORD i, rva;
    for (i = 0; i < e->NumberOfNames; i++) {
        if (strcmp(base + names[i], name)) continue;
        rva = funcs[ords[i]];
        if (rva >= dir->VirtualAddress && rva < dir->VirtualAddress + dir->Size) {
            printf("      (forwarder \"%s\")\n", base + rva);     // ชี้ไปหา DLL อื่น
            return NULL;
        }
        return base + rva;
    }
    return NULL;
}

void load(const char *name) {
    char path[MAX_PATH] = "(failed)";
    HMODULE h = LoadLibraryA(name);
    if (h) GetModuleFileNameA(h, path, sizeof(path));
    printf("      LoadLibrary(\"%s\") -> %p %s\n", name, h, path);
}

int main(void) {
    char *peb = (char *)__readgsqword(0x60);
    LDR_DATA *ldr = *(LDR_DATA **)(peb + 0x18);
    LIST_ENTRY *head, *p;
    char *k32 = (char *)GetModuleHandleA("kernel32.dll");
    setvbuf(stdout, NULL, _IONBF, 0);

    printf("[1] PEB = %p   PEB->Ldr = %p\n", peb, ldr);
    printf("    InLoadOrderModuleList\n");
    head = &ldr->InLoadOrderModuleList;
    for (p = head->Flink; p != head; p = p->Flink) {
        LDR_ENTRY *e = CONTAINING_RECORD(p, LDR_ENTRY, InLoadOrderLinks);
        printf("      entry %p  DllBase %p  size %6lx  EntryPoint %p  %wZ\n", e, e->DllBase, e->SizeOfImage, e->EntryPoint, &e->BaseDllName);
    }
    printf("    InMemoryOrderModuleList        :");
    head = &ldr->InMemoryOrderModuleList;
    for (p = head->Flink; p != head; p = p->Flink)
        printf(" %wZ", &CONTAINING_RECORD(p, LDR_ENTRY, InMemoryOrderLinks)->BaseDllName);
    printf("\n    InInitializationOrderModuleList:");
    head = &ldr->InInitializationOrderModuleList;
    for (p = head->Flink; p != head; p = p->Flink)
        printf(" %wZ", &CONTAINING_RECORD(p, LDR_ENTRY, InInitializationOrderLinks)->BaseDllName);

    printf("\n[2] export table by hand\n");
    printf("      my_GetProcAddress(kernel32, \"WinExec\")   = %p\n", my_GetProcAddress(k32, "WinExec"));
    printf("      GetProcAddress   (kernel32, \"WinExec\")   = %p\n", GetProcAddress((HMODULE)k32, "WinExec"));
    printf("      my_GetProcAddress(kernel32, \"HeapAlloc\") = %p\n", my_GetProcAddress(k32, "HeapAlloc"));
    printf("      GetProcAddress   (kernel32, \"HeapAlloc\") = %p\n", GetProcAddress((HMODULE)k32, "HeapAlloc"));
    printf("      GetProcAddress   (ntdll, \"RtlAllocateHeap\") = %p\n", GetProcAddress(GetModuleHandleA("ntdll.dll"), "RtlAllocateHeap"));

    printf("[3] where does a DLL come from\n");
    load("a.dll");
    load("b.dll");
    load("ole32.dll");
    load("version.dll");
    load("api-ms-win-core-heap-l1-1-0.dll");
    return 0;
}
```

และ `DLL` ตัวจิ๋วที่บอกว่าตัวเองถูกโหลดมาจากไหน

```c title="hi.c"
#include <windows.h>
#include <stdio.h>

__declspec(dllexport) int hi(void) { return 1337; }

BOOL WINAPI DllMain(HINSTANCE dll, DWORD reason, LPVOID reserved) {
    char path[MAX_PATH];
    if (reason == DLL_PROCESS_ATTACH) {
        GetModuleFileNameA(dll, path, sizeof(path));
        printf("      [DllMain] hello from %s\n", path);
    }
    return TRUE;
}
```

```bash title="x64 Native Tools Command Prompt"
cl /Od /Zi ldr.c /Fe:ldr.exe /link /DEBUG
cl /LD hi.c /Fe:a.dll
```

![ldr](/images/pwnbook/windows/internals/windows-loader/ldr.png "ผลลัพธ์ทั้งหมดของ ldr.exe")

## thread แรกเริ่มที่ไหน

ตอนสร้าง Process `Kernel` ทำงานแค่ส่วนน้อยครับ

```flow title="CreateProcess ฝั่ง Kernel (NtCreateUserProcess)"
เปิดไฟล์ .exe | สร้าง `Section` จากไฟล์ | ตรวจว่าเป็น `PE` ที่ถูกต้อง
สร้าง _EPROCESS | สร้าง Address Space ใหม่ (`CR3` ใหม่) |
map 2 อย่างเข้าไป | ตัว `.exe` และ `ntdll.dll` | แค่ 2 ตัวนี้ `DLL` อื่นยังไม่มา
สร้าง PEB | ใส่ `ImageBaseAddress` และ parameter ต่าง ๆ |
สร้าง thread แรก | จอง Stack, สร้าง `TEB` | ตามบท Virtual Memory
+ ปล่อย thread ให้รัน | เริ่มที่ `ntdll!LdrInitializeThunk` | ไม่ใช่ Entry Point ของ `.exe`
```

ที่เหลือทั้งหมดเป็นงานของ `ntdll` ผมเปิด `ldr.exe` ใน `WinDbg` ซึ่งจะหยุดให้ที่ breakpoint แรกของระบบ แล้วดู Call Stack

```text title="WinDbg" {4,7}
0:000> k
Child-SP          RetAddr           Call Site
00000043`4a4ff090 00007ffe`10ef781f ntdll!LdrpDoDebuggerBreak+0x30
00000043`4a4ff0d0 00007ffe`10e98a48 ntdll!LdrpInitializeProcess+0x1c1f
00000043`4a4ff4a0 00007ffe`10ebe3ed ntdll!LdrpInitialize+0x16c
00000043`4a4ff520 00007ffe`10e9884e ntdll!LdrpInitializeInternal+0xed
00000043`4a4ff7a0 00000000`00000000 ntdll!LdrInitializeThunk+0xe
```

เรายังอยู่ **ข้างใน** `LdrpInitializeProcess` อยู่เลยครับ ไม่มี frame ของ `ldr.exe` สักอัน breakpoint ตัวแรกที่เราเห็นทุกครั้งที่เปิดโปรแกรมใน `WinDbg` ก็คือ `Loader` หยุดรอ debugger กลางทางนี่เอง

## LdrpInitializeProcess ทำอะไร

```flow title="งานของ Loader (ย่อ)"
เตรียมตัวเอง | สร้าง Process Heap, ตั้งค่า `PEB->Ldr` | Heap ตัวแรกเกิดตรงนี้
ใส่ .exe และ ntdll ลง list | สร้าง `_LDR_DATA_TABLE_ENTRY` 2 ตัวแรก |
โหลด dependency | อ่าน `Import Table` แล้วโหลด `DLL` ทีละตัว (ทำซ้ำกับตัวที่เพิ่งโหลด) | map ด้วย `Section`
แก้ไข image | relocation, เติม `IAT`, ตั้งสิทธิ์ของ section |
ตั้งค่า mitigation | สุ่ม Stack Cookie, เตรียมตารางของ `CFG` | จาก `Load Config`
* เรียก initializer | `DllMain` ของ `DLL` ทุกตัว และ `TLS Callback` | ตามลำดับ dependency
+ จบ | `RtlUserThreadStart` เรียก Entry Point ของ `.exe` | แล้ว `C Runtime` ถึงเรียก `main`
```

# TLS Callback: โค้ดที่รันก่อน main

บรรทัดแรกของผลลัพธ์ไม่ได้มาจาก `main` ครับ

```text title="ldr.exe"
[0] TLS callback runs before main
```

`PE` มี directory ช่องที่ 9 ชื่อ `TLS` ซึ่งนอกจากจะเก็บตัวแปรประจำ thread แล้ว ยังมี **array ของ function pointer** ที่ `Loader` ต้องเรียกตอน Process และ thread เกิด หรือ ตาย

ลองเอา `pe.exe` จากบทที่แล้วมาส่องดู

```text title="pe.exe ldr.exe" {2}
       [ 9] TLS          RVA = 68e00    size = 28
[TLS]    AddressOfCallBacks = 0x14005e380 : 0x140001000
```

และ นี่คือ Call Stack ตอน callback ถูกเรียก

```text title="WinDbg" {3,6,7}
0:000> k
Child-SP          RetAddr           Call Site
00000043`4a4fefb8 00007ffe`10ea17ea ldr!tls_callback
00000043`4a4fefc0 00007ffe`10e473c7 ntdll!ImageTlsCallbackCaller+0x1a
00000043`4a4feff0 00007ffe`10e4892d ntdll!LdrpCallInitRoutine+0x6b
00000043`4a4ff060 00007ffe`10ef7975 ntdll!LdrpCallTlsInitializers+0xc5
00000043`4a4ff0d0 00007ffe`10e98a48 ntdll!LdrpInitializeProcess+0x1d75
00000043`4a4ff4a0 00007ffe`10ebe3ed ntdll!LdrpInitialize+0x16c
00000043`4a4ff520 00007ffe`10e9884e ntdll!LdrpInitializeInternal+0xed
00000043`4a4ff7a0 00000000`00000000 ntdll!LdrInitializeThunk+0xe
```

ยังอยู่ใน `LdrpInitializeProcess` ตัวเดิม แค่ขยับจาก `+0x1c1f` มาเป็น `+0x1d75`

> [!WARNING]
> เวลา reverse โปรแกรม (โดยเฉพาะ malware หรือ โจทย์ CTF) ถ้าตั้ง breakpoint ที่ `main` หรือ Entry Point แล้วรู้สึกว่า "มีอะไรบางอย่างรันไปก่อนแล้ว" ให้เช็ค `TLS` directory ครับ โค้ด anti-debug ชอบมาซ่อนตรงนี้

ในโค้ดผมใช้ `WriteFile` แทน `printf` เพราะตอนนั้น `C Runtime` ยังไม่ได้เริ่มทำงานครับ `printf` ยังใช้ไม่ได้

# PEB->Ldr: สมุดจดของ Loader

ทุกครั้งที่โหลด module `Loader` จะสร้าง `_LDR_DATA_TABLE_ENTRY` 1 ตัว แล้วร้อยเข้า linked list ที่หัวอยู่ใน `_PEB_LDR_DATA` ซึ่ง `PEB+0x18` ชี้ไปหา

```text title="WinDbg" {5,6,7}
0:000> dt ntdll!_PEB_LDR_DATA poi(@$peb+18)
   +0x000 Length           : 0x58
   +0x004 Initialized      : 0x1 ''
   +0x008 SsHandle         : (null)
   +0x010 InLoadOrderModuleList : _LIST_ENTRY [ 0x00000156`388d40e0 - 0x00000156`388d4ef0 ]
   +0x020 InMemoryOrderModuleList : _LIST_ENTRY [ 0x00000156`388d40f0 - 0x00000156`388d4f00 ]
   +0x030 InInitializationOrderModuleList : _LIST_ENTRY [ 0x00000156`388d3f10 - 0x00000156`388d47e0 ]
```

มี **3 list** ที่ร้อย entry ชุดเดียวกัน แต่เรียงไม่เหมือนกัน

```text title="ldr.exe"
[1] PEB = 000000C9D1E0E000   PEB->Ldr = 00007FFE10F95140
    InLoadOrderModuleList
      entry 0000026C453824C0  DllBase 00007FF6AF770000  size  7a000  EntryPoint 00007FF6AF7719D4  ldr.exe
      entry 0000026C45382320  DllBase 00007FFE10E20000  size 204000  EntryPoint 0000000000000000  ntdll.dll
      entry 0000026C45387240  DllBase 00007FFE0FF70000  size  be000  EntryPoint 00007FFE0FF85020  KERNEL32.DLL
      entry 0000026C45387820  DllBase 00007FFE0E900000  size 371000  EntryPoint 00007FFE0E91B170  KERNELBASE.dll
    InMemoryOrderModuleList        : ldr.exe ntdll.dll KERNEL32.DLL KERNELBASE.dll
    InInitializationOrderModuleList: ntdll.dll KERNELBASE.dll KERNEL32.DLL
```

> [!NOTE]
> ในรูปด้านบนมี `apphelp.dll` เพิ่มมาเป็นตัวที่ 5 ครับ มันเป็น `DLL` ของระบบ Application Compatibility ที่ถูกโหลดมาตอนผมรันจากหน้าจอ desktop ส่วนผลลัพธ์แบบข้อความนี้ผมรันผ่าน SSH เลยไม่มี address ของ `PEB` และ Heap ก็ต่างกันเพราะเป็นคนละรอบ แต่ base ของ `DLL` ระบบเหมือนกันทุกรอบ (จนกว่าจะ reboot)

| List | เรียงตาม | สังเกต |
|:---|:---|:---|
| `InLoadOrderModuleList` | ลำดับที่โหลด | `.exe` มาก่อนเสมอ ตามด้วย `ntdll.dll` |
| `InMemoryOrderModuleList` | เหมือน load order (ใน Windows รุ่นนี้) | ตัวที่ shellcode นิยมใช้ |
| `InInitializationOrderModuleList` | ลำดับที่ `DllMain` ถูกเรียก | **ไม่มี `.exe`** และ `KERNELBASE` มาก่อน `KERNEL32` |

ข้อสุดท้ายสมเหตุสมผลครับ `KERNEL32` import function จาก `KERNELBASE` เพราะฉะนั้นแล้ว `KERNELBASE` ต้องพร้อมใช้งานก่อน

และ `ntdll.dll` มี `EntryPoint` เป็น `0` เพราะมันไม่มี `DllMain` มันคือตัวที่กำลังรัน `Loader` อยู่เอง

## _LDR_DATA_TABLE_ENTRY

```text title="WinDbg (entry ของ ntdll.dll)"
   +0x030 DllBase     : 0x00007ffe`10e20000 Void
   +0x038 EntryPoint  : (null)
   +0x040 SizeOfImage : 0x204000
   +0x048 FullDllName : _UNICODE_STRING "C:\Windows\SYSTEM32\ntdll.dll"
   +0x058 BaseDllName : _UNICODE_STRING "ntdll.dll"
   +0x068 Flags             : 0xa2c4
   +0x070 HashLinks         : _LIST_ENTRY [ 0x00007ffe`10f94ec0 - 0x00007ffe`10f94ec0 ]
   +0x098 DdagNode    : 0x00000156`388d4060 _LDR_DDAG_NODE
   +0x108 BaseNameHashValue : 0xf46857d4
   +0x10c LoadReason  : 0 ( LoadReasonStaticDependency )
```

| Field | คืออะไร |
|:---|:---|
| `DllBase` | base ของ module **นี่คือสิ่งที่ shellcode ต้องการ** |
| `EntryPoint` | `DllMain` (หรือ Entry Point ของ `.exe`) |
| `FullDllName` / `BaseDllName` | path เต็ม และ ชื่อไฟล์ เป็น `UNICODE_STRING` (2 byte ต่อตัวอักษร) |
| `HashLinks` / `BaseNameHashValue` | `Loader` เก็บ hash ของชื่อไว้ จะได้หา module จากชื่อเร็ว ๆ โดยไม่ต้องไล่ทั้ง list |
| `DdagNode` | node ในกราฟ dependency ใช้ตัดสินลำดับการ init และ การ unload |
| `LoadReason` | ถูกโหลดเพราะอะไร (`StaticDependency` = อยู่ใน `Import Table`, `DynamicLoad` = `LoadLibrary`) |

## เดิน list ด้วยมือ

กับดักที่คนพลาดบ่อยคือ **pointer ใน list ไม่ได้ชี้ไปที่ต้น entry** ครับ มันชี้ไปที่ field `...Links` ของ list นั้น ๆ ใน entry ถัดไป

```memory
id: ldr-walk
title: shellcode หา kernel32 ยังไง
caption: เดินตาม `InMemoryOrderModuleList` ซึ่ง link ของมันอยู่ที่ `+0x10` ของ entry
[PEB]
PEB+0x18 | Ldr | ชี้ไป _PEB_LDR_DATA
[_PEB_LDR_DATA]
Ldr+0x20 | InMemoryOrderModuleList.Flink | หัว list
[entry ของ ldr.exe]
exe+0x10 | InMemoryOrderLinks.Flink |
exe+0x30 | DllBase = base ของ ldr.exe |
[entry ของ ntdll.dll]
ntdll+0x10 | InMemoryOrderLinks.Flink |
ntdll+0x30 | DllBase = base ของ ntdll |
[entry ของ KERNEL32.DLL]
k32+0x10 | InMemoryOrderLinks.Flink |
k32+0x30 | DllBase = base ของ kernel32 | เป้าหมาย
--- `gs:[0x60]` คือ `PEB` แล้วอ่าน `+0x18` ได้ `Ldr`
PEB+0x18 #blue
--- อ่าน `Ldr+0x20` ได้ pointer ไปที่ `+0x10` ของ entry แรก (ตัว `.exe`)
Ldr+0x20 #blue
exe+0x10 #gold
--- ตาม `Flink` 1 ครั้ง : ถึง `+0x10` ของ entry ของ `ntdll.dll`
exe+0x10 #dim
ntdll+0x10 #gold
--- ตาม `Flink` อีกครั้ง : ถึง `+0x10` ของ entry ของ `KERNEL32.DLL`
ntdll+0x10 #dim
k32+0x10 #gold
--- เราอยู่ที่ `+0x10` ส่วน `DllBase` อยู่ที่ `+0x30` ของ entry เพราะฉะนั้นแล้วต้องอ่านที่ pointer `+0x20`
k32+0x30 #green
```

แปลงเป็น assembly ได้แค่ 5 บรรทัด

```asm
mov rax, gs:[0x60]        ; PEB
mov rax, [rax + 0x18]     ; PEB->Ldr
mov rax, [rax + 0x20]     ; InMemoryOrderModuleList.Flink  -> entry ของ .exe (+0x10)
mov rax, [rax]            ; -> ntdll.dll
mov rax, [rax]            ; -> KERNEL32.DLL
mov rbx, [rax + 0x20]     ; DllBase (0x30 - 0x10)
```

นี่คือที่มาของตัวเลข `0x60`, `0x18`, `0x20`, `0x20` ที่อยู่ในบท [Shellcoding](/pwnbook/windows/stack-based/shellcoding/) ครับ ในภาษา C เราใช้ macro `CONTAINING_RECORD` ให้มันลบ offset ให้ (ดูใน `ldr.c`)

> [!TIP]
> วิธี "ตัวที่ 3 คือ `kernel32`" ใช้ได้กับโปรแกรมปกติเกือบทั้งหมด แต่ไม่มีอะไรรับประกันครับ shellcode ที่รอบคอบจะเทียบ `BaseDllName` (หรือ hash ของมัน) ทีละ entry แทน

# หา function เอง

ได้ base แล้วก็เดิน `Export Table` ตามที่ดูกันไปในบท [PE Format](/pwnbook/windows/internals/pe-format/) `my_GetProcAddress` ใน `ldr.c` ทำแบบนั้นด้วย C 15 บรรทัด

```text title="ldr.exe" {2,3,4,5}
[2] export table by hand
      my_GetProcAddress(kernel32, "WinExec")   = 00007FFE0FF71280
      GetProcAddress   (kernel32, "WinExec")   = 00007FFE0FF71280
      (forwarder "NTDLL.RtlAllocateHeap")
      my_GetProcAddress(kernel32, "HeapAlloc") = 0000000000000000
      GetProcAddress   (kernel32, "HeapAlloc") = 00007FFE10E3BDB0
      GetProcAddress   (ntdll, "RtlAllocateHeap") = 00007FFE10E3BDB0
```

- `WinExec` ของเราได้ค่าเดียวกับ `GetProcAddress` ของจริง ^^
- `HeapAlloc` เป็น forwarder ตัวจริงเลยต้องไปตามหาต่อใน `ntdll` ให้ และ ได้ address ของ `RtlAllocateHeap` กลับมา ส่วนของเราเลือกที่จะยอมแพ้ (คืน `NULL`) ดีกว่าคืน address ของ string

# DLL มาจากไหน

`LoadLibrary("a.dll")` ไม่ได้บอก path แล้ว Windows ไปหาไฟล์จากไหน ?

ผมวาง `DLL` ตัวเดียวกัน (`hi.c`) ไว้หลายที่ ในชื่อต่าง ๆ กัน แล้วรัน `ldr.exe` จาก directory อื่น (`C:\pwn\in\cwd`)

| ไฟล์ | วางไว้ที่ |
|:---|:---|
| `a.dll` | directory ของ `.exe` (`C:\pwn\in`) |
| `b.dll` | current directory (`C:\pwn\in\cwd`) |
| `ole32.dll` (ปลอม) | directory ของ `.exe` |
| `version.dll` (ปลอม) | directory ของ `.exe` |

```text title="C:\pwn\in\cwd> ..\ldr.exe" {2,4,6,7,9}
[3] where does a DLL come from
      [DllMain] hello from C:\pwn\in\a.dll
      LoadLibrary("a.dll") -> 00007FFDF4AB0000 C:\pwn\in\a.dll
      [DllMain] hello from C:\pwn\in\cwd\b.dll
      LoadLibrary("b.dll") -> 00007FFDF4A80000 C:\pwn\in\cwd\b.dll
      LoadLibrary("ole32.dll") -> 00007FFE10120000 C:\Windows\System32\ole32.dll
      [DllMain] hello from C:\pwn\in\version.dll
      LoadLibrary("version.dll") -> 00007FFDF2FB0000 C:\pwn\in\version.dll
      LoadLibrary("api-ms-win-core-heap-l1-1-0.dll") -> 00007FFE0E900000 C:\Windows\System32\KERNELBASE.dll
```

5 ชื่อ ได้ผล 4 แบบครับ

## ลำดับการค้นหา

สำหรับ `LoadLibrary` ที่ให้แค่ชื่อไฟล์ (ค่าเริ่มต้นของ Windows คือเปิด `SafeDllSearchMode`)

| ลำดับ | ที่ไหน | ตัวอย่างข้างบน |
|:---|:---|:---|
| 0 | ถูกโหลดอยู่แล้ว หรือ อยู่ใน **`KnownDLLs`** | `ole32.dll` |
| 1 | **directory ของ `.exe`** | `a.dll`, `version.dll` |
| 2 | `C:\Windows\System32` | |
| 3 | `C:\Windows\System` และ `C:\Windows` | |
| 4 | current directory | `b.dll` |
| 5 | directory ใน `PATH` | |

## KnownDLLs

`ole32.dll` ปลอมของผมอยู่ใน directory ของ `.exe` ซึ่งเป็นลำดับที่ 1 แต่ **ไม่ถูกโหลด** เพราะ `ole32.dll` อยู่ในรายชื่อ `KnownDLLs` ครับ

```text title="PowerShell"
PS> Get-ItemProperty "HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\KnownDLLs"
advapi32.dll clbcatq.dll combase.dll COMDLG32.dll gdi32.dll kernel32.dll MSVCRT.dll ole32.dll
OLEAUT32.dll rpcrt4.dll sechost.dll SHELL32.dll SHLWAPI.dll user32.dll WS2_32.dll ...   (34 ตัว)
```

`DLL` ในรายชื่อนี้ถูกเปิดเป็น `Section` รอไว้ตั้งแต่ boot (อยู่ใน directory `\KnownDlls` ของ `Object Manager` ซึ่งเราจะไปเดินดูในบท [Object Manager และ Handle](/pwnbook/windows/internals/object-manager-and-handles/)) `Loader` จะหยิบจากตรงนั้นเสมอ **โดยไม่ดู disk เลย**

## DLL Hijacking

แต่ `version.dll` **ไม่อยู่** ในรายชื่อครับ ตัวจริงอยู่ที่ `C:\Windows\System32\version.dll` (ลำดับที่ 2) ส่วนของปลอมอยู่ใน directory ของ `.exe` (ลำดับที่ 1)

ของปลอมเลยชนะ `DllMain` ของผมถูกรันใน Process นั้นทันที

นี่คือ **`DLL Hijacking`** (หรือ `DLL Search Order Hijacking`) ครับ ไม่ต้องมี memory corruption สักนิด เงื่อนไขมีแค่

1. โปรแกรมเป้าหมายโหลด `DLL` ที่ไม่ได้อยู่ใน `KnownDLLs` โดยไม่ระบุ path เต็ม
2. เรา **เขียนไฟล์** ลงใน directory ที่ถูกค้นก่อนตัวจริงได้

ถ้าโปรแกรมนั้นรันด้วยสิทธิ์สูงกว่าเรา (เช่น `Service` ที่รันเป็น `SYSTEM` แต่ติดตั้งไว้ใน directory ที่ user ธรรมดาเขียนได้) ก็ได้ Privilege Escalation ไปเลย

> [!IMPORTANT] ทำไม b.dll ถึงน่ากลัวกว่าที่คิด
> `b.dll` ถูกโหลดจาก **current directory** ซึ่งไม่ใช่ที่ที่โปรแกรมอยู่ แต่เป็นที่ที่ **คนรันยืนอยู่** ถ้าโปรแกรมพยายามโหลด `DLL` ที่ไม่มีอยู่จริงในเครื่อง (เจอบ่อยกว่าที่คิด) แล้วเหยื่อเปิดโปรแกรมนั้นจาก directory ที่เราวางไฟล์ไว้ ก็จบเหมือนกัน

วิธีป้องกันฝั่งคนเขียนโปรแกรมคือระบุ path เต็ม หรือ ใช้ `LoadLibraryEx` กับ flag `LOAD_LIBRARY_SEARCH_SYSTEM32`

## API Set

ตัวสุดท้ายแปลกที่สุดครับ `api-ms-win-core-heap-l1-1-0.dll` **ไม่มีไฟล์นี้อยู่จริง** ที่ `Loader` จะใช้ แต่ `LoadLibrary` สำเร็จ และ ได้ base ของ `KERNELBASE.dll` กลับมา

ชื่อที่ขึ้นต้นด้วย `api-ms-win-` หรือ `ext-ms-` เรียกว่า **`API Set`** เป็น **ชื่อเสมือน** ที่ `Loader` แปลงเป็น `DLL` ตัวจริงด้วยตารางที่ `PEB+0x68` ชี้ไป

```text title="WinDbg"
0:000> dt ntdll!_PEB @$peb ApiSetMap
   +0x068 ApiSetMap : 0x00000259`b7520000 Void
```

ในบทที่แล้วเราเห็น `kernel32.dll` import จาก `api-ms-win-core-*.dll` เป็นร้อยตัว ทั้งหมดนั้นถูกแปลงไปเป็น `KERNELBASE.dll` หรือ `ntdll.dll` ตอนโหลดครับ Microsoft ทำแบบนี้เพื่อให้ย้ายโค้ดระหว่าง `DLL` ได้โดยโปรแกรมเก่าไม่พัง

# ข้างใน LoadLibrary

ผมหยุด `ldr.exe` ไว้ตอนมันกำลังโหลด `a.dll` แล้วดู Call Stack

```text title="WinDbg" {3,4,8,12,15}
0:000> k
Child-SP          RetAddr           Call Site
00000043`4a4ff0a8 00007ffe`10ebeac0 ntdll!NtMapViewOfSection+0x14
00000043`4a4ff0b0 00007ffe`10e53aa6 ntdll!LdrpMapViewOfSection+0xb8
00000043`4a4ff120 00007ffe`10e535bc ntdll!LdrpMinimalMapModule+0x116
00000043`4a4ff1e0 00007ffe`10e5c2a0 ntdll!LdrpMapDllWithSectionHandle+0x18
00000043`4a4ff240 00007ffe`10e5bfd4 ntdll!LdrpMapDllNtFileName+0x194
00000043`4a4ff350 00007ffe`10e5b611 ntdll!LdrpMapDllSearchPath+0x1d0
00000043`4a4ff5b0 00007ffe`10e46e38 ntdll!LdrpProcessWork+0x151
00000043`4a4ff600 00007ffe`10e54e38 ntdll!LdrpLoadDllInternal+0x260
00000043`4a4ff6a0 00007ffe`10e54806 ntdll!LdrpLoadDll+0xb0
00000043`4a4ff860 00007ffe`0e944032 ntdll!LdrLoadDll+0x106
00000043`4a4ff950 00007ffe`0e94cae1 KERNELBASE!LoadLibraryExW+0x172
00000043`4a4ff9c0 00007ffe`0e98d8df KERNELBASE!LoadLibraryExA+0x31
00000043`4a4ffa00 00007ff6`af771238 KERNELBASE!LoadLibraryA+0x3f
00000043`4a4ffa30 00007ff6`af77151f ldr!load+0x58
00000043`4a4ffba0 00007ff6`af7718d4 ldr!main+0x27f
```

อ่านจากล่างขึ้นบนได้เป็นเรื่องราวเลยครับ

1. `LoadLibraryA` แปลงชื่อเป็น Unicode แล้วส่งต่อให้ `ntdll!LdrLoadDll`
2. `LdrpMapDllSearchPath` ไล่หาไฟล์ตามลำดับที่เราเพิ่งดูกัน
3. เจอไฟล์แล้ว สร้าง `Section` และ เรียก System Call `NtMapViewOfSection` เพื่อ map เข้ามาใน Address Space

`Loader` ไม่ได้ "อ่านไฟล์แล้ว copy ลง memory" นะครับ มันขอให้ `Kernel` **map** ไฟล์ผ่าน `Section` ซึ่งทำให้ `DLL` ตัวเดียวแชร์กันได้ทุก Process ตามที่เห็นในบท Virtual Memory

# IAT หลังโหลดเสร็จ

ปิดท้ายด้วยสิ่งที่ `Loader` ทำหลังเติม `IAT` ครบ

```text title="WinDbg" {5}
0:000> !vprot ldr!_imp_WriteFile
BaseAddress:       00007ff6af7ce000
AllocationProtect: 00000080  PAGE_EXECUTE_WRITECOPY
State:             00001000  MEM_COMMIT
Protect:           00000002  PAGE_READONLY
Type:              01000000  MEM_IMAGE
```

`IAT` อยู่ใน `.rdata` ซึ่งเป็น `PAGE_READONLY` ครับ บน Linux เรามี `GOT` Overwrite เป็นท่าประจำ (ถ้าไม่เปิด Full RELRO) แต่บน Windows ท่านี้ใช้ไม่ได้มาแต่ไหนแต่ไร เราถึงต้องไปหาเป้าอื่นอย่าง return address บน Stack หรือ function pointer ใน Heap แทน

# แล้วมันเกี่ยวอะไรกับ Pwn

| ของในบทนี้ | ไปโผล่ที่ไหน |
|:---|:---|
| `PEB->Ldr` และ `InMemoryOrderModuleList` | shellcode หา base ของ `kernel32` โดยไม่ต้องรู้ address อะไรล่วงหน้า |
| `Export Table` และ forwarder | shellcode หา `WinExec` เอง |
| `_LDR_DATA_TABLE_ENTRY.DllBase` | มี Arbitrary Read + address ของ `PEB` = รู้ base ของทุก module |
| ลำดับการหา `DLL` | `DLL Hijacking` ได้ code execution โดยไม่ต้องมีบัค memory |
| `TLS Callback` | โค้ดที่รันก่อน `main` ทั้งใน malware และ โจทย์ reverse |
| `IAT` เป็น read-only | ไม่มี `GOT` Overwrite บน Windows |

# สรุป

- `Kernel` map แค่ `.exe` กับ `ntdll.dll` แล้วปล่อย thread แรกที่ `LdrInitializeThunk` ที่เหลือเป็นงานของ `Loader` ใน User Mode
- `Loader` โหลด dependency, ทำ relocation, เติม `IAT`, เรียก `TLS Callback` และ `DllMain` ก่อนจะถึง Entry Point
- ทุก module ถูกจดเป็น `_LDR_DATA_TABLE_ENTRY` ใน 3 list ที่ `PEB->Ldr` pointer ใน list ชี้ไปที่ field `Links` ไม่ใช่ต้น entry
- `LoadLibrary` แบบไม่ระบุ path ค้นตามลำดับ: `KnownDLLs`, directory ของ `.exe`, `System32`, ..., current directory, `PATH` ถ้าเราวางไฟล์ไว้ก่อนตัวจริงได้ก็คือ `DLL Hijacking`
- ชื่อ `api-ms-win-*` เป็นชื่อเสมือนที่ถูกแปลงด้วย `ApiSetMap`

# อ้างอิง

- *Windows Internals, 7th Edition, Part 1* บทที่ 3 หัวข้อ Image Loader
- [Dynamic-Link Library Search Order](https://learn.microsoft.com/en-us/windows/win32/dlls/dynamic-link-library-search-order) ใน Microsoft Learn
- [Windows API sets](https://learn.microsoft.com/en-us/windows/win32/apiindex/windows-apisets) ใน Microsoft Learn
- [Hijack Execution Flow: DLL Search Order Hijacking](https://attack.mitre.org/techniques/T1574/001/) ใน MITRE ATT&CK

ประมาณนี้ครับ!
