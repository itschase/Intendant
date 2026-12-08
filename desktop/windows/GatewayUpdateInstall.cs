using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

internal static class GatewayUpdateInstall {
  internal const string MutexName="Local\\IntendantGatewayTray";
  const string Exe="Intendant Gateway.exe";
  const string Helper="Intendant Update Helper.exe";
  const string Staging="Updates";

  internal static string RuntimeFor(string root, Version version) {
    string candidate=Path.Combine(root,"Runtime-"+version);
    return Directory.Exists(candidate) ? RequirePlainDirectory(candidate) : Path.Combine(root,"Runtime");
  }

  static string RequirePlainDirectory(string path) {
    if ((File.GetAttributes(path) & (FileAttributes.Directory|FileAttributes.ReparsePoint)) != FileAttributes.Directory)
      throw new IOException("Update folder unavailable.");
    return path;
  }

  static void RequirePlainFile(string path) {
    if ((File.GetAttributes(path) & (FileAttributes.Directory|FileAttributes.ReparsePoint))!=0)
      throw new IOException("Update file unavailable.");
  }

  internal static void Begin(string root, GatewayUpdates.Release release, byte[] bytes) {
    LaunchHelper(CreateStage(root,release,bytes),release.Version,release.Digest,false);
  }

  static string CreateStage(string root, GatewayUpdates.Release release, byte[] bytes) {
    GatewayUpdates.Verify(release,bytes);
    string id=Guid.NewGuid().ToString("N");
    RequirePlainDirectory(root);
    string parent=RequirePlainDirectory(Directory.CreateDirectory(Path.Combine(root,Staging)).FullName);
    string work=RequirePlainDirectory(Directory.CreateDirectory(Path.Combine(parent,id)).FullName);
    string current=Path.Combine(root,Exe);
    RequirePlainFile(current);
    string package=Path.Combine(work,"verified.zip");
    using(var file=new FileStream(package,FileMode.CreateNew,FileAccess.Write,FileShare.None))
      file.Write(bytes,0,bytes.Length);
    string helper=Path.Combine(work,Helper);
    File.Copy(current,helper,false);
    return work;
  }

  static void LaunchHelper(string work,Version version,string digest,bool hidden) {
    string helper=Path.Combine(work,Helper);
    RequirePlainFile(helper);
    string args="--apply-staged "+Path.GetFileName(work)+" "+version+" "+digest+(hidden?" tray":"");
    using(var process=Process.Start(new ProcessStartInfo(helper,args){
      WorkingDirectory=work,UseShellExecute=false,CreateNoWindow=true
    })) {
      if(process==null)throw new IOException("Update helper unavailable.");
    }
  }

  static readonly byte[] PendingEntropy=Encoding.UTF8.GetBytes("Intendant Gateway update staging v1");
  static string PendingPath(string parent,Version version) { return Path.Combine(parent,"pending-"+version); }
  static string AttemptedPath(string parent,Version version) { return Path.Combine(parent,"attempted-"+version); }
  static string CheckedStaging(string root) {
    RequirePlainDirectory(root);
    return RequirePlainDirectory(Directory.CreateDirectory(Path.Combine(root,Staging)).FullName);
  }

  internal static bool ShouldStage(string root,Version version) {
    string parent=CheckedStaging(root);
    return !File.Exists(PendingPath(parent,version)) && !File.Exists(AttemptedPath(parent,version));
  }

  internal static void SavePending(string root, GatewayUpdates.Release release,byte[] bytes) {
    string parent=CheckedStaging(root);
    if(!ShouldStage(root,release.Version))return;
    string work=CreateStage(root,release,bytes);
    byte[] marker=ProtectedData.Protect(Encoding.UTF8.GetBytes(Path.GetFileName(work)+"\n"+release.Digest),PendingEntropy,DataProtectionScope.CurrentUser);
    string tmp=Path.Combine(work,"pending.tmp");
    using(var write=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
      write.Write(marker,0,marker.Length);write.Flush(true);
    }
    File.Move(tmp,PendingPath(parent,release.Version));
  }

  sealed class Pending {
    internal string Work,Digest;
    internal Version Version;
  }

  // Consume exactly once before launching the helper. No network requests block normal startup.
  internal static bool TryApplyPending(string root,Version installed,bool hidden) {
    var pending=TryClaimPending(root,installed);
    if(pending==null)return false;
    try {
      LaunchHelper(pending.Work,pending.Version,pending.Digest,hidden);
      return true;
    } catch(Exception ex) {
      if(ex is IOException || ex is UnauthorizedAccessException || ex is System.ComponentModel.Win32Exception)return false;
      throw;
    }
  }

  static Pending TryClaimPending(string root,Version installed) {
    if(!Directory.Exists(Path.Combine(root,Staging)))return null;
    try {
      string parent=CheckedStaging(root), selected=null;
      Version newest=installed;
      int files=0;
      foreach(string file in Directory.EnumerateFiles(parent,"pending-*")) {
        if(++files>32)return null;
        Version next=GatewayUpdates.Stable("windows-gateway-v"+Path.GetFileName(file).Substring(8));
        if(next!=null && next>newest && !File.Exists(AttemptedPath(parent,next))) {
          newest=next;selected=file;
        }
      }
      if(selected==null)return null;
      RequirePlainFile(selected);
      if(new FileInfo(selected).Length>4096)return null;
      string[] marker=Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(selected),PendingEntropy,DataProtectionScope.CurrentUser)).Split('\n');
      if(marker.Length!=2 || !IsId(marker[0]) || !Regex.IsMatch(marker[1],@"\A[0-9a-f]{64}\z"))return null;
      string work=RequirePlainDirectory(Path.Combine(parent,marker[0]));
      RequirePlainFile(Path.Combine(work,"verified.zip"));
      File.Move(selected,AttemptedPath(parent,newest));
      return new Pending{ Work=work,Version=newest,Digest=marker[1] };
    } catch(Exception ex) {
      if(ex is IOException || ex is UnauthorizedAccessException || ex is CryptographicException ||
         ex is System.ComponentModel.Win32Exception)return null;
      throw;
    }
  }

  internal static bool IsId(string value) { return value!=null && Regex.IsMatch(value,@"\A[0-9a-f]{32}\z"); }
  static string ReadyEvent(string id) { return "Local\\IntendantGatewayUpdateReady-"+id; }
  internal static void SignalReady(string id) {
    if(!IsId(id))return;
    try { using(var ready=EventWaitHandle.OpenExisting(ReadyEvent(id)))ready.Set(); }
    catch(WaitHandleCannotBeOpenedException){}
  }
  static Process Launch(string exe,string root,string args) {
    return Process.Start(new ProcessStartInfo(exe,args){WorkingDirectory=root,UseShellExecute=false});
  }

  internal static int Apply(string work,string[] args) { return ApplyCore(work,args,0); }
  static int ApplyCore(string work,string[] args,int fixture) {
    bool hidden=args.Length==5 && args[4]=="tray";
    if((!hidden && args.Length!=4) || !IsId(args[1]) || !Regex.IsMatch(args[3],@"\A[0-9a-f]{64}\z"))return 2;
    Version version=GatewayUpdates.Stable("windows-gateway-v"+args[2]);
    if(version==null)return 2;
    var location=new DirectoryInfo(work);
    if(location.Name!=args[1] || location.Parent==null || location.Parent.Name!=Staging || location.Parent.Parent==null)return 2;
    string root=location.Parent.Parent.FullName, current=Path.Combine(root,Exe);
    string backup=Path.Combine(location.FullName,"previous.exe"), next=Path.Combine(location.FullName,"candidate.exe");
    string freshRuntime=Path.Combine(root,"Runtime-"+version), workRuntime=Path.Combine(location.FullName,"Runtime");
    string package=Path.Combine(location.FullName,"verified.zip");
    bool lockHeld=false, replaced=false, committed=false, runtimeMoved=false;
    Process launched=null;
    using(var gate=new Mutex(false,MutexName+(fixture==0?"":"UpdateFixture")))
    using(var ready=new EventWaitHandle(false,EventResetMode.ManualReset,ReadyEvent(args[1]))) {
      try {
        lockHeld=Acquire(gate,TimeSpan.FromSeconds(25));
        if(!lockHeld)return 3;
        RequirePlainDirectory(root); RequirePlainDirectory(location.Parent.FullName); RequirePlainDirectory(location.FullName);
        RequirePlainFile(package); RequirePlainFile(current);
        Version installed=AssemblyName.GetAssemblyName(current).Version;
        if(version<=new Version(installed.Major,installed.Minor,installed.Build))throw new InvalidDataException();
        if(Directory.Exists(freshRuntime) || File.Exists(freshRuntime))throw new IOException("Update runtime already exists.");
        var info=new FileInfo(package);
        if(info.Length<=0 || info.Length>GatewayUpdates.PackageLimit)throw new InvalidDataException();
        var bytes=File.ReadAllBytes(package);
        GatewayUpdates.Verify(new GatewayUpdates.Release{ Size=bytes.Length,Digest=args[3]},bytes);
        Stage(bytes,workRuntime,next);
        if(AssemblyName.GetAssemblyName(next).Version!=new Version(version.Major,version.Minor,version.Build,0))
          throw new InvalidDataException();
        Directory.Move(workRuntime,freshRuntime);
        runtimeMoved=true;
        Swap(next,current,backup);
        replaced=true;
        gate.ReleaseMutex();lockHeld=false;
        launched=Launch(current,root,fixture==0?"--updated "+args[1]+(hidden?" tray":""):"--probe-update "+(fixture==1?args[1]:"invalid"));
        if(launched==null || !ready.WaitOne(TimeSpan.FromSeconds(15)) || launched.HasExited)throw new IOException("Updated app did not open.");
        committed=true;
        return 0;
      } catch(Exception) {
        bool restored=false;
        try {
          if(launched!=null && !launched.HasExited) { launched.Kill(); launched.WaitForExit(5000); }
          if(!lockHeld)lockHeld=Acquire(gate,TimeSpan.FromSeconds(5));
          if(!lockHeld && replaced)throw new IOException("Could not regain update lock.");
          if(lockHeld && replaced){ Rollback(backup,current); restored=true; }
          if(lockHeld && runtimeMoved)RemoveRuntime(freshRuntime);
          if(lockHeld) { gate.ReleaseMutex();lockHeld=false; if(fixture==0)using(var previous=Launch(current,root,hidden?"--tray":"")){} }
        } catch(Exception) {
          if(fixture==0)MessageBox.Show("Intendant Gateway could not restore the previous version. Keep the Updates folder and contact your operator.","Intendant Gateway");
          return 4;
        }
        if(fixture==0)MessageBox.Show(restored?"The update didn't start. The previous version was restored.":"The update could not be installed. The installed version was not changed.","Intendant Gateway");
        return 1;
      } finally {
        if(launched!=null)launched.Dispose();
        if(lockHeld)gate.ReleaseMutex();
        if(committed)TryDelete(package);
      }
    }
  }

  static void RemoveRuntime(string directory) {
    RequirePlainDirectory(directory);
    foreach(var name in new[]{"Intendant.ico","Intendant-logo.png","intendant-community-gateway.mjs"}) {
      string file=Path.Combine(directory,name);
      RequirePlainFile(file);
      TryDelete(file);
    }
    Directory.Delete(directory);
  }

  internal static int Probe(string root, Version version, string id) {
    if(!IsId(id))return 2;
    try {
      string runtime=RequirePlainDirectory(Path.Combine(root,"Runtime-"+version));
      foreach(var name in new[]{"Intendant.ico","Intendant-logo.png","intendant-community-gateway.mjs"})
        RequirePlainFile(Path.Combine(runtime,name));
      SignalReady(id);Thread.Sleep(2500);
      return 0;
    } catch(IOException) { return 1; }
  }

  static bool Acquire(Mutex gate,TimeSpan duration) {
    try { return gate.WaitOne(duration); } catch(AbandonedMutexException) { return true; }
  }
  static void TryDelete(string path) {
    try { File.Delete(path); } catch(IOException) {} catch(UnauthorizedAccessException) {}
  }

  static void Stage(byte[] bytes,string runtime,string executable) {
    RequirePlainDirectory(Directory.CreateDirectory(runtime).FullName);
    using(var zip=new ZipArchive(new MemoryStream(bytes,false),ZipArchiveMode.Read)) {
      foreach(var item in zip.Entries) {
        string output;
        switch(item.FullName) {
          case Exe: output=executable; break;
          case "Runtime/Intendant.ico": output=Path.Combine(runtime,"Intendant.ico"); break;
          case "Runtime/Intendant-logo.png": output=Path.Combine(runtime,"Intendant-logo.png"); break;
          case "Runtime/intendant-community-gateway.mjs": output=Path.Combine(runtime,"intendant-community-gateway.mjs"); break;
          case "START HERE.txt": continue;
          default: throw new InvalidDataException();
        }
        using(var read=item.Open())
        using(var write=new FileStream(output,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
          read.CopyTo(write);
          write.Flush(true);
        }
      }
    }
  }

  static void Swap(string next,string current,string backup) {
    File.Replace(next,current,backup,false);
  }

  static void Rollback(string backup,string current) {
    File.Replace(backup,current,null,false);
  }

  internal static void SelfTest(string state) {
    string fixture=Directory.CreateDirectory(Path.Combine(state,"update-test-"+Guid.NewGuid().ToString("N"))).FullName;
    string live=Path.Combine(fixture,Exe), next=Path.Combine(fixture,"next.exe"), backup=Path.Combine(fixture,"previous.exe");
    string untouched=Path.Combine(fixture,"credential-fixture");
    File.WriteAllText(live,"current");File.WriteAllText(next,"candidate");File.WriteAllText(untouched,"untouched");
    try {
      Swap(next,live,backup);
      if(File.ReadAllText(live)!="candidate" || File.ReadAllText(backup)!="current")throw new Exception("Atomic update fixture failed");
      Rollback(backup,live);
      if(File.ReadAllText(live)!="current" || File.ReadAllText(untouched)!="untouched")throw new Exception("Atomic rollback fixture failed");
    } finally {
      TryDelete(live); TryDelete(next); TryDelete(backup); TryDelete(untouched);
      Directory.Delete(fixture);
    }
  }
}
