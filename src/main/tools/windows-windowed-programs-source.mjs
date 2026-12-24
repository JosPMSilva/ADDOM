// C# shared by the foreground and background command hosts. PowerShell starts a windowed (GUI
// subsystem) program without waiting for it, and drops its exit code; Command Prompt and Git Bash
// wait. This class finds the ones the command's shell started directly and keeps a handle on each,
// so their exit codes stay readable. The host source must import System, System.Collections.Generic,
// System.ComponentModel, System.IO, System.Runtime.InteropServices and System.Text.
export const WINDOWED_PROGRAMS_CS = String.raw`
public sealed class AddomWindowedPrograms : IDisposable {
  public class Program { public uint Pid; public string Name; public IntPtr Handle; }
  [StructLayout(LayoutKind.Sequential)] struct PortAssociation { public IntPtr key, port; }
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct ProcessRow {
    public uint size, usage, pid; public UIntPtr heap; public uint module, threads, parentPid; public int priority; public uint flags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=260)] public string file;
  }
  delegate bool WindowCallback(IntPtr window, IntPtr data);
  [DllImport("kernel32.dll", SetLastError=true)] static extern IntPtr CreateIoCompletionPort(IntPtr file, IntPtr port, UIntPtr key, uint threads);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetQueuedCompletionStatus(IntPtr port, out uint message, out UIntPtr key, out IntPtr data, uint milliseconds);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job, int kind, ref PortAssociation association, uint size);
  [DllImport("kernel32.dll", SetLastError=true)] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool Process32FirstW(IntPtr snapshot, ref ProcessRow row);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool Process32NextW(IntPtr snapshot, ref ProcessRow row);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr handle, uint flags, StringBuilder path, ref uint size);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetExitCodeProcess(IntPtr process, out uint code);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("user32.dll")] static extern bool EnumWindows(WindowCallback callback, IntPtr data);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);

  public readonly List<Program> Started = new List<Program>();
  IntPtr port = IntPtr.Zero;

  // The job's completion port names every process as it starts, so even one that ends at once is seen.
  // Call it while the job is still empty.
  public AddomWindowedPrograms(IntPtr job) {
    port = CreateIoCompletionPort(new IntPtr(-1), IntPtr.Zero, UIntPtr.Zero, 1);
    if (port == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
    var association = new PortAssociation();
    association.key = job;
    association.port = port;
    if (!SetInformationJobObject(job, 7, ref association, (uint)Marshal.SizeOf(typeof(PortAssociation)))) {
      int error = Marshal.GetLastWin32Error();
      Dispose();
      throw new Win32Exception(error);
    }
  }

  static bool IsWindowed(string path) {
    try {
      using (var file = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
      using (var reader = new BinaryReader(file)) {
        file.Position = 0x3c;
        file.Position = reader.ReadInt32() + 0x5c;
        return reader.ReadUInt16() == 2; // IMAGE_SUBSYSTEM_WINDOWS_GUI
      }
    } catch (IOException) { return false; } catch (UnauthorizedAccessException) { return false; } catch (ArgumentException) { return false; }
  }

  static uint ParentPid(uint pid) {
    IntPtr snapshot = CreateToolhelp32Snapshot(2, 0);
    if (snapshot == new IntPtr(-1)) return 0;
    try {
      var row = new ProcessRow();
      row.size = (uint)Marshal.SizeOf(typeof(ProcessRow));
      for (bool more = Process32FirstW(snapshot, ref row); more; more = Process32NextW(snapshot, ref row)) {
        if (row.pid == pid) return row.parentPid;
      }
      return 0;
    } finally { CloseHandle(snapshot); }
  }

  void Add(uint pid, uint shellPid) {
    if (pid == shellPid) return;
    IntPtr handle = OpenProcess(0x00101000u, false, pid);
    if (handle == IntPtr.Zero) return;
    var path = new StringBuilder(1024);
    uint length = (uint)path.Capacity;
    if (QueryFullProcessImageName(handle, 0, path, ref length) && IsWindowed(path.ToString()) && ParentPid(pid) == shellPid) {
      Started.Add(new Program { Pid = pid, Name = Path.GetFileNameWithoutExtension(path.ToString()), Handle = handle });
    } else {
      CloseHandle(handle);
    }
  }

  // Waits up to the given time for the job's next message; false when none came.
  public bool ReadMessage(uint shellPid, uint milliseconds) {
    uint message; UIntPtr key; IntPtr data;
    if (!GetQueuedCompletionStatus(port, out message, out key, out data, milliseconds)) return false;
    if (message == 6) Add(unchecked((uint)data.ToInt64()), shellPid); // JOB_OBJECT_MSG_NEW_PROCESS
    return true;
  }

  public static bool IsRunning(Program program) { return WaitForSingleObject(program.Handle, 0) == 258; }

  public static int ExitCode(Program program) {
    uint code = 0;
    GetExitCodeProcess(program.Handle, out code);
    return unchecked((int)code);
  }

  public bool ShowsWindow() {
    bool found = false;
    EnumWindows((window, data) => {
      uint pid;
      GetWindowThreadProcessId(window, out pid);
      if (IsWindowVisible(window) && Started.Exists(program => program.Pid == pid)) found = true;
      return !found;
    }, IntPtr.Zero);
    return found;
  }

  public void Dispose() {
    foreach (var program in Started) CloseHandle(program.Handle);
    Started.Clear();
    if (port != IntPtr.Zero) { CloseHandle(port); port = IntPtr.Zero; }
  }
}
`
