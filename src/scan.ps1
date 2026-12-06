# Lists the programs that have a window and which one is in front. Prints one JSON line every 2 seconds.
# Runs only while Rewinder needs it (game detection or per-app sound). Nothing is sent anywhere.
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class CF {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct MI { public int cb; public RECT mon; public RECT work; public int flags; }
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, uint flags, System.Text.StringBuilder name, ref uint size);
  // Works for games protected by anti-cheat, where reading the process's modules is refused.
  public static string Exe(int pid) {
    IntPtr h = OpenProcess(0x1000, false, (uint)pid); if (h == IntPtr.Zero) return "";
    try { var sb = new System.Text.StringBuilder(1024); uint n = 1024; return QueryFullProcessImageName(h, 0, sb, ref n) ? sb.ToString() : ""; } finally { CloseHandle(h); }
  }
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MI mi);
  public static void Aware() { try { SetProcessDPIAware(); } catch (Exception) {} }
  public static uint Front() { IntPtr h = GetForegroundWindow(); if (h == IntPtr.Zero) return 0; uint pid; GetWindowThreadProcessId(h, out pid); return pid; }
  public static string Rect(long handle) {
    IntPtr h = new IntPtr(handle); RECT r;
    if (!GetWindowRect(h, out r)) return "";
    MI mi = new MI(); mi.cb = Marshal.SizeOf(typeof(MI));
    bool full = false;
    IntPtr m = MonitorFromWindow(h, 2);
    if (GetMonitorInfo(m, ref mi)) full = r.L <= mi.mon.L && r.T <= mi.mon.T && r.R >= mi.mon.R && r.B >= mi.mon.B;
    return r.L + "|" + r.T + "|" + r.R + "|" + r.B + "|" + (full ? 1 : 0);
  }
}
"@
[CF]::Aware()
while ($true) {
  $front = [CF]::Front()
  $list = New-Object System.Collections.ArrayList
  foreach ($p in (Get-Process)) {
    if ($p.MainWindowHandle -ne [IntPtr]::Zero) {
      $path = ''
      try { $path = $p.Path } catch {}
      if (-not $path) { try { $path = [CF]::Exe([int]$p.Id) } catch {} }
      [void]$list.Add([pscustomobject]@{ pid = [int]$p.Id; name = $p.ProcessName; title = $p.MainWindowTitle; hwnd = [int64]$p.MainWindowHandle; path = $path; rect = [CF]::Rect([int64]$p.MainWindowHandle) })
    }
  }
  $o = [pscustomobject]@{ fg = [int]$front; procs = @($list) }
  [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 4))
  [Console]::Out.Flush()
  Start-Sleep -Seconds 2
}
