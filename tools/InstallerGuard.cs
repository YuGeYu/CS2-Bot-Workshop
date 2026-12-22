using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

// Installer-only helper. Never select a process for shutdown by basename alone.
internal static class InstallerGuard {
    delegate bool Visit(IntPtr hwnd, IntPtr unused);
    [DllImport("user32.dll")] static extern bool EnumWindows(Visit callback, IntPtr unused);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr w, IntPtr l);
    const int Running = 10, Legacy = 11, Failed = 12;

    static int Scan(string exe, bool close, bool legacy) {
        int found = 0;
        int session = Process.GetCurrentProcess().SessionId;
        foreach (var p in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(exe))) {
            using (p) {
                try {
                    if (p.HasExited) continue;
                    // Retain a process handle throughout identification and shutdown.
                    var handle = p.Handle;
                    if (!String.Equals(p.MainModule.FileName, exe, StringComparison.OrdinalIgnoreCase)) continue;
                    if (p.SessionId != session) return Failed;
                    found = legacy ? Legacy : Running;
                    if (!close) continue;
                    if (legacy) {
                        // Before ea.18 WM_CLOSE only hides/minimizes. The legacy
                        // prompt explicitly asks permission to end these processes.
                        if (!p.HasExited) p.Kill();
                    } else {
                        EnumWindows(delegate(IntPtr hwnd, IntPtr unused) {
                            uint pid;
                            GetWindowThreadProcessId(hwnd, out pid);
                            if (pid == p.Id) PostMessage(hwnd, 0x8357, IntPtr.Zero, IntPtr.Zero);
                            return true;
                        }, IntPtr.Zero);
                    }
                } catch {
                    if (!p.HasExited) throw;
                }
            }
        }
        return found;
    }

    static int Main(string[] args) {
        try {
            if (args.Length != 2) return Failed;
            string exe = Path.GetFullPath(args[1]);
            if (Path.GetFileName(exe) != "CS2人机工坊.exe") return Failed;
            bool legacy = !File.Exists(Path.Combine(Path.GetDirectoryName(exe), "workshop-quit-v1.flag"));
            if (args[0] == "check") return Scan(exe, false, legacy);
            if (args[0] != (legacy ? "end-legacy" : "quit")) return Failed;
            Scan(exe, true, legacy);
            var timer = Stopwatch.StartNew();
            do {
                Thread.Sleep(250);
                if (Scan(exe, false, legacy) == 0) return 0;
            } while (timer.ElapsedMilliseconds < 12000);
        } catch { }
        return Failed;
    }
}
