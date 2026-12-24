import path from 'node:path'
import { executablePathExists, findExecutableOnPath } from './terminal-session-shell.mjs'
import { WINDOWED_PROGRAMS_CS } from './windows-windowed-programs-source.mjs'

// The independent holder survives ADDOM's Leave running/quit path. Only it owns
// this non-inheritable job handle: stopping the holder also stops descendants
// whose short-lived launchers vanished before a process-tree snapshot.
// Prefer PROC_THREAD_ATTRIBUTE_JOB_LIST so normal processes are born inside the job
// with no suspended window. Store/MSIX App Execution Aliases (IO_REPARSE_TAG_APPEXECLINK = 0x8000001B,
// e.g. WindowsApps\pwsh.exe) skip JOB_LIST and go directly to suspended creation with
// PROCESS_CREATION_DESKTOP_APP_BREAKAWAY_DISABLE_PROCESS_TREE + AssignProcessToJobObject so
// non-MSIX children stay inside the job and concurrent alias launches do not collide with
// ERROR_ACCESS_DENIED. Never run an unowned command.
const JOB_HOLDER = `
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
${WINDOWED_PROGRAMS_CS}
public class AddomBackgroundJob {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct Startup {
    public uint cb; public string reserved, desktop, title;
    public uint x,y,width,height,charsX,charsY,fill,flags;
    public ushort show,reservedSize; public IntPtr reservedBytes,input,output,error;
  }
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct StartupEx {
    public Startup startup;
    public IntPtr attributeList;
  }
  [StructLayout(LayoutKind.Sequential)] struct ProcessInfo { public IntPtr process,thread; public uint pid,tid; }
  [StructLayout(LayoutKind.Sequential)] struct BasicLimits {
    public long processTime,jobTime; public uint flags; public UIntPtr minWorking,maxWorking;
    public uint activeLimit; public UIntPtr affinity; public uint priority,scheduling;
  }
  [StructLayout(LayoutKind.Sequential)] struct IoCounters { public ulong readOps,writeOps,otherOps,readBytes,writeBytes,otherBytes; }
  [StructLayout(LayoutKind.Sequential)] struct Limits {
    public BasicLimits basic; public IoCounters io; public UIntPtr processMemory,jobMemory,peakProcess,peakJob;
  }
  [StructLayout(LayoutKind.Sequential)] struct Accounting {
    public long user,kernel,periodUser,periodKernel; public uint faults,total,active,terminated;
  }
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct FindData {
    public uint attrs,a,b,c,d,e,f,g,h,tag,r;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=260)] public string n;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=14)] public string s;
  }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr security,string name);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job,int kind,ref Limits limits,uint size);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job,int kind,out Accounting info,uint size,IntPtr returned);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcess(string app,StringBuilder command,IntPtr processSecurity,IntPtr threadSecurity,bool inherit,uint flags,IntPtr env,string cwd,ref Startup startup,out ProcessInfo process);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcess(string app,StringBuilder command,IntPtr processSecurity,IntPtr threadSecurity,bool inherit,uint flags,IntPtr env,string cwd,ref StartupEx startup,out ProcessInfo process);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr list,int count,int flags,ref IntPtr size);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr list,uint flags,IntPtr attribute,IntPtr value,IntPtr size,IntPtr previous,IntPtr returned);
  [DllImport("kernel32.dll", SetLastError=true)] static extern void DeleteProcThreadAttributeList(IntPtr list);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
  [DllImport("kernel32.dll", SetLastError=true)] static extern uint ResumeThread(IntPtr thread);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool TerminateProcess(IntPtr process,uint code);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle,uint milliseconds);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetExitCodeProcess(IntPtr process,out uint code);
  [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int kind);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindFirstFile(string p,out FindData d);
  [DllImport("kernel32.dll")] static extern bool FindClose(IntPtr h);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  static void Check(bool ok) { if(!ok) throw new Win32Exception(Marshal.GetLastWin32Error()); }
  static bool IsAlias(string exe) {
    if(string.IsNullOrEmpty(exe)) return false;
    FindData d; IntPtr h=FindFirstFile(exe,out d);
    if(h==new IntPtr(-1)||h==IntPtr.Zero) return false;
    FindClose(h); return (d.attrs&0x400u)!=0 && d.tag==0x8000001Bu;
  }
  public static int Run(string command,string cwd,string exe,bool watchWindowed) {
    IntPtr job=IntPtr.Zero,attrList=IntPtr.Zero,attrList2=IntPtr.Zero,jobSlot=IntPtr.Zero,policySlot=IntPtr.Zero; bool attrInit=false,attrInit2=false;
    var process=new ProcessInfo(); bool resumed=false; AddomWindowedPrograms windowed=null;
    try {
      job=CreateJobObject(IntPtr.Zero,null); Check(job!=IntPtr.Zero);
      var limits=new Limits(); limits.basic.flags=0x2000; // KILL_ON_JOB_CLOSE; no breakaway
      Check(SetInformationJobObject(job,9,ref limits,(uint)Marshal.SizeOf(limits)));
      if(watchWindowed) windowed=new AddomWindowedPrograms(job);
      var startup=new Startup(); startup.cb=(uint)Marshal.SizeOf(startup);
      startup.flags=0x101; startup.show=0; // explicit pipes, hidden console
      startup.input=GetStdHandle(-10); startup.output=GetStdHandle(-11); startup.error=GetStdHandle(-12);
      bool started=false,triedJob=false;
      if(!IsAlias(exe)) {
        triedJob=true;
        IntPtr attrSize=IntPtr.Zero;
        InitializeProcThreadAttributeList(IntPtr.Zero,1,0,ref attrSize);
        if(attrSize!=IntPtr.Zero) {
          attrList=Marshal.AllocHGlobal(attrSize);
          if(InitializeProcThreadAttributeList(attrList,1,0,ref attrSize)) {
            attrInit=true;
            jobSlot=Marshal.AllocHGlobal(IntPtr.Size);
            Marshal.WriteIntPtr(jobSlot,job);
            if(UpdateProcThreadAttribute(attrList,0,(IntPtr)0x0002000D,jobSlot,(IntPtr)IntPtr.Size,IntPtr.Zero,IntPtr.Zero)) {
              var startupEx=new StartupEx(); startupEx.startup=startup;
              startupEx.startup.cb=(uint)Marshal.SizeOf(typeof(StartupEx));
              startupEx.attributeList=attrList;
              started=CreateProcess(null,new StringBuilder(command),IntPtr.Zero,IntPtr.Zero,true,0x00080010,IntPtr.Zero,cwd,ref startupEx,out process);
              if(started) resumed=true;
            }
          }
        }
      }
      if(!started) {
        if(attrInit) { DeleteProcThreadAttributeList(attrList); attrInit=false; }
        if(triedJob) {
          CloseHandle(job); job=CreateJobObject(IntPtr.Zero,null); Check(job!=IntPtr.Zero);
          Check(SetInformationJobObject(job,9,ref limits,(uint)Marshal.SizeOf(limits)));
          if(windowed!=null) { windowed.Dispose(); windowed=null; windowed=new AddomWindowedPrograms(job); }
        }
        bool fallbackCreated=false;
        IntPtr attrSize2=IntPtr.Zero;
        InitializeProcThreadAttributeList(IntPtr.Zero,1,0,ref attrSize2);
        if(attrSize2!=IntPtr.Zero) {
          attrList2=Marshal.AllocHGlobal(attrSize2);
          if(InitializeProcThreadAttributeList(attrList2,1,0,ref attrSize2)) {
            attrInit2=true;
            policySlot=Marshal.AllocHGlobal(4);
            Marshal.WriteInt32(policySlot,2);
            if(UpdateProcThreadAttribute(attrList2,0,(IntPtr)0x00020012,policySlot,(IntPtr)4,IntPtr.Zero,IntPtr.Zero)) {
              var startupEx2=new StartupEx(); startupEx2.startup=startup;
              startupEx2.startup.cb=(uint)Marshal.SizeOf(typeof(StartupEx));
              startupEx2.attributeList=attrList2;
              fallbackCreated=CreateProcess(null,new StringBuilder(command),IntPtr.Zero,IntPtr.Zero,true,0x00080014,IntPtr.Zero,cwd,ref startupEx2,out process); // EXTENDED_STARTUPINFO_PRESENT | NEW_CONSOLE | SUSPENDED
            }
          }
        }
        if(!fallbackCreated) {
          Check(CreateProcess(null,new StringBuilder(command),IntPtr.Zero,IntPtr.Zero,true,0x14,IntPtr.Zero,cwd,ref startup,out process)); // NEW_CONSOLE | SUSPENDED
        }
        Check(AssignProcessToJobObject(job,process.process));
        Check(ResumeThread(process.thread)!=0xffffffff); resumed=true;
      }
      CloseHandle(process.thread); process.thread=IntPtr.Zero;
      Accounting accounting; List<AddomWindowedPrograms.Program> leftRunning=null;
      do {
        if(windowed!=null) while(windowed.ReadMessage(process.pid,0)) { }
        if(windowed!=null && leftRunning==null && WaitForSingleObject(process.process,0)==0) {
          while(windowed.ReadMessage(process.pid,0)) { }
          leftRunning=windowed.Started.FindAll(AddomWindowedPrograms.IsRunning);
        }
        Check(QueryInformationJobObject(job,1,out accounting,(uint)Marshal.SizeOf(typeof(Accounting)),IntPtr.Zero));
        if(accounting.active!=0) Thread.Sleep(25);
      } while(accounting.active!=0);
      uint code; Check(GetExitCodeProcess(process.process,out code));
      int result=unchecked((int)code);
      if(windowed==null || result!=0) return result;
      while(windowed.ReadMessage(process.pid,0)) { }
      foreach(var program in windowed.Started) {
        int exit=AddomWindowedPrograms.ExitCode(program);
        if(exit==0) continue;
        // The shell could not know how a program it left running ended. One that ended earlier is
        // only named: the shell may have read its code, so its own result stands.
        if(leftRunning!=null && leftRunning.Contains(program)) { if(result==0) result=exit; }
        else Console.Out.WriteLine("Note: "+program.Name+" exited with code "+exit+".");
      }
      Console.Out.Flush();
      return result;
    } finally {
      // Assignment/resume failure must not strand an unowned suspended process.
      if(!resumed && process.process!=IntPtr.Zero) {
        TerminateProcess(process.process,1); WaitForSingleObject(process.process,5000);
      }
      if(process.thread!=IntPtr.Zero) CloseHandle(process.thread);
      if(process.process!=IntPtr.Zero) CloseHandle(process.process);
      if(job!=IntPtr.Zero) CloseHandle(job);
      if(windowed!=null) windowed.Dispose();
      if(attrInit) DeleteProcThreadAttributeList(attrList);
      if(attrInit2) DeleteProcThreadAttributeList(attrList2);
      if(attrList!=IntPtr.Zero) Marshal.FreeHGlobal(attrList);
      if(attrList2!=IntPtr.Zero) Marshal.FreeHGlobal(attrList2);
      if(jobSlot!=IntPtr.Zero) Marshal.FreeHGlobal(jobSlot);
      if(policySlot!=IntPtr.Zero) Marshal.FreeHGlobal(policySlot);
    }
  }
}`

function quoteArgument(value) {
  const text = String(value)
  if (text && !/[\s"]/u.test(text)) return text
  return `"${text.replace(/(\\*)"/g, '$1$1\\"').replace(/\\+$/g, '$&$&')}"`
}

export function windowsBackgroundJobLaunch(bin, args, { cwd, windowsVerbatimArguments = false, waitForWindowedPrograms = false } = {}) {
  const executable = path.isAbsolute(bin) ? bin : findExecutableOnPath(bin)
  if (!executable || !executablePathExists(executable)) {
    // The same error a spawn gives: the runner moves on to the next shell only for a missing one.
    const error = new Error(`spawn ${bin} ENOENT`)
    error.code = 'ENOENT'
    error.syscall = `spawn ${bin}`
    throw error
  }
  const command = [quoteArgument(executable), ...(windowsVerbatimArguments ? args : args.map(quoteArgument))].join(' ')
  const request = Buffer.from(JSON.stringify({ command, cwd, exe: executable, watchWindowed: waitForWindowedPrograms }), 'utf8').toString('base64')
  // The source travels in the environment: it would not fit Windows' 32 KB command line.
  const script = `$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') { throw 'Background command cannot start: Windows PowerShell is in ConstrainedLanguage or another restricted language mode. Windows policy does not permit the owned-process launcher. The command did not run.' }; $source=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:ADDOM_BACKGROUND_JOB_SOURCE)); [Environment]::SetEnvironmentVariable('ADDOM_BACKGROUND_JOB_SOURCE',$null,'Process'); Add-Type -TypeDefinition $source; $request=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:ADDOM_BACKGROUND_JOB_REQUEST)) | ConvertFrom-Json; [Environment]::SetEnvironmentVariable('ADDOM_BACKGROUND_JOB_REQUEST',$null,'Process'); exit [AddomBackgroundJob]::Run($request.command,$request.cwd,$request.exe,$request.watchWindowed)`
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  // Windows PowerShell silently exits under DETACHED_PROCESS. A detached Node
  // holder gives it a hidden console instead, without tying the job to ADDOM.
  // The private Node-mode flag must never reach the user's command environment.
  const holder = `const {spawn}=require('node:child_process');const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;const child=spawn(process.argv[1],['-NoProfile','-NonInteractive','-EncodedCommand',process.argv[2]],{env,windowsHide:true,stdio:'inherit'});child.once('error',error=>{console.error(error.message);process.exitCode=1});child.once('close',code=>{process.exitCode=code??1});`
  return {
    bin: process.execPath,
    args: ['-e', holder, powershell, Buffer.from(script, 'utf16le').toString('base64')],
    env: { ELECTRON_RUN_AS_NODE: '1', ADDOM_BACKGROUND_JOB_REQUEST: request, ADDOM_BACKGROUND_JOB_SOURCE: Buffer.from(JOB_HOLDER, 'utf8').toString('base64') },
  }
}
