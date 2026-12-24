// Persistent Option B foreground Job Object supervisor C# host. Compiles once
// per app session, creates one Job Object (KILL_ON_JOB_CLOSE, no breakaway) per
// command, streams raw stdout/stderr over per-command local named pipes, and
// supports deterministic job termination, member inspection, and keep-alive release.
import { WINDOWED_PROGRAMS_CS } from './windows-windowed-programs-source.mjs'

export const FOREGROUND_JOB_SUPERVISOR_CS = String.raw`
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;
${WINDOWED_PROGRAMS_CS}
public class AddomForegroundJobSupervisor {
  [StructLayout(LayoutKind.Sequential)] struct SecurityAttributes {
    public uint length;
    public IntPtr descriptor;
    [MarshalAs(UnmanagedType.Bool)] public bool inherit;
  }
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
  [StructLayout(LayoutKind.Sequential)] struct FileTime { public uint low, high; }
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct Win32FindData {
    public uint attrs, ctLow, ctHigh, atLow, atHigh, wtLow, wtHigh, sizeHigh, sizeLow, reserved0, reserved1;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=260)] public string fileName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=14)] public string altName;
  }

  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateFile(string name, uint access, uint share, ref SecurityAttributes security, uint disposition, uint flags, IntPtr template);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateFile(string name, uint access, uint share, IntPtr security, uint disposition, uint flags, IntPtr template);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool WaitNamedPipe(string name, uint timeoutMs);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr security, string name);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job, int kind, ref Limits limits, uint size);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job, int kind, out Accounting info, uint size, IntPtr returned);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job, int kind, IntPtr info, uint size, out uint returned);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcess(string app, StringBuilder command, IntPtr ps, IntPtr ts, bool inherit, uint flags, IntPtr env, string cwd, ref Startup startup, out ProcessInfo process);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcess(string app, StringBuilder command, IntPtr ps, IntPtr ts, bool inherit, uint flags, IntPtr env, string cwd, ref StartupEx startup, out ProcessInfo process);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr attribute, IntPtr value, IntPtr size, IntPtr previous, IntPtr returned);
  [DllImport("kernel32.dll", SetLastError=true)] static extern void DeleteProcThreadAttributeList(IntPtr list);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll", SetLastError=true)] static extern uint ResumeThread(IntPtr thread);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool TerminateJobObject(IntPtr job, uint code);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool TerminateProcess(IntPtr process, uint code);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetExitCodeProcess(IntPtr process, out uint code);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr handle, out FileTime birth, out FileTime exit, out FileTime kernel, out FileTime user);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr handle, uint flags, StringBuilder path, ref uint size);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindFirstFile(string path, out Win32FindData data);
  [DllImport("kernel32.dll")] static extern bool FindClose(IntPtr handle);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool CloseHandle(IntPtr handle);

  class JobEntry {
    public readonly object Sync = new object();
    public IntPtr Job = IntPtr.Zero;
    public bool Starting = true;
    public bool CancelRequested = false;
    public bool Closed = false;
    public volatile bool Unwatched = false;
  }

  static readonly IntPtr INVALID_HANDLE = new IntPtr(-1);
  static readonly object SpawnLock = new object();
  static readonly object WriteLock = new object();
  static readonly ConcurrentDictionary<string, JobEntry> Jobs = new ConcurrentDictionary<string, JobEntry>();
  static StreamWriter CtrlOut;

  static void Check(bool ok) { if (!ok) throw new Win32Exception(Marshal.GetLastWin32Error()); }

  static string ExtractExecutable(string command) {
    if (string.IsNullOrEmpty(command)) return "";
    int i = 0;
    while (i < command.Length && char.IsWhiteSpace(command[i])) i++;
    if (i >= command.Length) return "";
    if (command[i] == '"') {
      i++;
      var sb = new StringBuilder();
      while (i < command.Length) {
        if (command[i] == '\\' && i + 1 < command.Length && (command[i + 1] == '"' || command[i + 1] == '\\')) {
          sb.Append(command[i + 1]);
          i += 2;
        } else if (command[i] == '"') {
          break;
        } else {
          sb.Append(command[i++]);
        }
      }
      return sb.ToString();
    }
    int start = i;
    while (i < command.Length && !char.IsWhiteSpace(command[i])) i++;
    return command.Substring(start, i - start);
  }

  // Store/MSIX App Execution Aliases (IO_REPARSE_TAG_APPEXECLINK = 0x8000001B, e.g. WindowsApps\pwsh.exe)
  // break non-MSIX children out of the job and reject concurrent launches with ERROR_ACCESS_DENIED when
  // started via PROC_THREAD_ATTRIBUTE_JOB_LIST; launch them suspended with DESKTOP_APP_POLICY + AssignProcessToJobObject.
  static bool IsAppExecLink(string command) {
    string exe = ExtractExecutable(command);
    if (string.IsNullOrEmpty(exe)) return false;
    Win32FindData data;
    IntPtr h = FindFirstFile(exe, out data);
    if (h == INVALID_HANDLE || h == IntPtr.Zero) return false;
    FindClose(h);
    return (data.attrs & 0x400u) != 0 && data.reserved0 == 0x8000001Bu;
  }

  static string EscapeJson(string text) {
    if (string.IsNullOrEmpty(text)) return "";
    var sb = new StringBuilder(text.Length + 8);
    foreach (char c in text) {
      if (c == '\\') sb.Append("\\\\");
      else if (c == '"') sb.Append("\\\"");
      else if (c == '\n') sb.Append("\\n");
      else if (c == '\r') sb.Append("\\r");
      else if (c == '\t') sb.Append("\\t");
      else if (c < 0x20) sb.AppendFormat("\\u{0:x4}", (int)c);
      else sb.Append(c);
    }
    return sb.ToString();
  }

  static void Emit(string json) {
    lock (WriteLock) {
      if (CtrlOut == null) return;
      try { CtrlOut.WriteLine(json); CtrlOut.Flush(); } catch (IOException) {
        // The control pipe closes only when ADDOM is gone; RunLoop then reads end-of-file and exits.
      } catch (ObjectDisposedException) {
        // RunLoop disposed the writer on its way out; nothing is left to report to.
      }
    }
  }

  static IntPtr OpenPipeHandle(string pipeName, uint access, bool inherit) {
    for (int attempt = 0; attempt < 3; attempt++) {
      IntPtr h;
      if (inherit) {
        var sa = new SecurityAttributes();
        sa.length = (uint)Marshal.SizeOf(sa);
        sa.inherit = true;
        h = CreateFile(pipeName, access, 0, ref sa, 3, 0, IntPtr.Zero);
      } else {
        h = CreateFile(pipeName, access, 0, IntPtr.Zero, 3, 0, IntPtr.Zero);
      }
      if (h != INVALID_HANDLE && h != IntPtr.Zero) return h;
      int err = Marshal.GetLastWin32Error();
      if (err == 231) { WaitNamedPipe(pipeName, 2000); continue; }
      throw new Win32Exception(err);
    }
    throw new Win32Exception(Marshal.GetLastWin32Error());
  }

  static IntPtr CreateOwnedJob() {
    IntPtr job = CreateJobObject(IntPtr.Zero, null);
    Check(job != IntPtr.Zero);
    var limits = new Limits();
    limits.basic.flags = 0x2000; // KILL_ON_JOB_CLOSE; no breakaway
    if (!SetInformationJobObject(job, 9, ref limits, (uint)Marshal.SizeOf(limits))) {
      int err = Marshal.GetLastWin32Error();
      CloseHandle(job);
      throw new Win32Exception(err);
    }
    return job;
  }

  static void ClearKillOnClose(IntPtr job) {
    var limits = new Limits();
    limits.basic.flags = 0;
    SetInformationJobObject(job, 9, ref limits, (uint)Marshal.SizeOf(limits));
  }

  static uint[] QueryPids(IntPtr job) {
    int bufSize = 4096;
    for (int attempt = 0; attempt < 3; attempt++) {
      IntPtr buf = Marshal.AllocHGlobal(bufSize);
      try {
        uint returned;
        if (QueryInformationJobObject(job, 3, buf, (uint)bufSize, out returned)) {
          int count = Marshal.ReadInt32(buf, 4);
          if (count <= 0) return new uint[0];
          var list = new uint[count];
          for (int i = 0; i < count; i++) {
            list[i] = (uint)Marshal.ReadIntPtr(buf, 8 + i * IntPtr.Size).ToInt64();
          }
          return list;
        }
        if (Marshal.GetLastWin32Error() != 234) return new uint[0];
        bufSize *= 4;
      } finally {
        Marshal.FreeHGlobal(buf);
      }
    }
    return new uint[0];
  }

  static void WaitForShell(AddomWindowedPrograms programs, ProcessInfo shell) {
    if (programs == null) { WaitForSingleObject(shell.process, 0xFFFFFFFFu); return; }
    // A message wakes the loop, the shell's own end included; Windows does not promise every
    // message, so the shell's state is read again each second as well.
    while (WaitForSingleObject(shell.process, 0) != 0) programs.ReadMessage(shell.pid, 1000);
    while (programs.ReadMessage(shell.pid, 0)) { }
  }

  static string WindowedProgramsJson(AddomWindowedPrograms programs) {
    var rows = new List<string>();
    if (programs != null) foreach (var program in programs.Started) {
      string exit = AddomWindowedPrograms.IsRunning(program) ? "null" : AddomWindowedPrograms.ExitCode(program).ToString();
      rows.Add("{\"pid\":" + program.Pid + ",\"program\":\"" + EscapeJson(program.Name) + "\",\"exitCode\":" + exit + "}");
    }
    return "[" + string.Join(",", rows.ToArray()) + "]";
  }

  // Follows the programs the shell left behind until they end, or one opens a window and so is
  // there for the user.
  static void FollowWindowedPrograms(string token, JobEntry entry, AddomWindowedPrograms programs) {
    bool showsWindow = false;
    while (!entry.Closed && !entry.Unwatched) {
      var running = programs.Started.Find(AddomWindowedPrograms.IsRunning);
      if (running == null) break;
      if (programs.ShowsWindow()) { showsWindow = true; break; }
      WaitForSingleObject(running.Handle, 250);
    }
    if (entry.Closed || entry.Unwatched) return;
    Emit("{\"event\":\"windowed\",\"token\":\"" + EscapeJson(token) + "\",\"showsWindow\":" + (showsWindow ? "true" : "false") + ",\"programs\":" + WindowedProgramsJson(programs) + "}");
  }

  static string QueryMembersJson(IntPtr job, out uint activeCount) {
    Accounting acc;
    if (!QueryInformationJobObject(job, 1, out acc, (uint)Marshal.SizeOf(typeof(Accounting)), IntPtr.Zero)) {
      activeCount = 0;
      return "[]";
    }
    activeCount = acc.active;
    var rows = new List<string>();
    foreach (uint pid in QueryPids(job)) {
      IntPtr h = OpenProcess(0x00101000u, false, pid);
      if (h == IntPtr.Zero) continue;
      try {
        if (WaitForSingleObject(h, 0) != 258) continue;
        FileTime birth, ex, k, u;
        if (!GetProcessTimes(h, out birth, out ex, out k, out u)) continue;
        ulong birthUtc = ((ulong)birth.high << 32) | birth.low;
        var sb = new StringBuilder(1024);
        uint cap = (uint)sb.Capacity;
        string prog = "";
        if (QueryFullProcessImageName(h, 0, sb, ref cap)) {
          prog = Path.GetFileNameWithoutExtension(sb.ToString());
        }
        rows.Add("{\"pid\":" + pid + ",\"processIdentity\":\"" + birthUtc + "\",\"program\":\"" + EscapeJson(prog) + "\"}");
      } finally {
        CloseHandle(h);
      }
    }
    return "[" + string.Join(",", rows.ToArray()) + "]";
  }

  static void RunStart(string token, string command, string cwd, byte[] envBytes, string outPipe, string errPipe, bool watchWindowed, JobEntry entry) {
    var process = new ProcessInfo();
    AddomWindowedPrograms windowed = null;
    bool resumed = false;
    IntPtr job = IntPtr.Zero;
    IntPtr envPtr = IntPtr.Zero;
    try {
      lock (entry.Sync) {
        if (entry.CancelRequested || entry.Closed) {
          entry.Starting = false;
          Monitor.PulseAll(entry.Sync);
          Emit("{\"event\":\"cancelled_before_start\",\"token\":\"" + EscapeJson(token) + "\"}");
          return;
        }
      }
      if (envBytes != null && envBytes.Length > 0) {
        envPtr = Marshal.AllocHGlobal(envBytes.Length);
        Marshal.Copy(envBytes, 0, envPtr, envBytes.Length);
      }
      lock (SpawnLock) {
        IntPtr hIn = INVALID_HANDLE, hOut = INVALID_HANDLE, hErr = INVALID_HANDLE;
        IntPtr attrList = IntPtr.Zero, attrList2 = IntPtr.Zero, jobSlot = IntPtr.Zero, handleList = IntPtr.Zero, policySlot = IntPtr.Zero;
        bool attrInit = false, attrInit2 = false;
        try {
          var saIn = new SecurityAttributes();
          saIn.length = (uint)Marshal.SizeOf(saIn);
          saIn.inherit = true;
          hIn = CreateFile("NUL", 0x80000000u, 3, ref saIn, 3, 0, IntPtr.Zero);
          Check(hIn != INVALID_HANDLE && hIn != IntPtr.Zero);
          hOut = OpenPipeHandle(outPipe, 0x40000000u, true);
          hErr = OpenPipeHandle(errPipe, 0x40000000u, true);

          job = CreateOwnedJob();
          if (watchWindowed) windowed = new AddomWindowedPrograms(job);
          var startup = new Startup();
          startup.cb = (uint)Marshal.SizeOf(startup);
          startup.flags = 0x101;
          startup.show = 0;
          startup.input = hIn;
          startup.output = hOut;
          startup.error = hErr;

          handleList = Marshal.AllocHGlobal(IntPtr.Size * 3);
          Marshal.WriteIntPtr(handleList, 0, hIn);
          Marshal.WriteIntPtr(handleList, IntPtr.Size, hOut);
          Marshal.WriteIntPtr(handleList, IntPtr.Size * 2, hErr);

          bool started = false;
          bool attemptedJobList = false;
          if (!IsAppExecLink(command)) {
            attemptedJobList = true;
            IntPtr attrSize = IntPtr.Zero;
            InitializeProcThreadAttributeList(IntPtr.Zero, 2, 0, ref attrSize);
            if (attrSize != IntPtr.Zero) {
              attrList = Marshal.AllocHGlobal(attrSize);
              if (InitializeProcThreadAttributeList(attrList, 2, 0, ref attrSize)) {
                attrInit = true;
                jobSlot = Marshal.AllocHGlobal(IntPtr.Size);
                Marshal.WriteIntPtr(jobSlot, job);
                bool okJob = UpdateProcThreadAttribute(attrList, 0, (IntPtr)0x0002000D, jobSlot, (IntPtr)IntPtr.Size, IntPtr.Zero, IntPtr.Zero);
                bool okHandles = okJob && UpdateProcThreadAttribute(attrList, 0, (IntPtr)0x00020002, handleList, (IntPtr)(IntPtr.Size * 3), IntPtr.Zero, IntPtr.Zero);
                if (okHandles) {
                  var sx = new StartupEx();
                  sx.startup = startup;
                  sx.startup.cb = (uint)Marshal.SizeOf(typeof(StartupEx));
                  sx.attributeList = attrList;
                  uint flagsEx = 0x08080000u | (envPtr != IntPtr.Zero ? 0x00000400u : 0u);
                  started = CreateProcess(null, new StringBuilder(command), IntPtr.Zero, IntPtr.Zero, true, flagsEx, envPtr, cwd, ref sx, out process);
                  if (started) resumed = true;
                }
              }
            }
          }
          if (!started) {
            if (attrInit) { DeleteProcThreadAttributeList(attrList); attrInit = false; }
            if (attemptedJobList) {
              CloseHandle(job);
              job = CreateOwnedJob();
              if (windowed != null) { windowed.Dispose(); windowed = null; windowed = new AddomWindowedPrograms(job); }
            }
            // Store/MSIX execution aliases (IO_REPARSE_TAG_APPEXECLINK) keep non-MSIX children inside
            // the job and remain safe for concurrent launches when created suspended with
            // DESKTOP_APP_BREAKAWAY_DISABLE_PROCESS_TREE and assigned via AssignProcessToJobObject.
            bool fallbackCreated = false;
            IntPtr attrSize2 = IntPtr.Zero;
            InitializeProcThreadAttributeList(IntPtr.Zero, 2, 0, ref attrSize2);
            if (attrSize2 != IntPtr.Zero) {
              attrList2 = Marshal.AllocHGlobal(attrSize2);
              if (InitializeProcThreadAttributeList(attrList2, 2, 0, ref attrSize2)) {
                attrInit2 = true;
                policySlot = Marshal.AllocHGlobal(4);
                Marshal.WriteInt32(policySlot, 2); // PROCESS_CREATION_DESKTOP_APP_BREAKAWAY_DISABLE_PROCESS_TREE
                bool okH = UpdateProcThreadAttribute(attrList2, 0, (IntPtr)0x00020002, handleList, (IntPtr)(IntPtr.Size * 3), IntPtr.Zero, IntPtr.Zero);
                bool okPol = okH && UpdateProcThreadAttribute(attrList2, 0, (IntPtr)0x00020012, policySlot, (IntPtr)4, IntPtr.Zero, IntPtr.Zero);
                if (okPol) {
                  var sx2 = new StartupEx();
                  sx2.startup = startup;
                  sx2.startup.cb = (uint)Marshal.SizeOf(typeof(StartupEx));
                  sx2.attributeList = attrList2;
                  uint flagsFallbackEx = 0x08080004u | (envPtr != IntPtr.Zero ? 0x00000400u : 0u);
                  fallbackCreated = CreateProcess(null, new StringBuilder(command), IntPtr.Zero, IntPtr.Zero, true, flagsFallbackEx, envPtr, cwd, ref sx2, out process);
                }
              }
            }
            if (!fallbackCreated) {
              uint flagsFallback = 0x08000004u | (envPtr != IntPtr.Zero ? 0x00000400u : 0u);
              Check(CreateProcess(null, new StringBuilder(command), IntPtr.Zero, IntPtr.Zero, true, flagsFallback, envPtr, cwd, ref startup, out process));
            }
            Check(AssignProcessToJobObject(job, process.process));
            Check(ResumeThread(process.thread) != 0xffffffff);
            resumed = true;
          }
        } finally {
          if (!resumed && process.process != IntPtr.Zero) {
            TerminateProcess(process.process, 1);
            WaitForSingleObject(process.process, 5000);
          }
          if (hIn != INVALID_HANDLE && hIn != IntPtr.Zero) CloseHandle(hIn);
          if (hOut != INVALID_HANDLE && hOut != IntPtr.Zero) CloseHandle(hOut);
          if (hErr != INVALID_HANDLE && hErr != IntPtr.Zero) CloseHandle(hErr);
          if (attrInit) DeleteProcThreadAttributeList(attrList);
          if (attrInit2) DeleteProcThreadAttributeList(attrList2);
          if (attrList != IntPtr.Zero) Marshal.FreeHGlobal(attrList);
          if (attrList2 != IntPtr.Zero) Marshal.FreeHGlobal(attrList2);
          if (jobSlot != IntPtr.Zero) Marshal.FreeHGlobal(jobSlot);
          if (handleList != IntPtr.Zero) Marshal.FreeHGlobal(handleList);
          if (policySlot != IntPtr.Zero) Marshal.FreeHGlobal(policySlot);
        }
      }

      if (process.thread != IntPtr.Zero) { CloseHandle(process.thread); process.thread = IntPtr.Zero; }
      bool killImmediately = false;
      lock (entry.Sync) {
        if (entry.Closed) {
          killImmediately = true;
        } else {
          entry.Job = job;
          job = IntPtr.Zero;
          if (entry.CancelRequested) killImmediately = true;
        }
        entry.Starting = false;
        Monitor.PulseAll(entry.Sync);
      }
      if (killImmediately) {
        IntPtr target = job != IntPtr.Zero ? job : entry.Job;
        if (target != IntPtr.Zero) TerminateJobObject(target, 1);
      }

      Emit("{\"event\":\"spawn\",\"token\":\"" + EscapeJson(token) + "\",\"pid\":" + process.pid + "}");
      WaitForShell(windowed, process);
      uint code = 0;
      GetExitCodeProcess(process.process, out code);
      CloseHandle(process.process);
      process.process = IntPtr.Zero;

      uint activeCount = 0;
      string members = "[]";
      string programs = WindowedProgramsJson(windowed);
      bool followWindowed = programs.Contains("\"exitCode\":null");
      lock (entry.Sync) {
        if (entry.Job != IntPtr.Zero && !entry.Closed) {
          members = QueryMembersJson(entry.Job, out activeCount);
        }
      }
      Emit("{\"event\":\"exit\",\"token\":\"" + EscapeJson(token) + "\",\"exitCode\":" + unchecked((int)code) + ",\"activeCount\":" + activeCount + ",\"members\":" + members + ",\"windowed\":" + programs + "}");
      if (followWindowed) FollowWindowedPrograms(token, entry, windowed);
    } catch (Exception ex) {
      int win32 = ex is Win32Exception ? ((Win32Exception)ex).NativeErrorCode : 0;
      JobEntry removed;
      Jobs.TryRemove(token, out removed);
      lock (entry.Sync) {
        if (entry.Job != IntPtr.Zero) { CloseHandle(entry.Job); entry.Job = IntPtr.Zero; }
        entry.Closed = true;
        entry.Starting = false;
        Monitor.PulseAll(entry.Sync);
      }
      Emit("{\"event\":\"error\",\"token\":\"" + EscapeJson(token) + "\",\"win32Error\":" + win32 + ",\"message\":\"" + EscapeJson(ex.Message) + "\"}");
    } finally {
      if (process.thread != IntPtr.Zero) CloseHandle(process.thread);
      if (process.process != IntPtr.Zero) CloseHandle(process.process);
      if (job != IntPtr.Zero) CloseHandle(job);
      if (windowed != null) windowed.Dispose();
      if (envPtr != IntPtr.Zero) Marshal.FreeHGlobal(envPtr);
    }
  }

  static void RunTerminate(string reqId, string token) {
    JobEntry entry;
    if (!Jobs.TryGetValue(token, out entry)) {
      Emit("{\"event\":\"terminated\",\"reqId\":\"" + EscapeJson(reqId) + "\",\"token\":\"" + EscapeJson(token) + "\",\"activeAfter\":0,\"ok\":true}");
      return;
    }
    IntPtr jobHandle = IntPtr.Zero;
    lock (entry.Sync) {
      entry.CancelRequested = true;
      if (entry.Starting && !entry.Closed) {
        Monitor.Wait(entry.Sync, 3000);
      }
      if (!entry.Closed && entry.Job != IntPtr.Zero) {
        TerminateJobObject(entry.Job, 1);
        jobHandle = entry.Job;
      }
    }
    uint activeAfter = 0;
    if (jobHandle != IntPtr.Zero) {
      var deadline = Environment.TickCount + 5000;
      while (true) {
        lock (entry.Sync) {
          if (entry.Closed || entry.Job == IntPtr.Zero) { activeAfter = 0; break; }
          Accounting acc;
          if (!QueryInformationJobObject(entry.Job, 1, out acc, (uint)Marshal.SizeOf(typeof(Accounting)), IntPtr.Zero)) { activeAfter = 0; break; }
          activeAfter = acc.active;
          if (activeAfter == 0) break;
          TerminateJobObject(entry.Job, 1);
        }
        if (Environment.TickCount - deadline >= 0) break;
        Thread.Sleep(15);
      }
    }
    JobEntry removed;
    Jobs.TryRemove(token, out removed);
    lock (entry.Sync) {
      if (entry.Job != IntPtr.Zero) { CloseHandle(entry.Job); entry.Job = IntPtr.Zero; }
      entry.Closed = true;
    }
    Emit("{\"event\":\"terminated\",\"reqId\":\"" + EscapeJson(reqId) + "\",\"token\":\"" + EscapeJson(token) + "\",\"activeAfter\":" + activeAfter + ",\"ok\":" + (activeAfter == 0 ? "true" : "false") + "}");
  }

  static void RunQuery(string reqId, string token) {
    JobEntry entry;
    if (!Jobs.TryGetValue(token, out entry)) {
      Emit("{\"event\":\"query\",\"reqId\":\"" + EscapeJson(reqId) + "\",\"token\":\"" + EscapeJson(token) + "\",\"exists\":false,\"activeCount\":0,\"members\":[]}");
      return;
    }
    bool exists = false;
    uint activeCount = 0;
    string members = "[]";
    lock (entry.Sync) {
      if (!entry.Closed && entry.Job != IntPtr.Zero) {
        exists = true;
        members = QueryMembersJson(entry.Job, out activeCount);
      }
    }
    Emit("{\"event\":\"query\",\"reqId\":\"" + EscapeJson(reqId) + "\",\"token\":\"" + EscapeJson(token) + "\",\"exists\":" + (exists ? "true" : "false") + ",\"activeCount\":" + activeCount + ",\"members\":" + members + "}");
  }

  static void RunRelease(string reqId, string token, bool keepAlive) {
    JobEntry entry;
    if (Jobs.TryRemove(token, out entry)) {
      lock (entry.Sync) {
        if (!entry.Closed && entry.Job != IntPtr.Zero) {
          if (keepAlive) ClearKillOnClose(entry.Job);
          CloseHandle(entry.Job);
          entry.Job = IntPtr.Zero;
        }
        entry.Closed = true;
      }
    }
    Emit("{\"event\":\"released\",\"reqId\":\"" + EscapeJson(reqId) + "\",\"token\":\"" + EscapeJson(token) + "\",\"ok\":true}");
  }

  static void CloseAllJobs(bool keepAlive) {
    foreach (var pair in Jobs.ToArray()) {
      JobEntry entry;
      if (!Jobs.TryRemove(pair.Key, out entry)) continue;
      lock (entry.Sync) {
        if (!entry.Closed && entry.Job != IntPtr.Zero) {
          if (keepAlive) ClearKillOnClose(entry.Job);
          CloseHandle(entry.Job);
          entry.Job = IntPtr.Zero;
        }
        entry.Closed = true;
      }
    }
  }

  public static void RunLoop(string ctrlInPipe, string ctrlOutPipe, string nonce) {
    IntPtr hIn = OpenPipeHandle(ctrlInPipe, 0x80000000u, false);
    IntPtr hOut = OpenPipeHandle(ctrlOutPipe, 0x40000000u, false);
    using (var inStream = new FileStream(new SafeFileHandle(hIn, true), FileAccess.Read))
    using (var outStream = new FileStream(new SafeFileHandle(hOut, true), FileAccess.Write))
    using (var reader = new StreamReader(inStream, new UTF8Encoding(false)))
    using (var writer = new StreamWriter(outStream, new UTF8Encoding(false))) {
      CtrlOut = writer;
      Emit("{\"event\":\"ready\",\"nonce\":\"" + EscapeJson(nonce) + "\"}");
      string line;
      while ((line = reader.ReadLine()) != null) {
        if (line.Length == 0) continue;
        string[] parts = line.Split(' ');
        string op = parts[0];
        if (op == "START" && parts.Length >= 7) {
          string token = parts[1];
          string cmd = Encoding.UTF8.GetString(Convert.FromBase64String(parts[2]));
          string cwd = Encoding.UTF8.GetString(Convert.FromBase64String(parts[3]));
          byte[] envBytes = parts[4] == "-" ? null : Convert.FromBase64String(parts[4]);
          string outPipe = Encoding.UTF8.GetString(Convert.FromBase64String(parts[5]));
          string errPipe = Encoding.UTF8.GetString(Convert.FromBase64String(parts[6]));
          bool watchWindowed = parts.Length >= 8 && parts[7] == "1";
          var entry = new JobEntry();
          Jobs[token] = entry;
          var worker = new Thread(() => RunStart(token, cmd, cwd, envBytes, outPipe, errPipe, watchWindowed, entry));
          worker.IsBackground = true;
          worker.Start();
        } else if (op == "UNWATCH" && parts.Length >= 2) {
          JobEntry watched;
          if (Jobs.TryGetValue(parts[1], out watched)) watched.Unwatched = true;
        } else if (op == "TERMINATE" && parts.Length >= 3) {
          string reqId = parts[1];
          string token = parts[2];
          ThreadPool.QueueUserWorkItem(_ => RunTerminate(reqId, token));
        } else if (op == "QUERY" && parts.Length >= 3) {
          string reqId = parts[1];
          string token = parts[2];
          ThreadPool.QueueUserWorkItem(_ => RunQuery(reqId, token));
        } else if (op == "RELEASE" && parts.Length >= 4) {
          string reqId = parts[1];
          string token = parts[2];
          bool keepAlive = parts[3] == "1";
          RunRelease(reqId, token, keepAlive);
        } else if (op == "QUIT") {
          bool keepAlive = parts.Length >= 2 && parts[1] == "1";
          CloseAllJobs(keepAlive);
          break;
        }
      }
    }
  }
}
`
