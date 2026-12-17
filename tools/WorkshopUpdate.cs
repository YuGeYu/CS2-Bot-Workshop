using System;
using System.IO;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Threading;
using Microsoft.Win32;
using System.Text.RegularExpressions;

// Standalone Windows updater. It runs outside the directory being swapped.
internal static class WorkshopUpdate {
    static void Move(string from, string to) {
        for (int i=0;;++i) {
            try { Directory.Move(from,to);return; }
            catch(IOException){ if(i>=24)throw; }
            catch(UnauthorizedAccessException){ if(i>=24)throw; }
            Thread.Sleep(400);
        }
    }
    static Process Start(string exe,string profile,string token) {
        var p=new ProcessStartInfo(exe) { UseShellExecute=false,WorkingDirectory=Path.GetDirectoryName(exe) };
        if(profile.Length!=0)p.Arguments="--user-data-dir=\""+profile+"\"";
        if(token!=null)p.EnvironmentVariables["RAIN_ALLEY_UPDATE_READY"]=token;
        return Process.Start(p);
    }
    static int Main(string[] a) {
        if(a.Length!=8)return 2;
        string file=a[0],digest=a[1],version=a[2],exe=a[3],stage=a[4],profile=a[5],token=a[6];
        string work=Environment.CurrentDirectory,installed=Path.GetDirectoryName(exe);
        if(!Regex.IsMatch(token,"^[0-9a-f]{32}$") || !Regex.IsMatch(digest,"^[0-9a-f]{64}$") ||
            Path.GetFileName(exe)!="CS2人机工坊.exe" || !Path.IsPathRooted(exe) ||
            Path.GetDirectoryName(stage)!=Path.GetDirectoryName(installed) ||
            !Path.GetFileName(stage).StartsWith(".rain-alley-update-") ||
            Path.GetFullPath(file)!=Path.Combine(work,digest+".exe") || profile.Contains("\""))return 3;
        string saved=installed+".update-previous-"+token.Substring(0,8);
        string ready=Path.Combine(work,"started-"+token),failure=Path.Combine(work,"install-failed.txt");
        bool exited=false,moved=false,swapped=false;
        Process child=null;
        try {
            using(var parent=Process.GetProcessById(int.Parse(a[7]))){
                File.WriteAllText(Path.Combine(work,"waiting-"+token),"ok");
                if(!parent.WaitForExit(45000))throw new Exception("Previous application still running.");
            }
            exited=true;
            using(var stream=File.Open(file,FileMode.Open,FileAccess.Read,FileShare.Read))
            using(var hash=SHA256.Create()){
                if(BitConverter.ToString(hash.ComputeHash(stream)).Replace("-","").ToLowerInvariant()!=digest)
                    throw new Exception("SHA256 mismatch.");
                var args=new ProcessStartInfo(file,"/S /RAINUPDATE /D="+stage){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=work};
                using(var setup=Process.Start(args)){
                    setup.WaitForExit();
                    if(setup.ExitCode!=0)throw new Exception("Installer error "+setup.ExitCode);
                }
            }
            var stamp=Path.Combine(stage,"rain-alley-installed-version.txt");
            var expected=version.Replace("-先行版","-ea.");
            var actual=File.ReadAllText(stamp).Trim();
            if(expected.Contains("-ea.") && actual==expected.Split('-')[0]){
                File.WriteAllText(stamp,expected);actual=expected;
            }
            if(expected!=actual || !File.Exists(Path.Combine(stage,Path.GetFileName(exe))) ||
               !File.Exists(Path.Combine(stage,"Uninstall.exe")) || !File.Exists(Path.Combine(stage,"resources","app.asar")))
                throw new Exception("Incomplete installation or incorrect version.");
            Move(installed,saved);moved=true;
            Move(stage,installed);swapped=true;
            child=Start(exe,profile,token);
            var timeout=Stopwatch.StartNew();
            while(!File.Exists(ready)){
                if(child.HasExited || timeout.Elapsed.TotalSeconds>60)throw new Exception("New application did not confirm startup.");
                Thread.Sleep(200);
            }
            try {
                using(var key=Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\RainAlleyLetters",true))
                    if(key!=null && String.Equals(key.GetValue("InstallLocation") as string,installed,StringComparison.OrdinalIgnoreCase))
                        key.SetValue("DisplayVersion",version);
            }catch{}
            try{File.Delete(file);File.Delete(failure);File.Delete(ready);}catch{}
            return 0;
        }catch(Exception e){
            var message=e.Message;
            if(moved){
                try{
                    if(child!=null&&!child.HasExited){child.Kill();child.WaitForExit(5000);}
                    if(swapped)Move(installed,stage);
                    Move(saved,installed);
                }catch(Exception restore){message+=" Backup retained at "+saved+"; "+restore.Message;}
            }
            try{File.WriteAllText(failure,message);}catch{}
            if(exited&&File.Exists(exe)&&!Directory.Exists(saved))try{Start(exe,profile,null);}catch{}
            return 1;
        }
    }
}
