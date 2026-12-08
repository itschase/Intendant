using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

internal static class GatewayUpdates {
  const string Repo = "itschase/Intendant";
  const string Prefix = "windows-gateway-v";
  internal const int PackageLimit = 12 * 1024 * 1024;
  static readonly Uri Releases = new Uri("https://api.github.com/repos/" + Repo + "/releases?per_page=30");
  static readonly HashSet<string> PackageFiles = new HashSet<string>(StringComparer.Ordinal) {
    "Intendant Gateway.exe", "START HERE.txt", "Runtime/Intendant.ico", "Runtime/Intendant-logo.png",
    "Runtime/intendant-community-gateway.mjs"
  };

  internal sealed class Release {
    internal Version Version;
    internal string FileName, Digest;
    internal int Size;
    internal Uri Download;
  }

  internal static Version Stable(string tag) {
    Version result;
    return tag != null && Regex.IsMatch(tag, @"\Awindows-gateway-v(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\z") &&
      Version.TryParse(tag.Substring(Prefix.Length), out result) &&
      result.Major <= 65534 && result.Minor <= 65534 && result.Build <= 65534 ? result : null;
  }

  static object Value(Dictionary<string,object> obj, string key) {
    object value;
    return obj.TryGetValue(key, out value) ? value : null;
  }

  static Release Select(string json, Version current) {
    object[] list = new JavaScriptSerializer { MaxJsonLength = 1024 * 1024, RecursionLimit = 20 }.Deserialize<object[]>(json);
    if (list == null || list.Length > 30) throw new InvalidDataException();
    Dictionary<string,object> best = null;
    Version newest = current;
    foreach (var item in list) {
      var release = item as Dictionary<string,object>;
      if (release == null || !Object.Equals(Value(release,"draft"),false) || !Object.Equals(Value(release,"prerelease"),false)) continue;
      Version version = Stable(Value(release,"tag_name") as string);
      if (version != null && version > newest) { newest = version; best = release; }
    }
    if (best == null) return null;
    string file = "Intendant-Gateway-Windows-x64-v" + newest + ".zip";
    string expected = "https://github.com/" + Repo + "/releases/download/" + Prefix + newest + "/" + file;
    var assets = Value(best, "assets") as System.Collections.IList;
    Release selected = null;
    if (assets != null) foreach (var item in assets) {
      var asset = item as Dictionary<string,object>;
      if (asset == null || !String.Equals(Value(asset,"name") as string,file,StringComparison.Ordinal)) continue;
      string digest = Value(asset,"digest") as string;
      object size = Value(asset,"size");
      if (selected != null || !String.Equals(Value(asset,"browser_download_url") as string,expected,StringComparison.Ordinal) ||
          !String.Equals(Value(asset,"state") as string,"uploaded",StringComparison.Ordinal) || !(size is int) ||
          (int)size < 1 || (int)size > PackageLimit || digest == null || !Regex.IsMatch(digest,@"\Asha256:[a-f0-9]{64}\z"))
        throw new InvalidDataException();
      selected = new Release { Version = newest, FileName = file, Digest = digest.Substring(7), Size = (int)size, Download = new Uri(expected) };
    }
    if (selected == null) throw new InvalidDataException();
    return selected;
  }

  static bool SafeRedirect(Uri destination) {
    return destination != null && destination.IsAbsoluteUri && destination.Scheme == "https" &&
      destination.IsDefaultPort && String.IsNullOrEmpty(destination.UserInfo) &&
      String.IsNullOrEmpty(destination.Fragment) &&
      String.Equals(destination.Host,"release-assets.githubusercontent.com",StringComparison.Ordinal);
  }

  static async Task<byte[]> Read(HttpClient http, Uri uri, int limit, bool download, CancellationToken ct) {
    for (int step = 0; step < 2; step++) {
      using (var response = await http.GetAsync(uri,HttpCompletionOption.ResponseHeadersRead,ct).ConfigureAwait(false)) {
        int status = (int)response.StatusCode;
        if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
          if (!download || step != 0 || !SafeRedirect(response.Headers.Location)) throw new InvalidDataException();
          uri = response.Headers.Location;
          continue;
        }
        if (response.StatusCode != HttpStatusCode.OK) throw new HttpRequestException();
        if (response.Content.Headers.ContentLength > limit) throw new InvalidDataException();
        using (var stream = await response.Content.ReadAsStreamAsync().ConfigureAwait(false))
        using (var result = new MemoryStream()) {
          // Dispose the stream at the deadline even on Framework HTTP implementations that ignore read cancellation.
          using (ct.Register(() => stream.Dispose())) {
            var buffer = new byte[16384];
            int n;
            while ((n = await stream.ReadAsync(buffer,0,buffer.Length,ct).ConfigureAwait(false)) > 0) {
              if (result.Length + n > limit) throw new InvalidDataException();
              result.Write(buffer,0,n);
            }
            ct.ThrowIfCancellationRequested();
          }
          return result.ToArray();
        }
      }
    }
    throw new InvalidDataException();
  }

  static HttpClient MakeClient() {
    var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false, UseDefaultCredentials = false, SslProtocols = System.Security.Authentication.SslProtocols.Tls12 });
    client.DefaultRequestHeaders.UserAgent.ParseAdd("IntendantGateway-Windows-Updater/1");
    return client;
  }

  internal static async Task<Release> Check(Version current, CancellationToken stop) {
    using (var ct = CancellationTokenSource.CreateLinkedTokenSource(stop))
    using (var client = MakeClient()) {
      ct.CancelAfter(TimeSpan.FromSeconds(15));
      client.DefaultRequestHeaders.Accept.ParseAdd("application/vnd.github+json");
      client.DefaultRequestHeaders.Add("X-GitHub-Api-Version","2022-11-28");
      return Select(Encoding.UTF8.GetString(await Read(client,Releases,1024*1024,false,ct.Token).ConfigureAwait(false)),current);
    }
  }

  internal static async Task<byte[]> Prepare(Release release, CancellationToken stop) {
    using (var ct = CancellationTokenSource.CreateLinkedTokenSource(stop))
    using (var client = MakeClient()) {
      ct.CancelAfter(TimeSpan.FromSeconds(45));
      var bytes = await Read(client,release.Download,release.Size,true,ct.Token).ConfigureAwait(false);
      Verify(release,bytes);
      return bytes;
    }
  }

  internal static void Verify(Release release,byte[] bytes) {
    if (bytes.Length != release.Size) throw new InvalidDataException();
    using (var sha = SHA256.Create()) {
      string hash = BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();
      if (!String.Equals(hash,release.Digest,StringComparison.Ordinal)) throw new InvalidDataException();
    }
    var seen = new HashSet<string>(StringComparer.Ordinal);
    long total = 0;
    using (var zip = new ZipArchive(new MemoryStream(bytes,false),ZipArchiveMode.Read)) {
      if (zip.Entries.Count != PackageFiles.Count) throw new InvalidDataException();
      foreach (var entry in zip.Entries) {
        int attributes = entry.ExternalAttributes;
        int unixType = (attributes >> 16) & 0xF000;
        if (!PackageFiles.Contains(entry.FullName) || !seen.Add(entry.FullName) ||
            (unixType != 0 && unixType != 0x8000) || (attributes & 0x410) != 0 ||
            entry.Length <= 0 || entry.Length > PackageLimit || entry.CompressedLength <= 0)
          throw new InvalidDataException();
        total += entry.Length;
        if (total > PackageLimit) throw new InvalidDataException();
        using (var stream = entry.Open()) {
          var buffer = new byte[16384];
          long size = 0;
          int n;
          while ((n = stream.Read(buffer,0,buffer.Length)) > 0) {
            size += n;
            if (size > entry.Length) throw new InvalidDataException();
          }
          if (size != entry.Length) throw new InvalidDataException();
        }
      }
    }
  }

  internal static void SelfTest() {
    var current = new Version(1,0,1);
    const string newer = "windows-gateway-v1.10.0";
    const string file = "Intendant-Gateway-Windows-x64-v1.10.0.zip";
    const string marker = "https://github.com/itschase/Intendant/releases/download/" + newer + "/" + file;
    var fake = new JavaScriptSerializer();
    var asset = new Dictionary<string,object> { {"name",file},{"state","uploaded"},{"size",910},
      {"browser_download_url",marker},{"digest","sha256:"+new string('a',64)} };
    var candidate = new Dictionary<string,object> { {"tag_name",newer},{"draft",false},{"prerelease",false},{"assets",new[]{asset}} };
    var ignored = new object[] {
      new { tag_name="v200.0.0", draft=false, prerelease=false },
      new { tag_name="windows-gateway-v200.0.0",draft=true,prerelease=false },
      new { tag_name="windows-gateway-v201.0.0",draft=false,prerelease=true },
      new { tag_name="windows-gateway-v202.0.0-rc1",draft=false,prerelease=false },
      new { tag_name="windows-gateway-v003.0.0",draft=false,prerelease=false },
      new { tag_name="windows-gateway-v1.0.1",draft=false,prerelease=false },
      new { tag_name="windows-gateway-v1.0.0",draft=false,prerelease=false }
    };
    if (Select(fake.Serialize(ignored),current)!=null ||
        Select(fake.Serialize(new[]{candidate}),current).Version!=new Version(1,10,0))
      throw new Exception("Update version selection failed");
    foreach (string location in new[]{"https://github.com/other/repo/file","http://release-assets.githubusercontent.com/x","https://release-assets.githubusercontent.com.evil.invalid/x",
        "https://release-assets.githubusercontent.com@evil.invalid/x","https://release-assets.githubusercontent.com:444/x"}) {
      if (SafeRedirect(new Uri(location)))throw new Exception("Update redirect policy failed");
    }
    if (!SafeRedirect(new Uri("https://release-assets.githubusercontent.com/update?token=fixture")))throw new Exception("GitHub download redirect rejected");
    asset["browser_download_url"]="https://github.com/other/repo/"+file;
    Reject(()=>Select(fake.Serialize(new[]{candidate}),current));
    asset["browser_download_url"]=marker; asset.Remove("digest");
    Reject(()=>Select(fake.Serialize(new[]{candidate}),current));
    foreach (string kind in new[]{"good","extra","duplicate","case","zip-slip","symlink","directory","digest","length"}) {
      using (var bytes=new MemoryStream()) {
        using (var zip=new ZipArchive(bytes,ZipArchiveMode.Create,true)) {
          foreach (string name in PackageFiles) {
            string path=name;
            if (name=="START HERE.txt") {
              if (kind=="duplicate")path="Intendant Gateway.exe";
              if (kind=="case")path="Start Here.txt";
              if (kind=="zip-slip")path="../Credentials/test";
            }
            var part=zip.CreateEntry(path);
            if (name=="START HERE.txt" && kind=="symlink")part.ExternalAttributes=unchecked((int)0xA1FF0000);
            if (name=="START HERE.txt" && kind=="directory")part.ExternalAttributes=0x10;
            using(var data=part.Open())data.WriteByte(1);
          }
          if(kind=="extra")zip.CreateEntry("Credentials/token.dpapi");
        }
        byte[] archive=bytes.ToArray();
        using (var sha=SHA256.Create()) {
          var fixture=new Release { Size=archive.Length, Digest=BitConverter.ToString(sha.ComputeHash(archive)).Replace("-","").ToLowerInvariant() };
          if(kind=="digest")fixture.Digest=new string('0',64);
          if(kind=="length")fixture.Size--;
          if(kind=="good")Verify(fixture,archive);else Reject(()=>Verify(fixture,archive));
        }
      }
    }
  }
  static void Reject(Action step) {
    try { step(); } catch(InvalidDataException) { return; }
    throw new Exception("Invalid release fixture accepted");
  }

}
