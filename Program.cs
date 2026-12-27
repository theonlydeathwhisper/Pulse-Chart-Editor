using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("Pulse 谱面工坊")]
[assembly: AssemblyProduct("Pulse 谱面工坊")]
[assembly: AssemblyDescription("Pulse · MCZ 谱面编辑器")]
[assembly: AssemblyVersion("1.1.0.0")]
[assembly: AssemblyFileVersion("1.1.0.0")]

internal static class Program {
    public const string Name = "Pulse 谱面工坊";
    public static string Home = Path.Combine(Environment.GetFolderPath(
        Environment.SpecialFolder.LocalApplicationData), "PulseChartStudio");
    public static string Runtime = Path.Combine(Home, "WebView2", "1.0.2903.40");
    public static string TestFolder;
    public static bool Testing { get { return TestFolder != null; } }
    public static int Result = 1;
    public static Stream Resource(string id) {
        var source = Assembly.GetExecutingAssembly().GetManifestResourceStream(id);
        if (source == null) throw new FileNotFoundException(id);
        return source;
    }
    // Materialize only the SDK components, never the chart or the web page.
    static void EnsureFile(string name) {
        string path = Path.Combine(Runtime, name);
        using (Stream source = Resource(name))
        using (var data = new MemoryStream()) {
            source.CopyTo(data);
            byte[] bytes = data.ToArray();
            if (File.Exists(path) && File.ReadAllBytes(path).SequenceEqual(bytes)) return;
            string work = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try {
                File.WriteAllBytes(work, bytes);
                if (File.Exists(path)) File.Replace(work, path, null);
                else File.Move(work, path);
            } catch (IOException) {
                if (!File.Exists(path) || !File.ReadAllBytes(path).SequenceEqual(bytes)) throw;
            } finally {
                if (File.Exists(work)) File.Delete(work);
            }
        }
    }
    public static void Report(string message) {
        if (Testing) File.AppendAllText(Path.Combine(TestFolder, "result.txt"),message + Environment.NewLine);
        else MessageBox.Show(message, Name, MessageBoxButtons.OK, MessageBoxIcon.Error);
    }
    [STAThread]
    public static int Main(string[] args) {
        try {
            if (args.Length > 0 && args[0] == "--self-test") {
                TestFolder = Path.Combine(Path.GetTempPath(), "PulseCheck-" + Process.GetCurrentProcess().Id);
                Directory.CreateDirectory(TestFolder);
                args = args.Skip(1).ToArray();
            }
            Directory.CreateDirectory(Runtime);
            foreach (string f in new[]{"Microsoft.Web.WebView2.Core.dll","Microsoft.Web.WebView2.WinForms.dll",
                              "WebView2Loader.dll","LICENSE.txt","NOTICE.txt"}) EnsureFile(f);
            AppDomain.CurrentDomain.AssemblyResolve += (s,e) => {
                var id = new AssemblyName(e.Name).Name;
                if (id=="Microsoft.Web.WebView2.Core" || id=="Microsoft.Web.WebView2.WinForms")
                    return Assembly.LoadFrom(Path.Combine(Runtime,id+".dll"));
                return null;
            };
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.ThreadException += (s,e) => { Report(e.Exception.ToString()); Application.Exit(); };
            Run(args);
        } catch(Exception e) { Report(e.ToString()); }
        return Result;
    }
    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
    static void Run(string[] args) {
        CoreWebView2Environment.SetLoaderDllFolderPath(Runtime);
        using (var window = new Studio(args)) Application.Run(window);
    }
}

internal sealed class Studio : Form {
    const string Origin = "https://pulse-editor.invalid";
    const string Page = Origin + "/index.html";
    readonly WebView2 view = new WebView2();
    readonly List<string> inputs = new List<string>();
    readonly Timer timeout = new Timer { Interval=45000 };
    CoreWebView2 core;
    CoreWebView2DownloadOperation downloading;
    bool ready, allowClose, checking;
    string testOutput;
    public Studio(string[] args) {
        Text=Program.Name;
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        BackColor=Color.FromArgb(20,21,29);
        StartPosition=FormStartPosition.CenterScreen;
        var area=Screen.PrimaryScreen.WorkingArea;
        Size=new Size(Math.Min(1440,area.Width),Math.Min(920,area.Height));
        MinimumSize=new Size(800,580);
        if (Program.Testing) {
            Opacity=0; ShowInTaskbar=false;
            timeout.Tick+=(s,e)=>Fail("启动或导出测试超时");
            timeout.Start();
        } else if(area.Width<1520 || area.Height<950) WindowState=FormWindowState.Maximized;
        foreach (string item in args) {
            if(!File.Exists(item))continue;
            var ext=Path.GetExtension(item).ToLowerInvariant();
            if(new[]{".mcz",".mc",".imd",".mp3",".wav",".ogg",".m4a",".jpg",".jpeg",".png",".webp"}.Contains(ext))
                inputs.Add(Path.GetFullPath(item));
        }
        view.Dock=DockStyle.Fill;
        view.DefaultBackgroundColor=BackColor;
        Controls.Add(view);
        Shown+=Initialize;
        FormClosing+=CheckClose;
        FormClosed+=(s,e)=>timeout.Dispose();
    }
    void Fail(string message) {
        timeout.Stop(); Program.Report(message); Program.Result=1; allowClose=true;
        if(!IsDisposed)Close();
    }
    async void Initialize(object sender, EventArgs e) {
        try {
            var profile=Path.Combine(Program.Home, "BrowserData");
            var env=await CoreWebView2Environment.CreateAsync(null,profile);
            await view.EnsureCoreWebView2Async(env);
            core=view.CoreWebView2;
            core.Settings.AreBrowserAcceleratorKeysEnabled=false;
            core.Settings.IsStatusBarEnabled=false;
            core.Settings.IsZoomControlEnabled=false;
            core.Settings.IsSwipeNavigationEnabled=false;
            core.Settings.AreDevToolsEnabled=false;
            core.Settings.AreDefaultContextMenusEnabled=false;
            core.Settings.AreHostObjectsAllowed=false;
            core.NewWindowRequested+=(s,a)=>a.Handled=true;
            core.NavigationStarting+=(s,a)=>{ if(a.Uri!=Page || ready)a.Cancel=true; };
            core.DocumentTitleChanged+=(s,a)=>Text=core.DocumentTitle;
            core.DownloadStarting+=DownloadStarting;
            core.AddWebResourceRequestedFilter(Origin+"/*",CoreWebView2WebResourceContext.All,
                                                CoreWebView2WebResourceRequestSourceKinds.All);
            core.WebResourceRequested+=Respond;
            core.NavigationCompleted+=Loaded;
            var names=inputs.Select(f=>Path.GetFileName(f)).ToArray();
            string list=new JavaScriptSerializer().Serialize(names);
            await core.AddScriptToExecuteOnDocumentCreatedAsync(
                "window.pulseDesktop={files:"+list+"};");
            core.Navigate(Page);
        } catch(WebView2RuntimeNotFoundException) {
            Fail("未找到 Microsoft Edge WebView2 运行时。请安装微软的 WebView2 Evergreen Runtime 后重试。");
        } catch(Exception ex) { Fail("启动失败\n"+ex); }
    }
    void Respond(object sender, CoreWebView2WebResourceRequestedEventArgs e) {
        // Serve the embedded HTML and explicitly opened files without a network listener.
        string url=e.Request.Uri;
        const string headers="Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n";
        if(url==Page){
            e.Response=core.Environment.CreateWebResourceResponse(Program.Resource("Pulse.html"),200,"OK",
                headers+"Content-Type: text/html; charset=utf-8\r\nContent-Security-Policy: default-src 'none'; "+
                "script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; "+
                "connect-src 'self'; media-src blob: data:; base-uri 'none'; form-action 'none'");
            return;
        }
        const string prefix=Origin+"/input/";
        int i;
        if(url.StartsWith(prefix,StringComparison.Ordinal) && Int32.TryParse(url.Substring(prefix.Length),out i)
           && i>=0 && i<inputs.Count) {
            try {
                var file=new FileInfo(inputs[i]);
                if(file.Length<=300L*1024*1024) {
                    e.Response=core.Environment.CreateWebResourceResponse(file.OpenRead(),200,"OK",
                        headers+"Content-Type: application/octet-stream");
                    return;
                }
            } catch(IOException){} catch(UnauthorizedAccessException){}
        }
        e.Response=core.Environment.CreateWebResourceResponse(null,404,"Not Found",headers);
    }
    async void Loaded(object sender, CoreWebView2NavigationCompletedEventArgs e) {
        if(ready)return;
        if(!e.IsSuccess){Fail("无法加载内置编辑器："+e.WebErrorStatus);return;}
        ready=true;
        view.Focus();
        if(!Program.Testing)return;
        try {
            Program.Report("WebView2 "+core.Environment.BrowserVersionString+" | "+core.Source);
            for(int n=0;n<150;n++){
                var status=await core.ExecuteScriptAsync(
                    "Boolean(window.pulseDesktop && typeof doc!=='undefined' && doc && doc.title==='Sthenno' && doc.notes.length===1769 && TrackSkin.ready && music && buffer && cover)");
                if(status=="true")break;
                if(n==149)throw new InvalidOperationException("未能加载音频或谱面 "+
                    await core.ExecuteScriptAsync("[document.title,document.body.innerText.slice(0,600)]"));
                await Task.Delay(100);
            }
            Program.Report(await core.ExecuteScriptAsync(
                "[doc.title,doc.lanes,doc.notes.length,buffer.duration,geometry().noteW,TrackSkin.ready]"));
            var test=await core.ExecuteScriptAsync(
                "(function(){const before=doc.notes.length;let t=1;while(doc.notes.some(n=>n.t===t))t++;"+
                "commit({t:t,x:0,s:[]});if(doc.notes.length!==before+1||!dirty)return false;"+
                "$('export').click();return saving;})()");
            if(test!="true")throw new InvalidOperationException("编辑或导出测试失败 "+test);
        } catch(Exception ex){Fail(ex.ToString());}
    }
    void Notify(string message){
        if(!IsDisposed && core!=null)core.PostWebMessageAsString(message);
    }
    void DownloadStarting(object sender, CoreWebView2DownloadStartingEventArgs e){
        e.Handled=true;
        if(downloading!=null || !e.DownloadOperation.Uri.StartsWith("blob:"+Origin+"/",StringComparison.Ordinal)){
            e.Cancel=true;Notify("failed");return;
        }
        var deferral=e.GetDeferral();
        BeginInvoke(new Action(delegate{
            try{
                if(Program.Testing){
                    testOutput=Path.Combine(Program.TestFolder,"回读测试.mcz");
                    e.ResultFilePath=testOutput;
                }else{
                    using(var save=new SaveFileDialog()){
                        save.Title="导出 MCZ 谱面";
                        save.Filter="Malody 谱面包 (*.mcz)|*.mcz";
                        save.DefaultExt="mcz";save.AddExtension=true;save.OverwritePrompt=true;
                        save.RestoreDirectory=true;
                        string stem=Path.GetFileNameWithoutExtension(e.ResultFilePath);
                        save.FileName=stem+".mcz";
                        if(save.ShowDialog(this)!=DialogResult.OK){
                            e.Cancel=true;Notify("cancelled");return;
                        }
                        e.ResultFilePath=save.FileName;
                    }
                }
                downloading=e.DownloadOperation;
                downloading.StateChanged+=DownloadChanged;
            }catch(Exception ex){e.Cancel=true;Notify("failed");Program.Report(ex.Message);}
            finally{deferral.Complete();}
        }));
    }
    async void DownloadChanged(object sender,object e){
        var op=downloading;
        if(op==null||op.State==CoreWebView2DownloadState.InProgress)return;
        op.StateChanged-=DownloadChanged;
        downloading=null;
        bool ok=op.State==CoreWebView2DownloadState.Completed;
        Notify(ok?"saved":"failed");
        if(!Program.Testing)return;
        try{
            if(!ok)throw new IOException("Download: "+op.InterruptReason);
            using(var archive=ZipFile.OpenRead(testOutput)){
                var entry=archive.Entries.Single(x=>x.Name.EndsWith(".imd"));
                foreach(var file in archive.Entries)Program.Report(file.Name+" "+file.Length);
                if(entry.Length<14 || !archive.Entries.Any(x=>x.Name.EndsWith(".mc")))
                    throw new InvalidDataException("MCZ incomplete");
            }
            await Task.Delay(200);
            if(await core.ExecuteScriptAsync("!dirty && !saving")!="true")
                throw new InvalidOperationException("界面未收到保存成功的通知");
            Program.Report("PASS");Program.Result=0;allowClose=true;Close();
        }catch(Exception ex){Fail(ex.ToString());}
    }
    async void CheckClose(object sender,FormClosingEventArgs e) {
        if(allowClose||!ready||Program.Testing)return;
        e.Cancel=true;
        if(checking)return;
        checking=true;
        try{
            string state=await core.ExecuteScriptAsync("saving ? 2 : (dirty || draft ? 1 : 0)");
            if(state=="2"){
                MessageBox.Show(this,"请等 MCZ 保存完成后再关闭。",Program.Name);
                return;
            }
            if(state!="0"&&MessageBox.Show(this,"有尚未保存的修改，确定放弃并关闭吗？",Program.Name,
                MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
        }catch(Exception){
            if(MessageBox.Show(this,"编辑器没有响应，仍要关闭吗？",Program.Name,MessageBoxButtons.YesNo)!=DialogResult.Yes)return;
        }finally{checking=false;}
        Program.Result=0;allowClose=true;
        BeginInvoke(new Action(Close));
    }
}
