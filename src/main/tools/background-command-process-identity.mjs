import path from 'node:path'
import { spawnCommandProcess } from './command-process.mjs'
import { createSanitizedChildProcessEnv } from './process-environment-policy.mjs'
import { normalizeBackgroundCommandMetadata } from '../../common/background-command-display.mjs'

function validPid(value) { return Number.isSafeInteger(value) && value > 0 && value <= 0xffffffff }

function runPowerShell(script) {
  return new Promise((resolve) => {
    const executable = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const child = spawnCommandProcess(executable, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
      windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: createSanitizedChildProcessEnv(),
    })
    let output = ''
    const timer = setTimeout(() => { child.kill(); resolve(null) }, 15_000)
    child.stdout.on('data', (data) => { if (output.length < 1_000_000) output += data.toString('utf8') })
    child.stderr.resume()
    child.once('error', () => { clearTimeout(timer); resolve(null) })
    child.once('close', (code) => {
      clearTimeout(timer)
      try { resolve(code === 0 ? JSON.parse(output.trim()) : null) } catch { resolve(null) }
    })
  })
}

// Creation time distinguishes a registered process from a later reuse of its PID. An exited process
// stays visible while any handle to it is open (for example a concurrent tree inspection), so it
// must not count as running.
export async function readBackgroundProcessIdentities(pids) {
  if (process.platform !== 'win32') return null
  const ids = [...new Set(pids.filter(validPid))]
  if (!ids.length) return {}
  return runPowerShell(`$ErrorActionPreference='Stop'; $result=@{}; foreach($number in @(${ids.join(',')})) { try { $p=[Diagnostics.Process]::GetProcessById($number); $handle=$p.Handle; if ($p.HasExited) { $result["$number"]=$null } else { $result["$number"]=$p.StartTime.ToUniversalTime().ToFileTimeUtc().ToString() }; $p.Dispose() } catch { $result["$number"]=$null } }; ConvertTo-Json -Compress $result`)
}

// Hold each verified process handle throughout the listener query. A PID reused
// after a process exits cannot supply metadata for the earlier registered job.
// ProcessName is only an executable basename; command lines and output are never read.
export async function readBackgroundProcessMetadata(processes) {
  if (process.platform !== 'win32') return null
  const expected = processes.filter((row) => validPid(row?.pid) && /^[1-9]\d{0,19}$/.test(String(row.processIdentity))).slice(0, 200)
  if (!expected.length) return []
  const table = expected.map((row) => `@{pid=${row.pid};identity='${row.processIdentity}'}`).join(',')
  const result = await runPowerShell(`$ErrorActionPreference='Stop'; $held=@(); $rows=@(); try {
    foreach($row in @(${table})) { $p=$null; try { $p=[Diagnostics.Process]::GetProcessById($row.pid); $handle=$p.Handle;
      if(-not $p.HasExited -and $p.StartTime.ToUniversalTime().ToFileTimeUtc().ToString() -eq $row.identity) { $held+=@{process=$p;pid=$row.pid;identity=$row.identity}; $p=$null }
    } catch { continue } finally { if($null -ne $p) { $p.Dispose() } } }
    if($held.Count -gt 0) {
      $listeners=@(); try { $listeners=@(Get-NetTCPConnection -State Listen -OwningProcess @($held | ForEach-Object { $_.pid }) -ErrorAction SilentlyContinue) } catch { $listeners=@() };
      foreach($row in $held) { $p=$row.process; try {
        if(-not $p.HasExited -and $p.StartTime.ToUniversalTime().ToFileTimeUtc().ToString() -eq $row.identity) {
          $name=$p.ProcessName;
          $ports=@($listeners | Where-Object { $_.OwningProcess -eq $row.pid } | Select-Object -ExpandProperty LocalPort -Unique | Sort-Object);
          if(-not $p.HasExited -and $p.StartTime.ToUniversalTime().ToFileTimeUtc().ToString() -eq $row.identity) { $rows+=@{pid=$row.pid;program=$name;ports=$ports} }
        }
      } catch { continue } }
    }
    ConvertTo-Json -Compress -InputObject @($rows)
  } finally { foreach($row in $held) { $row.process.Dispose() } }`)
  return Array.isArray(result) ? result.filter((row) => expected.some((owner) => owner.pid === row?.pid))
    .map((row) => ({ pid: row.pid, ...normalizeBackgroundCommandMetadata(row) })) : null
}

// Use held native handles for verification AND termination. A query followed by
// taskkill would re-open the PID and could terminate a newly reused process.
const WINDOWS_VERIFIED_TREE = `
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class AddomOwnedProcessTree {
  [StructLayout(LayoutKind.Sequential)] public struct Times { public uint low; public uint high; }
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct Entry {
    public uint size, usage, pid; public IntPtr heap; public uint module, threads, parent; public int priority; public uint flags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=260)] public string executable;
  }
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr handle, out Times birth, out Times exit, out Times kernel, out Times user);
  [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr handle, uint code);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll")] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern bool Process32FirstW(IntPtr snapshot, ref Entry entry);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern bool Process32NextW(IntPtr snapshot, ref Entry entry);
  [StructLayout(LayoutKind.Sequential)] public struct Basic { public IntPtr reserved, peb, reserved2, reserved3, pid, parent; }
  [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr handle, int informationClass, out Basic info, int size, out int returned);
  static long Parent(IntPtr handle) {
    Basic info; int returned;
    return NtQueryInformationProcess(handle,0,out info,Marshal.SizeOf(typeof(Basic)),out returned)==0 ? info.parent.ToInt64() : -1;
  }
  static ulong Birth(IntPtr handle) {
    Times birth, exit, kernel, user;
    if (!GetProcessTimes(handle, out birth, out exit, out kernel, out user)) return 0;
    return ((ulong)birth.high << 32) | birth.low;
  }
  static bool Collect(uint pid, ulong expected, bool terminate, Dictionary<uint,IntPtr> handles, Dictionary<uint,ulong> births, List<uint> order) {
    IntPtr snapshot=IntPtr.Zero;
    try {
      uint access=terminate ? 0x00101001u : 0x00101000u; // query, synchronize, optionally terminate
      var root=OpenProcess(access, false, pid);
      if (root==IntPtr.Zero) return false;
      handles.Add(pid,root); births.Add(pid,Birth(root)); order.Add(pid);
      if (births[pid]!=expected || WaitForSingleObject(root,0)!=258) return false;
      snapshot=CreateToolhelp32Snapshot(2,0);
      if (snapshot==new IntPtr(-1)) return false;
      var entries=new List<Entry>(); var item=new Entry(); item.size=(uint)Marshal.SizeOf(item);
      if (!Process32FirstW(snapshot,ref item)) return false;
      do { entries.Add(item); } while(Process32NextW(snapshot,ref item));
      bool changed=true;
      while(changed) {
        changed=false;
        foreach(var entry in entries) {
          if(handles.ContainsKey(entry.pid) || !handles.ContainsKey(entry.parent)) continue;
          // A live held parent cannot have had its ID reused. A child older than
          // that parent belongs to an earlier incarnation and must be ignored.
          if(WaitForSingleObject(handles[entry.parent],0)!=258) continue;
          var child=OpenProcess(access,false,entry.pid);
          if(child==IntPtr.Zero) continue;
          var birth=Birth(child);
          // Snapshot PIDs can be reused before OpenProcess. Re-check ancestry
          // through the held child handle, never through a second PID lookup.
          if(birth==0 || birth<births[entry.parent] || Parent(child)!=entry.parent || WaitForSingleObject(handles[entry.parent],0)!=258) { CloseHandle(child); continue; }
          handles.Add(entry.pid,child); births.Add(entry.pid,birth); order.Add(entry.pid); changed=true;
        }
      }
      return true;
    } finally {
      if(snapshot!=IntPtr.Zero && snapshot!=new IntPtr(-1)) CloseHandle(snapshot);
    }
  }
  public static string Inspect(uint pid, ulong expected) {
    var handles=new Dictionary<uint,IntPtr>(); var births=new Dictionary<uint,ulong>(); var order=new List<uint>();
    try {
      if(!Collect(pid,expected,false,handles,births,order)) return "[]";
      var rows=new List<string>();
      foreach(var number in order) rows.Add("{\\"pid\\":"+number+",\\"processIdentity\\":\\""+births[number]+"\\"}");
      return "["+String.Join(",",rows.ToArray())+"]";
    } finally { foreach(var handle in handles.Values) CloseHandle(handle); }
  }
  public static bool Stop(uint pid, ulong expected) {
    var handles=new Dictionary<uint,IntPtr>(); var births=new Dictionary<uint,ulong>(); var order=new List<uint>();
    try {
      if(!Collect(pid,expected,true,handles,births,order)) return false;
      bool stopped=true;
      for(int i=order.Count-1;i>=0;i--) {
        var handle=handles[order[i]];
        if(WaitForSingleObject(handle,0)==258 && !TerminateProcess(handle,1)) stopped=false;
      }
      return stopped;
    } finally {
      foreach(var handle in handles.Values) CloseHandle(handle);
    }
  }
}`

export async function stopVerifiedBackgroundProcess(pid, identity) {
  if (process.platform !== 'win32' || !validPid(pid) || !/^[1-9]\d{0,19}$/.test(String(identity))) return false
  const result = await runPowerShell(`$ErrorActionPreference='Stop'; Add-Type -TypeDefinition @'\n${WINDOWS_VERIFIED_TREE}\n'@\n[AddomOwnedProcessTree]::Stop([uint32]${pid}, [uint64]${identity}) | ConvertTo-Json -Compress`)
  return result === true
}

export async function readBackgroundProcessTree(pid, identity) {
  return readBackgroundProcessTrees([{ pid, processIdentity: identity }])
}

const TREE_ROOTS_PER_CALL = 50
const treeRootKey = (row) => `${row.pid}:${row.processIdentity}`

// Each verified root's owned tree, keyed "pid:identity", from one PowerShell call per 50 roots: the
// type is compiled once per call, so many roots cost about as much as one. An exited root maps to [].
export async function readBackgroundProcessTreesByRoot(rows = []) {
  if (process.platform !== 'win32') return null
  const roots = [...new Map((Array.isArray(rows) ? rows : [])
    .filter((row) => validPid(row?.pid) && /^[1-9]\d{0,19}$/.test(String(row?.processIdentity)))
    .map((row) => [treeRootKey(row), { pid: row.pid, processIdentity: String(row.processIdentity) }])).values()]
  if (!roots.length) return null
  const trees = new Map()
  for (let index = 0; index < roots.length; index += TREE_ROOTS_PER_CALL) {
    const chunk = roots.slice(index, index + TREE_ROOTS_PER_CALL)
    // Each Inspect call already returns a JSON array; join them as an array of arrays, in call order.
    const calls = chunk
      .map((row) => `$trees += [AddomOwnedProcessTree]::Inspect([uint32]${row.pid}, [uint64]${row.processIdentity})`)
      .join('; ')
    const result = await runPowerShell(`$ErrorActionPreference='Stop'; Add-Type -TypeDefinition @'\n${WINDOWS_VERIFIED_TREE}\n'@\n$trees=@(); ${calls}; '[' + ($trees -join ',') + ']'`)
    if (!Array.isArray(result) || result.length !== chunk.length) return null
    chunk.forEach((row, at) => trees.set(treeRootKey(row), (Array.isArray(result[at]) ? result[at] : []).filter((entry) => validPid(entry?.pid))))
  }
  return trees
}

/**
 * The verified trees of several owned processes, merged. After a shell exits, a job's processes are
 * siblings (the server and its console host), so walking only one of them misses the others.
 */
export async function readBackgroundProcessTrees(rows = []) {
  const trees = await readBackgroundProcessTreesByRoot(rows)
  if (!trees) return null
  const byPid = new Map()
  for (const row of [...trees.values()].flat()) if (!byPid.has(row.pid)) byPid.set(row.pid, row)
  return [...byPid.values()]
}

/**
 * Stops every verified process tree, 50 roots per call, then reads which processes still run. Stop
 * re-checks each identity through a held handle, so a process an earlier tree stop already ended,
 * or whose PID was reused, is skipped there. Returns the identities read after the stop, or null when that read fails.
 */
export async function stopVerifiedBackgroundProcessRows(processes = []) {
  if (process.platform !== 'win32') return null
  const rows = processes.filter((row) => validPid(row?.pid) && /^[1-9]\d{0,19}$/.test(String(row?.processIdentity)))
  for (let index = 0; index < rows.length; index += TREE_ROOTS_PER_CALL) {
    const calls = rows.slice(index, index + TREE_ROOTS_PER_CALL)
      .map((row) => `[void][AddomOwnedProcessTree]::Stop([uint32]${row.pid}, [uint64]${row.processIdentity})`)
      .join('; ')
    // A failed call does not decide anything: the read below shows which processes still run.
    await runPowerShell(`$ErrorActionPreference='Stop'; Add-Type -TypeDefinition @'\n${WINDOWS_VERIFIED_TREE}\n'@\n${calls}; 'true'`)
  }
  return readBackgroundProcessIdentities(processes.map((row) => row.pid))
}

export async function stopVerifiedBackgroundProcesses(processes) {
  if (process.platform !== 'win32' || !processes.length) return false
  const remaining = await stopVerifiedBackgroundProcessRows(processes)
  return !!remaining && processes.every((row) => remaining[row.pid] !== row.processIdentity)
}
