using System;
using System.IO;
using System.Text;
using System.Drawing;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Collections.Generic;
using System.Windows.Forms;
using System.Threading;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

[assembly: System.Reflection.AssemblyTitle("Intendant Gateway")]
[assembly: System.Reflection.AssemblyProduct("Intendant Gateway")]


internal sealed class GatewayWindow : Form {
    const string BotId="1578506839908417609";
    const string Endpoint="https://intendant.itschase.workers.dev";
    static readonly string Root=AppDomain.CurrentDomain.BaseDirectory;
    static string Runtime { get { return GatewayUpdateInstall.RuntimeFor(Root,UpdateVersion); } }
    static readonly string State=Path.Combine(Root,"Data");
    static readonly string Credentials=Path.Combine(Root,"Credentials");
    static readonly string History=Path.Combine(State,"history.tsv");
    static readonly string Token=Path.Combine(Credentials,"discord-token.dpapi");
    static readonly string Key=Path.Combine(Credentials,"gateway-token.dpapi");
    static readonly Color Bg=Color.FromArgb(21,22,24), Surface=Color.FromArgb(34,35,38),
       Edge=Color.FromArgb(76,77,83), Ink=Color.FromArgb(242,242,244), Muted=Color.FromArgb(188,190,196),
       Green=Color.FromArgb(151,223,167), Amber=Color.FromArgb(255,204,134);
    static readonly Dictionary<string,string> EventNames=new Dictionary<string,string> {
      {"member_join","Member joined"},{"member_leave","Member left"},{"member_update","Member updated"},
      {"member_ban","Member banned"},{"member_unban","Member unbanned"},
      {"ban_add","Member banned"},{"ban_remove","Member unbanned"}
    };
    [DllImport("shell32.dll")] static extern int SetCurrentProcessExplicitAppUserModelID([MarshalAs(UnmanagedType.LPWStr)] string id);
    [DllImport("kernel32.dll")] static extern uint SetThreadExecutionState(uint flags);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h,int attr,ref int value,int size);
    const uint Continuous=0x80000000, SystemRequired=1;
    readonly Label status=new Label(), sub=new Label();
    readonly DataGridView grid=new DataGridView();
    readonly Button toggle, settings;
    readonly NotifyIcon tray=new NotifyIcon();
    readonly List<string> rows=new List<string>();
    readonly string logPath;
    readonly bool testing;
    GatewayChild child;
    bool exiting, blocked, verifyingToken, verifyingPair, receiverWanted, faultShown;
    int serial, restarts;
    DateTime? unstableSince, retryAfter;
    readonly System.Windows.Forms.Timer healthTimer=new System.Windows.Forms.Timer{Interval=5000};
    static readonly TimeSpan VisibleAfter=TimeSpan.FromSeconds(90);

    [STAThread] static int Main(string[] args) {
      if(args.Length>0 && args[0]=="--apply-staged")return GatewayUpdateInstall.Apply(AppDomain.CurrentDomain.BaseDirectory,args);
      if(args.Length==2 && args[0]=="--probe-update")return GatewayUpdateInstall.Probe(Root,UpdateVersion,args[1]);
      Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
      SetCurrentProcessExplicitAppUserModelID("Intendant.Windows.Gateway");
      bool self=args.Length==1 && args[0]=="--self-test";
      bool updated=(args.Length==2 || (args.Length==3 && args[2]=="tray")) && args[0]=="--updated" && GatewayUpdateInstall.IsId(args[1]);
      bool hidden=(args.Length==1 && args[0]=="--tray") || (updated && args.Length==3);
      using (var signal=new EventWaitHandle(false,EventResetMode.AutoReset,"Local\\IntendantGatewayOpen"+(self?"SelfTest":"")))
      using (var gate=new Mutex(false,GatewayUpdateInstall.MutexName+(self?"SelfTest":""))) {
        bool owned=false;
        try {
          try { owned=gate.WaitOne(0); } catch(System.Threading.AbandonedMutexException) { owned=true; }
          if(!owned) { if(!self && !hidden)signal.Set(); return self?2:0; }
          using(var app=new GatewayWindow(self)) {
            if (self) return app.SelfTest();
            if (!updated && app.SetupComplete && GatewayUpdateInstall.TryApplyPending(Root,UpdateVersion,hidden)) return 0;
            using (var context=new ApplicationContext()) {
              IntPtr window=app.Handle;
              ApplyDarkTitle(window);
              app.FormClosed+=(s,e)=>context.ExitThread();
              var notification=ThreadPool.RegisterWaitForSingleObject(signal,(state,timedOut)=>{
                try { app.BeginInvoke((Action)app.ShowWindow); } catch(InvalidOperationException) {}
              },null,Timeout.Infinite,false);
              try {
                if(SetThreadExecutionState(Continuous|SystemRequired)==0)app.Record("Windows did not accept the keep-awake request");
                if(!hidden)app.Show();
                if(app.SetupComplete)app.StartReceiver();
                if(updated)app.BeginInvoke((Action)(()=>GatewayUpdateInstall.SignalReady(args[1])));
                Application.Run(context);
              } finally { notification.Unregister(null);SetThreadExecutionState(Continuous); }
            }
            return 0;
          }
        } catch(Exception ex) {
          if (self) { File.WriteAllText(Path.Combine(State,"self-test-result.txt"),ex.GetType().Name+": "+ex.Message); return 1; }
          MessageBox.Show("Intendant Gateway could not open. Check that all files are in the app folder.","Intendant Gateway"); return 1;
        } finally { if(owned) gate.ReleaseMutex(); }
      }
    }

    GatewayWindow(bool self) {
      testing=self;
      Directory.CreateDirectory(State);
      Directory.CreateDirectory(Credentials);
      logPath=self ? Path.Combine(State,"self-test-history.tsv") : History;
      Text="Intendant Gateway"; BackColor=Bg; ForeColor=Ink; Font=new Font("Segoe UI",10F);
      AutoScaleMode=AutoScaleMode.Dpi; MinimumSize=new Size(733,405); ClientSize=new Size(825,490); StartPosition=FormStartPosition.CenterScreen;
      Icon=new Icon(Path.Combine(Runtime,"Intendant.ico"));
      var layout=new TableLayoutPanel {Dock=DockStyle.Fill,Padding=new Padding(24,16,24,12),RowCount=6,ColumnCount=1};
      layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
      foreach(int h in new[]{67,63,52,30}) layout.RowStyles.Add(new RowStyle(SizeType.Absolute,h));
      layout.RowStyles.Add(new RowStyle(SizeType.Percent,100));
      layout.RowStyles.Add(new RowStyle(SizeType.Absolute,36));
      Controls.Add(layout);
      var header=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=2,RowCount=2,Margin=new Padding(0)};
      header.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,52)); header.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
      header.RowStyles.Add(new RowStyle(SizeType.Absolute,30)); header.RowStyles.Add(new RowStyle(SizeType.Absolute,26));
      var logo=new PictureBox{Size=new Size(41,41),SizeMode=PictureBoxSizeMode.Zoom,Margin=new Padding(0,5,10,0),Image=Image.FromFile(Path.Combine(Runtime,"Intendant-logo.png")),AccessibleName="Intendant"};
      header.Controls.Add(logo,0,0);header.SetRowSpan(logo,2);
      header.Controls.Add(MakeLabel("Intendant Gateway",19,Ink,true),1,0);
      header.Controls.Add(MakeLabel("Discord member events",10,Muted,false),1,1);
      layout.Controls.Add(header,0,0);

      var health=new TableLayoutPanel {Dock=DockStyle.Fill, BackColor=Surface,Padding=new Padding(14,5,14,5),RowCount=2,ColumnCount=1,Margin=new Padding(0,0,0,4)};
      health.RowStyles.Add(new RowStyle(SizeType.Percent,52));health.RowStyles.Add(new RowStyle(SizeType.Percent,48));
      status.Dock=DockStyle.Fill; status.TextAlign=ContentAlignment.MiddleLeft; status.Font=new Font("Segoe UI Semibold",12);
      sub.Dock=DockStyle.Fill;sub.TextAlign=ContentAlignment.MiddleLeft;sub.ForeColor=Muted;sub.AutoEllipsis=true;
      health.Controls.Add(status,0,0);health.Controls.Add(sub,0,1);layout.Controls.Add(health,0,1);

      var actions=new FlowLayoutPanel{Dock=DockStyle.Fill,FlowDirection=FlowDirection.LeftToRight,WrapContents=false,Padding=new Padding(0,7,0,0),Margin=new Padding(0)};
      toggle=MakeButton("Start receiver",133,()=>{if(receiverWanted || child!=null)StopReceiver();else StartReceiver();});
      settings=MakeButton("Settings",104,()=>ShowSettings(!SetupComplete));
      actions.Controls.AddRange(new Control[]{toggle,MakeButton("Open dashboard",133,OpenWeb),settings});
      layout.Controls.Add(actions,0,2);
      layout.Controls.Add(MakeLabel("Recent activity",11,Ink,true),0,3);

      grid.Dock=DockStyle.Fill;grid.Margin=new Padding(0);grid.BackgroundColor=Surface;grid.BorderStyle=BorderStyle.FixedSingle;
      grid.GridColor=Edge;grid.ColumnHeadersBorderStyle=DataGridViewHeaderBorderStyle.Single;grid.EnableHeadersVisualStyles=false;
      grid.ColumnHeadersDefaultCellStyle.BackColor=Surface;grid.ColumnHeadersDefaultCellStyle.ForeColor=Ink;
      grid.DefaultCellStyle.BackColor=Bg;grid.DefaultCellStyle.ForeColor=Ink;
      grid.DefaultCellStyle.SelectionBackColor=Color.FromArgb(63,65,69);grid.DefaultCellStyle.SelectionForeColor=Ink;
      grid.RowHeadersVisible=false;grid.AllowUserToAddRows=false;grid.AllowUserToDeleteRows=false;grid.ReadOnly=true;
      grid.SelectionMode=DataGridViewSelectionMode.FullRowSelect;grid.MultiSelect=false;grid.AutoSizeColumnsMode=DataGridViewAutoSizeColumnsMode.Fill;
      grid.RowTemplate.Height=29;grid.AccessibleName="Recent Gateway activity";
      grid.Columns.Add(new DataGridViewTextBoxColumn{Name="When",HeaderText="Time",FillWeight=24,MinimumWidth=142,SortMode=DataGridViewColumnSortMode.NotSortable});
      grid.Columns.Add(new DataGridViewTextBoxColumn{Name="Activity",HeaderText="Activity",FillWeight=76,SortMode=DataGridViewColumnSortMode.NotSortable});
      layout.Controls.Add(grid,0,4);
      layout.Controls.Add(MakeLabel("Received = accepted by Intendant. For Discord posts, see Announcements > Delivery history.",9,Muted,false),0,5);

      Shown+=(s,e)=>{if(!testing && !SetupComplete)BeginInvoke((Action)(()=>ShowSettings(true)));};
      tray.Icon=Icon;
      tray.Text="Intendant Gateway";
      var menu=new ContextMenuStrip();
      menu.Items.Add("Open Intendant Gateway",null,(s,e)=>ShowWindow());
      menu.Items.Add("Start receiver",null,(s,e)=>StartReceiver());
      menu.Items.Add("Stop receiver",null,(s,e)=>StopReceiver());
      menu.Items.Add("Settings",null,(s,e)=>{ShowWindow();ShowSettings(false);});
      menu.Items.Add(new ToolStripSeparator());
      menu.Items.Add("Quit Intendant Gateway",null,(s,e)=>AskQuit());
      tray.ContextMenuStrip=menu;tray.DoubleClick+=(s,e)=>ShowWindow();
      Resize+=(s,e)=>{if(WindowState==FormWindowState.Minimized)HideWindow();};
      FormClosing+=(s,e)=>{if(!exiting && e.CloseReason==CloseReason.UserClosing){e.Cancel=true;HideWindow();}else{StopChild();tray.Visible=false;}};
      if(!self) tray.Visible=true;
      LoadRows(); SetStoppedStatus();
      if(!self){healthTimer.Tick+=(s,e)=>CheckHealth(DateTime.UtcNow);healthTimer.Start();updatesTimer.Tick+=(s,e)=>{updatesTimer.Interval=86400000;CheckUpdates(false);};updatesTimer.Start();}
    }
    readonly System.Windows.Forms.Timer updatesTimer=new System.Windows.Forms.Timer{Interval=30000};
    static readonly Version BuildVersion=typeof(GatewayWindow).Assembly.GetName().Version;
    static readonly Version UpdateVersion=new Version(BuildVersion.Major,BuildVersion.Minor,BuildVersion.Build);
    Version notifiedUpdate;
    bool checkingUpdates;

    async void CheckUpdates(bool manual) {
      if (checkingUpdates) {
        if(manual)MessageBox.Show(this,"Already checking for updates.","Intendant Gateway");
        return;
      }
      checkingUpdates=true;
      try {
        var release=await GatewayUpdates.Check(UpdateVersion,CancellationToken.None);
        if(IsDisposed || exiting)return;
        if(!manual) {
          if(release!=null && release.Version!=notifiedUpdate) {

            if(SetupComplete && GatewayUpdateInstall.ShouldStage(Root,release.Version)) {
              var prepared=await GatewayUpdates.Prepare(release,CancellationToken.None);
              if(IsDisposed || exiting)return;
              await Task.Run(()=>GatewayUpdateInstall.SavePending(Root,release,prepared));
              if(IsDisposed || exiting)return;
              tray.ShowBalloonTip(5000,"Intendant Gateway","Version "+release.Version+" is ready. It will install the next time you open the app.",ToolTipIcon.Info);
            } else {
              tray.ShowBalloonTip(5000,"Intendant Gateway","Version "+release.Version+" is available in Settings.",ToolTipIcon.Info);
            }
            notifiedUpdate=release.Version;
          }
          return;
        }
        if(release==null) {
          MessageBox.Show(this,"You're up to date (v"+UpdateVersion+").","Intendant Gateway");
          return;
        }
        if(MessageBox.Show(this,"Download v"+release.Version+"? Your receiver will keep running.","Intendant Gateway",
          MessageBoxButtons.YesNo,MessageBoxIcon.Information)!=DialogResult.Yes)return;
        var verified=await GatewayUpdates.Prepare(release,CancellationToken.None);
        if(IsDisposed || exiting)return;
        if(MessageBox.Show(this,"Install verified v"+release.Version+" now? The receiver will restart briefly.","Intendant Gateway",
          MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes)return;
        GatewayUpdateInstall.Begin(Root,release,verified);
        exiting=true;receiverWanted=false;Close();
      } catch(Exception ex) {
        if(manual && !IsDisposed && !exiting)
          MessageBox.Show(this,ex is InvalidDataException ? "The release could not be verified. No update was installed."
           : "Couldn't check or save the update. Try again or choose a new filename. No update was installed.","Intendant Gateway");
      } finally { checkingUpdates=false; }
    }

    static Label MakeLabel(string text,float size,Color color,bool bold) {
      return new Label{Text=text,ForeColor=color,Font=new Font(bold?"Segoe UI Semibold":"Segoe UI",size),TextAlign=ContentAlignment.MiddleLeft,Dock=DockStyle.Fill,AutoEllipsis=true,Margin=new Padding(0)};
    }
    static Button MakeButton(string text,int width,Action click) {
      var b=new TrayButton{Text=text,Width=width,Height=32,FlatStyle=FlatStyle.Flat,ForeColor=Ink,BackColor=Surface,Margin=new Padding(0,0,8,0),UseVisualStyleBackColor=false};
      b.FlatAppearance.BorderColor=Edge;b.Click+=(s,e)=>click();return b;
    }
    void StateLabel(string title,string detail,Color color) {
      status.Text=title;status.ForeColor=color;sub.Text=detail;
      tray.Text="Intendant Gateway | "+title;
    }
    sealed class TrayButton : Button {
      protected override void OnPaint(PaintEventArgs e) {
        if(Enabled){base.OnPaint(e);return;}
        e.Graphics.Clear(Surface);
        using(var pen=new Pen(Edge))e.Graphics.DrawRectangle(pen,0,0,Width-1,Height-1);
        TextRenderer.DrawText(e.Graphics,Text,Font,ClientRectangle,Muted,
          TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis);
      }
    }
    bool SetupComplete { get { return File.Exists(Token) && File.Exists(Key); } }
    void Buttons() {
      toggle.Text=receiverWanted || child!=null?"Stop receiver":"Start receiver";
      toggle.Visible=SetupComplete || child!=null;
      toggle.Enabled=child!=null || (SetupComplete && !verifyingToken && !verifyingPair);
      settings.Text=SetupComplete?"Settings":"Finish setup";
      settings.Enabled=!verifyingToken && !verifyingPair;
    }
    void ShowSettings(bool setup) {
      if(verifyingToken || verifyingPair)return;
      using(var dialog=CreateConnectionDialog(setup))dialog.ShowDialog(this);
    }
    Form CreateConnectionDialog(bool setup) {
      var dlg=new Form {
        Text=setup?"Intendant setup":"Intendant settings | v"+UpdateVersion,ClientSize=new Size(596,306),
        FormBorderStyle=FormBorderStyle.FixedDialog,MinimizeBox=false,MaximizeBox=false,
        StartPosition=FormStartPosition.CenterParent,BackColor=Bg,ForeColor=Ink,Font=Font,ShowInTaskbar=false,
        AutoScaleMode=AutoScaleMode.Dpi
      };
      dlg.HandleCreated+=(s,e)=>ApplyDarkTitle(dlg.Handle);
      var panel=new TableLayoutPanel{Dock=DockStyle.Fill,Padding=new Padding(22,14,22,12),Margin=new Padding(0),ColumnCount=1,RowCount=5};
      panel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
      foreach(int h in new[]{44,31,69,69})panel.RowStyles.Add(new RowStyle(SizeType.Absolute,h));
      panel.RowStyles.Add(new RowStyle(SizeType.Percent,100));
      dlg.Controls.Add(panel);
      panel.Controls.Add(MakeLabel(setup?"Connect Intendant Gateway":"Connection settings",18,Ink,true),0,0);
      panel.Controls.Add(MakeLabel(setup?"Pair the website, then connect to Discord.":"Check either connection without revealing a saved key.",10,Muted,false),0,1);
      panel.Controls.Add(ConnectionRow(
        "Intendant website",File.Exists(Key)?"Paired on this PC":"Required to send member events to Intendant",
        File.Exists(Key)?"Gateway token":"Set up Gateway token",
        ()=>{dlg.Close();ConfigurePairing();}),0,2);
      panel.Controls.Add(ConnectionRow(
        "Discord bot",File.Exists(Token)?"Token saved on this PC":"Required to listen for member events",
        File.Exists(Token)?"Discord token":"Verify Discord token",
        ()=>{dlg.Close();ConfigureToken();}),0,3);
      var footer=new FlowLayoutPanel{Dock=DockStyle.Fill,FlowDirection=FlowDirection.RightToLeft,WrapContents=false,Padding=new Padding(0,10,0,0),Margin=new Padding(0)};
      var close=MakeButton("Done",82,()=>dlg.Close());
      var check=MakeButton("Check pairing",128,()=>{dlg.Close();CheckSavedPairing();});
      check.Visible=File.Exists(Key) && !setup;
      var updates=MakeButton("Check for updates",150,()=>{dlg.Close();CheckUpdates(true);});
      updates.Visible=!setup;
      footer.Controls.Add(close);footer.Controls.Add(check);footer.Controls.Add(updates);panel.Controls.Add(footer,0,4);
      return dlg;
    }
    Control ConnectionRow(string title,string hint,string label,Action action) {
      var row=new TableLayoutPanel {
        Dock=DockStyle.Fill,BackColor=Surface,Margin=new Padding(0,0,0,7),Padding=new Padding(12,4,12,4),
        ColumnCount=2,RowCount=2
      };
      row.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));row.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,174));
      row.RowStyles.Add(new RowStyle(SizeType.Percent,52));row.RowStyles.Add(new RowStyle(SizeType.Percent,48));
      row.Controls.Add(MakeLabel(title,11,Ink,true),0,0);
      row.Controls.Add(MakeLabel(hint,9,Muted,false),0,1);
      var button=MakeButton(label,166,action);button.Anchor=AnchorStyles.Right;button.Margin=new Padding(0);
      button.Enabled=child==null;
      row.Controls.Add(button,1,0);row.SetRowSpan(button,2);
      return row;
    }
    static void ApplyDarkTitle(IntPtr window) {
      int dark=1;
      try {DwmSetWindowAttribute(window,20,ref dark,4);}catch(EntryPointNotFoundException){}
    }

    void SetStoppedStatus() {
      if(!File.Exists(Key)) StateLabel("Setup needed","Pair with the Intendant website to find the servers managed by this deployment.",Amber);
      else if(!File.Exists(Token)) StateLabel("Setup needed","Website pairing is saved. Connect the Intendant Discord bot next.",Amber);
      else StateLabel("Paired | receiver stopped","Start the receiver to listen for Discord events.",Muted);
      Buttons();
    }
    void AskQuit() {
      string text=child!=null || receiverWanted
        ? "Quit Intendant Gateway? Automatic announcements will pause until you start the receiver again."
        : "Quit Intendant Gateway?";
      var choice=Visible
        ? MessageBox.Show(this,text,"Quit Intendant Gateway",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)
        : MessageBox.Show(text,"Quit Intendant Gateway",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2);
      if(choice!=DialogResult.Yes)return;
      exiting=true;receiverWanted=false;Close();
    }
    void HideWindow(){if(!testing)Hide();}
    void ShowWindow(){Show();WindowState=FormWindowState.Normal;Activate();}
    void OpenWeb(){try{Process.Start(new ProcessStartInfo(Endpoint+"/app"){UseShellExecute=true});}catch{}}
    static bool IsGatewayKey(string key) { return Regex.IsMatch(key??"",@"^[a-fA-F0-9]{64}$"); }
    static string NewPairingKey() {
      byte[] data=new byte[32];
      try { using(var rng=RandomNumberGenerator.Create())rng.GetBytes(data);
        return BitConverter.ToString(data).Replace("-","").ToLowerInvariant();
      } finally { Array.Clear(data,0,data.Length); }
    }
    void ResetPairing() {
      if(child!=null || !File.Exists(Key))return;
      if(MessageBox.Show(this,"Unpair this PC? This will not delete or revoke the Cloudflare secret.","Reset pairing",MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes)return;
      File.Delete(Key);
      Record("This PC was unpaired");SetStoppedStatus();
    }
    void ConfigurePairing() {
      if(child!=null || verifyingPair || verifyingToken)return;
      using(var dlg=CreatePairingDialog(false))dlg.ShowDialog(this);
    }
    Form CreatePairingDialog(bool preview) {
      var dlg=new Form{Text="Pair with Intendant",ClientSize=new Size(612,363),FormBorderStyle=FormBorderStyle.FixedDialog,MinimizeBox=false,MaximizeBox=false,StartPosition=FormStartPosition.CenterParent,BackColor=Bg,ForeColor=Ink,Font=Font,ShowInTaskbar=false,AutoScaleMode=AutoScaleMode.Dpi};
      dlg.HandleCreated+=(s,e)=>ApplyDarkTitle(dlg.Handle);
      var panel=new TableLayoutPanel{Dock=DockStyle.Fill,Padding=new Padding(22,13,22,12),Margin=new Padding(0),ColumnCount=1,RowCount=8};
      panel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
      foreach(int h in new[]{40,34,32,45,28,44,44})panel.RowStyles.Add(new RowStyle(SizeType.Absolute,h));
      panel.RowStyles.Add(new RowStyle(SizeType.Percent,100));
      dlg.Controls.Add(panel);
      panel.Controls.Add(MakeLabel("Gateway token",18,Ink,true),0,0);
      panel.Controls.Add(MakeLabel("In your Intendant Worker, open Settings > Variables and Secrets.",10,Muted,false),0,1);
      var name=new TextBox{Dock=DockStyle.Fill,ReadOnly=true,BackColor=Surface,ForeColor=Ink,Text="GATEWAY_TOKEN",AccessibleName="Cloudflare secret name",Margin=new Padding(0)};
      var nameRow=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=2,RowCount=1,Margin=new Padding(0)};
      nameRow.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));nameRow.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,111));
      nameRow.Controls.Add(name,0,0);nameRow.Controls.Add(MakeLabel("Type: Secret",10,Muted,false),1,0);
      name.Margin=new Padding(0,2,12,0);panel.Controls.Add(nameRow,0,2);
      panel.Controls.Add(MakeLabel("Generate a Gateway token, or paste one you already set in Cloudflare.",10,Muted,false),0,3);
      var input=new TextBox{Dock=DockStyle.Fill,BackColor=Surface,ForeColor=Ink,UseSystemPasswordChar=true,MaxLength=64,AccessibleName="Gateway token",Margin=new Padding(0)};
      panel.Controls.Add(input,0,4);
      var ribbon=new FlowLayoutPanel{Dock=DockStyle.Fill,WrapContents=false,Padding=new Padding(0,5,0,0),Margin=new Padding(0)};
      var gen=MakeButton("Generate token",128,()=>input.Text=NewPairingKey());
      var statusHint=MakeLabel("Add the value in Cloudflare before testing. Intendant finds its enabled servers.",10,Muted,false);
      var copy=MakeButton("Copy token",96,()=>{try{ Clipboard.SetText(input.Text); statusHint.Text="Copied. Paste the value into Cloudflare as a Secret."; }catch(ExternalException){MessageBox.Show(dlg,"Windows could not copy the key.","Copy token");}});
      var reset=MakeButton("Reset pairing",112,()=>{dlg.Close();ResetPairing();});
      reset.Visible=File.Exists(Key);
      ribbon.Controls.AddRange(new Control[]{gen,copy,reset});panel.Controls.Add(ribbon,0,5);
      panel.Controls.Add(statusHint,0,6);
      var footer=new FlowLayoutPanel{Dock=DockStyle.Fill,FlowDirection=FlowDirection.RightToLeft,WrapContents=false,Padding=new Padding(0,3,0,0),Margin=new Padding(0)};
      var cancel=MakeButton("Cancel",81,()=>dlg.Close());cancel.DialogResult=DialogResult.Cancel;
      var save=MakeButton("Test and save",130,()=>{});
      footer.Controls.Add(cancel);footer.Controls.Add(save);panel.Controls.Add(footer,0,7);
      dlg.CancelButton=cancel;dlg.AcceptButton=save;
      bool busy=false;
      Action update=()=>{save.Enabled=copy.Enabled=!busy && IsGatewayKey(input.Text);};
      input.TextChanged+=(s,e)=>update();
      dlg.FormClosing+=(s,e)=>{if(busy)e.Cancel=true;};
      save.Click+=async(s,e)=>{
        string value=input.Text.Trim();
        if(preview || busy || !IsGatewayKey(value))return;
        bool savedNow=false;
        try{
          busy=true;verifyingPair=true;Buttons();gen.Enabled=reset.Enabled=input.Enabled=cancel.Enabled=false;update();
          statusHint.Text="Checking the signed request with Intendant. No Discord message is sent.";
          string result=await Task.Run(()=>GatewayChild.CheckPairing(value));
          if(result!="204"){statusHint.Text=PairingError(result);return;}
          SaveProtected(Key,value);savedNow=true;Record("Intendant website paired");
          input.Clear();busy=false;dlg.Close();
        }catch{statusHint.Text="Pairing could not be verified or saved. Your previous key was not changed.";}
        finally{busy=false;verifyingPair=false;if(!dlg.IsDisposed){gen.Enabled=reset.Enabled=input.Enabled=cancel.Enabled=true;update();}if(!IsDisposed){SetStoppedStatus();if(savedNow && SetupComplete)StartReceiver();}}
      };
      update();
      return dlg;
    }

    async void CheckSavedPairing() {
      if(verifyingPair || verifyingToken || !File.Exists(Key))return;
      try {
        verifyingPair=true;Buttons();
        string value=ReadProtected(Key);
        if(!IsGatewayKey(value))throw new InvalidDataException();
        string verdict=await Task.Run(()=>GatewayChild.CheckPairing(value));
        if(IsDisposed)return;
        string message=verdict=="204"?"Intendant accepted the Gateway token.":"Pairing check failed: "+PairingError(verdict);
        Record(message);MessageBox.Show(this,message,"Website pairing");
      } catch { if(!IsDisposed)MessageBox.Show(this,"The saved Gateway token could not be checked. It was not changed.","Website pairing"); }
      finally { verifyingPair=false;if(!IsDisposed)Buttons(); }
    }
    static string PairingError(string code) {
      if(code=="401")return "Intendant rejected the key. Check the Cloudflare secret value.";
      if(code=="403" || code=="404")return "Pairing is not configured on the Worker. Add GATEWAY_TOKEN as a Secret.";
      if(code=="409")return "The key is correct, but no servers have event intake enabled on this deployment.";
      return "Intendant could not verify the key. Check the connection and try again.";
    }
    async void ConfigureToken() {
      if(child!=null || verifyingToken)return;
      if(File.Exists(Token) && MessageBox.Show(this,"Replace the token stored on this PC? This does not reset the Discord bot token.","Bot token",MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes)return;
      using(var dlg=new Form{Text="Intendant bot token",ClientSize=new Size(456,148),FormBorderStyle=FormBorderStyle.FixedDialog,MinimizeBox=false,MaximizeBox=false,StartPosition=FormStartPosition.CenterParent,BackColor=Bg,ForeColor=Ink,Font=Font,ShowInTaskbar=false})
      using(var input=new TextBox{UseSystemPasswordChar=true,Left=16,Top=48,Width=424,BackColor=Surface,ForeColor=Ink,AccessibleName="Existing Intendant bot token"})
      using(var save=MakeButton("Save",74,()=>{}))
      using(var cancel=MakeButton("Cancel",74,()=>{})) {
        save.Left=285;save.Top=92;save.DialogResult=DialogResult.OK;cancel.Left=366;cancel.Top=92;cancel.DialogResult=DialogResult.Cancel;
        dlg.Controls.Add(new Label{Text="Paste the existing Intendant bot token, not the client secret.",Left=16,Top=16,Width=424,Height=24});
        dlg.Controls.AddRange(new Control[]{input,save,cancel});dlg.AcceptButton=save;dlg.CancelButton=cancel;
        if(dlg.ShowDialog(this)!=DialogResult.OK)return;
        string value=input.Text.Trim();input.Clear();
        if(!Regex.IsMatch(value,@"^[A-Za-z0-9._-]{30,256}$")){MessageBox.Show(this,"That does not look like a Discord bot token. Nothing changed.","Bot token");return;}
        bool savedNow=false;
        try {
          verifyingToken=true;Buttons();
          StateLabel("Checking bot token","Verifying the token directly with Discord.",Muted);
          string error=await VerifyBotToken(value);
          if(IsDisposed)return;
          if(error!=null) { MessageBox.Show(this,error,"Bot token");return; }
          SaveProtected(Token,value);savedNow=true;Record("Intendant bot token verified and saved on this PC");
        } catch { if(!IsDisposed)MessageBox.Show(this,"The credential could not be verified or saved. The existing token was not changed.","Bot token"); }
        finally { verifyingToken=false;if(!IsDisposed){SetStoppedStatus();if(savedNow && SetupComplete)StartReceiver();} }
      }
    }
    static async Task<string> VerifyBotToken(string token) {
      // The desktop compiler targets .NET Framework. Its legacy defaults can omit TLS 1.2.
      System.Net.ServicePointManager.SecurityProtocol = System.Net.SecurityProtocolType.Tls12;
      using(var handler=new HttpClientHandler{AllowAutoRedirect=false,UseCookies=false})
      using(var client=new HttpClient(handler){Timeout=TimeSpan.FromSeconds(9),MaxResponseContentBufferSize=65536})
      using(var request=new HttpRequestMessage(HttpMethod.Get,"https://discord.com/api/v10/users/@me")) {
        request.Headers.Authorization=new AuthenticationHeaderValue("Bot",token);
        request.Headers.UserAgent.ParseAdd("IntendantGateway/1.0");
        try {
          using(var response=await client.SendAsync(request)) {
            if((int)response.StatusCode==401)return "Discord rejected that token. Nothing was changed.";
            if(!response.IsSuccessStatusCode)return "Discord could not verify the token right now. Try again later.";
            var fields=new JavaScriptSerializer{MaxJsonLength=65536}.Deserialize<Dictionary<string,object>>(await response.Content.ReadAsStringAsync());
            if(!IsIntendantBot(fields))return "That token belongs to a different Discord account or bot. Nothing was changed.";
            return null;
          }
        } catch(HttpRequestException){return "Discord could not be reached. Nothing was changed.";}
          catch(TaskCanceledException){return "Discord verification timed out. Nothing was changed.";}
      }
    }
    static bool IsIntendantBot(Dictionary<string,object> fields) {
      object id,bot;
      return fields!=null && fields.TryGetValue("id",out id) && id as string==BotId &&
             fields.TryGetValue("bot",out bot) && bot is bool && (bool)bot;
    }
    static void SaveProtected(string path,string value) {
      byte[] plain=Encoding.Unicode.GetBytes(value), secret=null;
      string tmp=path+".new";
      try {
        secret=ProtectedData.Protect(plain,null,DataProtectionScope.CurrentUser);
        File.WriteAllText(tmp,BitConverter.ToString(secret).Replace("-",""),Encoding.ASCII);
        if(File.Exists(path))File.Replace(tmp,path,null);else File.Move(tmp,path);
      } finally { Array.Clear(plain,0,plain.Length);if(secret!=null)Array.Clear(secret,0,secret.Length);if(File.Exists(tmp))File.Delete(tmp); }
    }
    static string ReadProtected(string path) {
      string hex=File.ReadAllText(path).Trim();
      if(hex.Length<40||hex.Length>4096||hex.Length%2!=0)throw new InvalidDataException();
      byte[] secret=new byte[hex.Length/2], plain=null;
      try{for(int i=0;i<secret.Length;i++)secret[i]=Convert.ToByte(hex.Substring(i*2,2),16);
        plain=ProtectedData.Unprotect(secret,null,DataProtectionScope.CurrentUser);
        return Encoding.Unicode.GetString(plain);
      }finally{Array.Clear(secret,0,secret.Length);if(plain!=null)Array.Clear(plain,0,plain.Length);}
    }
    void StartReceiver(bool automatic=false) {
      if(child!=null || testing || verifyingToken || verifyingPair)return;
      if(!File.Exists(Key) || !File.Exists(Token)){SetStoppedStatus();return;}
      if(!automatic){restarts=0;faultShown=false;retryAfter=null;}
      receiverWanted=true;
      try {
        string bot=ReadProtected(Token),key=ReadProtected(Key);
        if(!Regex.IsMatch(bot,@"^[A-Za-z0-9._-]{30,256}$") || !IsGatewayKey(key))throw new InvalidDataException();
        int id=++serial;blocked=false;
        child=new GatewayChild();
        child.Start(bot,key, line=>Dispatch(id,()=>Observe(line)), code=>Dispatch(id,()=>OnExit(code)));
        StateLabel("Connecting","Waiting for Discord to confirm the Gateway session.",Muted);Record("Receiver started");Buttons();
      } catch {
        StopChild();receiverWanted=false;retryAfter=null;
        StateLabel("Receiver did not start","Check the credential files, Node.js and the app folder.",Amber);
        Record("Could not start receiver");ShowRuntimeIssue();Buttons();
      }
    }
    void Dispatch(int id,Action action) {
      try { BeginInvoke((Action)(()=>{if(!IsDisposed && id==serial)action();})); } catch(InvalidOperationException){}
    }
    void OnExit(int code) {
      bool wasBlocked=blocked;
      StopChild();
      if(wasBlocked) {
        receiverWanted=false;retryAfter=null;
      } else if(receiverWanted && SetupComplete && !exiting) {
        unstableSince=unstableSince??DateTime.UtcNow;
        int delay=RecoveryDelay(restarts++);
        if(delay>0) {
          retryAfter=DateTime.UtcNow.AddSeconds(delay);
          StateLabel("Recovering receiver","Intendant is waiting to restart its disconnected receiver.",Amber);
          Record("Receiver disconnected; recovery queued");
        } else {
          receiverWanted=false;retryAfter=null;
          StateLabel("Recovery paused","The receiver stopped repeatedly. Review recent activity before retrying.",Amber);
          Record("Automatic recovery paused after three attempts");ShowRuntimeIssue();
        }
      } else SetStoppedStatus();
      Buttons();
    }
    void StopReceiver(){
      if(child==null && !receiverWanted)return;
      receiverWanted=false;retryAfter=null;unstableSince=null;restarts=0;faultShown=false;
      bool graceful=StopChild();SetStoppedStatus();Record(graceful?"Receiver stopped cleanly":"Receiver stopped after a shutdown timeout");
    }
    static int RecoveryDelay(int attempt) { return attempt==0?5:attempt==1?15:attempt==2?45:0; }
    void CheckHealth(DateTime now) {
      if(!receiverWanted || !SetupComplete || exiting || verifyingPair || verifyingToken)return;
      if(unstableSince.HasValue && now-unstableSince.Value>=VisibleAfter)ShowRuntimeIssue();
      if(child==null && retryAfter.HasValue && now>=retryAfter.Value){retryAfter=null;StartReceiver(true);}
    }
    void ShowRuntimeIssue() {
      if(faultShown || testing || exiting || !SetupComplete)return;
      faultShown=true;
      ShowWindow();
    }
    bool StopChild(){++serial;var run=child;child=null;if(run==null)return true; bool graceful=run.Stop();run.Dispose();return graceful;}
    void Observe(string line) {
      if(line==null || line.Length>125)return;
      string[] p=line.Split('\t');
      if(p.Length!=3 || p[0]!="INTENDANT_TRAY")return;
      string detail=p[2], name;
      switch(p[1]) {
        case "connected":
          if(detail!="new" && detail!="resumed")return;
          unstableSince=null;retryAfter=null;restarts=0;faultShown=false;
          StateLabel("Connected to Discord","Listening for member events on the servers enabled in Intendant.",Green);
          Record(detail=="new"?"Discord session connected":"Discord session resumed");break;
        case "intake_accepted":
          if(EventNames.TryGetValue(detail,out name))Record(name+" | received by Intendant");
          break;
        case "intake_failed":
        case "wake_failed":
          if(!Regex.IsMatch(detail,@"^([1-5][0-9]{2}|network)$"))return;
          Record((p[1]=="wake_failed"?"Delivery wake failed":"Event not accepted")+(detail=="network"?" | network unavailable":" | HTTP "+detail));break;
        case "coverage_gap":
          unstableSince=unstableSince??DateTime.UtcNow;
          StateLabel("Reconnecting","Discord could not replay all missed events.",Amber);Record("Discord replay gap");break;
        case "reconnecting":
          unstableSince=unstableSince??DateTime.UtcNow;
          StateLabel("Reconnecting","Waiting for the connection to recover.",Amber);Record("Reconnecting to Discord");break;
        case "pairing_failed":
          if(!Regex.IsMatch(detail,@"^([1-5][0-9]{2}|network)$"))return;
          if(detail=="network"){unstableSince=unstableSince??DateTime.UtcNow;Record("Could not reach Intendant for the startup pairing check");break;}
          blocked=true;name=PairingError(detail);StateLabel("Pairing blocked",name,Amber);Record(name);ShowRuntimeIssue();break;
        case "blocked":
          blocked=true;
          if(detail=="gateway_close_4014")name="Turn on Server Members Intent in the Discord Developer Portal.";
          else if(detail=="gateway_close_4004")name="Discord rejected the bot token.";
          else if(detail.StartsWith("intake_http_",StringComparison.Ordinal))name="Intendant rejected event intake. Check the server pairing.";
          else name="Discord rejected the Gateway session.";
          StateLabel("Connection blocked",name,Amber);Record(name);ShowRuntimeIssue();break;
      }
    }
    void LoadRows() {
      if(!File.Exists(logPath))return;
      try {
        if(new FileInfo(logPath).Length>65536)return;
        foreach(string line in File.ReadLines(logPath)) {
          string[] p=line.Split('\t');DateTime parsed;
          if(p.Length==2 && p[1].Length<=108 && DateTime.TryParse(p[0],null,System.Globalization.DateTimeStyles.RoundtripKind,out parsed))rows.Add(line);
        }
        if(rows.Count>200)rows.RemoveRange(0,rows.Count-200);
        for(int i=rows.Count-1;i>=0;i--)AddRow(rows[i],false);
      }catch(IOException){}
    }
    void AddRow(string row,bool top) {
      string[] p=row.Split('\t');var stamp=DateTime.Parse(p[0],null,System.Globalization.DateTimeStyles.RoundtripKind).ToLocalTime();
      if(top)grid.Rows.Insert(0,stamp.ToString("MMM d  HH:mm:ss"),p[1]);else grid.Rows.Add(stamp.ToString("MMM d  HH:mm:ss"),p[1]);
      grid.ClearSelection();
    }
    void Record(string text) {
      string row=DateTime.UtcNow.ToString("o")+"\t"+text;
      rows.Add(row);AddRow(row,true);
      if(rows.Count>200){rows.RemoveAt(0);grid.Rows.RemoveAt(grid.Rows.Count-1);}
      try{
        string tmp=logPath+".new";File.WriteAllLines(tmp,rows);
        if(File.Exists(logPath))File.Replace(tmp,logPath,null);else File.Move(tmp,logPath);
      }catch(IOException){sub.Text="History could not be saved to the app folder.";}
    }
    int SelfTest() {
      GatewayUpdates.SelfTest();
      GatewayUpdateInstall.SelfTest(State);
      if(RecoveryDelay(0)!=5 || RecoveryDelay(2)!=45 || RecoveryDelay(3)!=0)throw new Exception("Automatic recovery limits mismatch");
      string prefix="INTENDANT_TRAY\t";int before=grid.Rows.Count;
      Observe(prefix+"connected\tnew");Observe(prefix+"intake_accepted\tmember_join");
      Observe(prefix+"intake_accepted\tPRIVATE-DO-NOT-LOG");Observe(prefix+"intake_failed\t429");
      if(grid.Rows.Count!=before+3 || status.Text!="Connected to Discord" || File.ReadAllText(logPath).Contains("PRIVATE-DO-NOT-LOG"))throw new Exception("History or state mismatch");
      StartPosition=FormStartPosition.Manual; Location=new Point(-10000,-10000);ShowInTaskbar=false;
      Show();Application.DoEvents();PerformLayout();
      using(var shot=new Bitmap(Width,Height)){DrawToBitmap(shot,new Rectangle(0,0,Width,Height));shot.Save(Path.Combine(State,"self-test-preview.png"));}
      Hide();
      using(var setup=CreateConnectionDialog(true))CaptureDialog(setup,"self-test-setup.png");
      using(var pairing=CreatePairingDialog(true))CaptureDialog(pairing,"self-test-pairing.png");
      using(var settings=CreateConnectionDialog(false))CaptureDialog(settings,"self-test-settings.png");
      if(SetThreadExecutionState(Continuous|SystemRequired)==0)throw new Exception("Windows rejected the sleep prevention request");
      SetThreadExecutionState(Continuous);
      if(!IsIntendantBot(new Dictionary<string,object>{{"id",BotId},{"bot",true}}) ||
         IsIntendantBot(new Dictionary<string,object>{{"id","0000000000000000000"},{"bot",true}}))
        throw new Exception("Bot identity check accepted wrong identity");
      string gen=NewPairingKey();
      if(!IsGatewayKey(gen) || gen==NewPairingKey() || IsGatewayKey("bad-key"))throw new Exception("Pairing credential validation failed");
      string sample=Path.Combine(State,"self-test-credential.dpapi");
      try {
        SaveProtected(sample,"MockOnly.NotValidOrSent_123456789");
        if(ReadProtected(sample)!="MockOnly.NotValidOrSent_123456789")throw new Exception("Credential storage failed");
      } finally { if(File.Exists(sample))File.Delete(sample); }
      File.WriteAllText(Path.Combine(State,"self-test-result.txt"),"Passed: signed-intake wording, status updates, log redaction, history, encrypted credential storage, keep-awake, release verification and atomic replacement/rollback. No network.");
      return 0;
    }
    static void CaptureDialog(Form dialog,string file) {
      dialog.StartPosition=FormStartPosition.Manual;dialog.Location=new Point(-10000,-10000);
      dialog.Show();Application.DoEvents();dialog.PerformLayout();
      using(var shot=new Bitmap(dialog.Width,dialog.Height)) {
        dialog.DrawToBitmap(shot,new Rectangle(0,0,dialog.Width,dialog.Height));
        shot.Save(Path.Combine(State,file));
      }
      dialog.Hide();
    }
    protected override void Dispose(bool disposing){if(disposing){healthTimer.Stop();healthTimer.Dispose();updatesTimer.Stop();updatesTimer.Dispose();StopChild();tray.Visible=false;tray.Dispose();}base.Dispose(disposing);}

    sealed class GatewayChild : IDisposable {
      Process p;
      IntPtr job;
      [StructLayout(LayoutKind.Sequential)] struct BasicLimits {
        public long processTime,jobTime;public uint flags;public UIntPtr min,max;public uint processes;public UIntPtr affinity;public uint priority,schedule;
      }
      [StructLayout(LayoutKind.Sequential)] struct Limits {
        public BasicLimits basic;public ulong r,w,o,rb,wb,ob;public UIntPtr p,j,peakP,peakJ;
      }
      [DllImport("kernel32",SetLastError=true)]static extern IntPtr CreateJobObject(IntPtr a,string n);
      [DllImport("kernel32",SetLastError=true)]static extern bool SetInformationJobObject(IntPtr h,int c,ref Limits l,uint len);
      [DllImport("kernel32",SetLastError=true)]static extern bool AssignProcessToJobObject(IntPtr h,IntPtr p);
      [DllImport("kernel32")]static extern bool CloseHandle(IntPtr h);
      static ProcessStartInfo GatewayInfo(string mode,string key) {
        string node=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"nodejs","node.exe");
        if(!File.Exists(node))throw new FileNotFoundException();
        var info=new ProcessStartInfo(node,"\""+Path.Combine(Runtime,"intendant-community-gateway.mjs")+"\" "+mode){
          WorkingDirectory=Root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true};
        foreach(string name in new[]{"NODE_OPTIONS","NODE_EXTRA_CA_CERTS","NODE_TLS_REJECT_UNAUTHORIZED","INTENDANT_MESSAGE_STATS_GUILDS","INTENDANT_VOICE_STATS_GUILDS","INTENDANT_REACTION_ROLE_GUILDS","INTENDANT_GATEWAY_START","INTENDANT_GATEWAY_TRAY","DISCORD_BOT_TOKEN"})info.EnvironmentVariables.Remove(name);
        info.EnvironmentVariables["INTENDANT_GATEWAY_STATE_DIR"]=Path.Combine(State,"gateway");
        info.EnvironmentVariables["INTENDANT_COMMUNITY_ENDPOINT"]=Endpoint+"/api/internal/community/events";
        info.EnvironmentVariables.Remove("INTENDANT_ANNOUNCEMENT_WAKE_GUILDS");
        info.EnvironmentVariables.Remove("INTENDANT_COMMUNITY_GUILD_KEYS");
        info.EnvironmentVariables["INTENDANT_GATEWAY_TOKEN"]=key;
        return info;
      }
      public static string CheckPairing(string key) {
        var info=GatewayInfo("--pairing-check",key);
        string result="network";
        using(var p=new Process{StartInfo=info}) {
          p.OutputDataReceived+=(s,e)=>{
            if(e.Data!=null && Regex.IsMatch(e.Data,@"^PAIRING_STATUS ([1-5][0-9]{2}|network)$"))result=e.Data.Substring(15);};
          p.ErrorDataReceived+=(s,e)=>{};
          try { if(!p.Start())return "network"; }
          finally { info.EnvironmentVariables.Remove("INTENDANT_GATEWAY_TOKEN"); }
          p.StandardInput.Close();p.BeginOutputReadLine();p.BeginErrorReadLine();
          if(!p.WaitForExit(12000)){p.Kill();return "network";}
          p.WaitForExit();
          return result;
        }
      }
      public void Start(string token,string key,Action<string> observe,Action<int> exit) {
        job=CreateJobObject(IntPtr.Zero,null);
        var limits=new Limits();limits.basic.flags=0x2000;
        if(job==IntPtr.Zero || !SetInformationJobObject(job,9,ref limits,(uint)Marshal.SizeOf(typeof(Limits))))throw new InvalidOperationException();
        var info=GatewayInfo("--run",key);
        info.EnvironmentVariables["INTENDANT_GATEWAY_TRAY"]="1";
        info.EnvironmentVariables["INTENDANT_GATEWAY_START"]="1";
        info.EnvironmentVariables["DISCORD_BOT_TOKEN"]=token;
        p=new Process{StartInfo=info,EnableRaisingEvents=true};
        p.OutputDataReceived+=(s,e)=>{if(e.Data!=null)observe(e.Data);};
        p.ErrorDataReceived+=(s,e)=>{}; // Never store raw child errors or third-party payloads.
        p.Exited+=(s,e)=>{try{var finished=(Process)s;finished.WaitForExit();exit(finished.ExitCode);}catch(InvalidOperationException){}};
        try { if(!p.Start())throw new InvalidOperationException(); }
        finally {info.EnvironmentVariables.Remove("DISCORD_BOT_TOKEN");info.EnvironmentVariables.Remove("INTENDANT_GATEWAY_TOKEN");}
        if(!AssignProcessToJobObject(job,p.Handle)){p.Kill();throw new InvalidOperationException();}
        p.BeginOutputReadLine();p.BeginErrorReadLine();
      }
      public bool Stop() {
        if(p==null)return true;
        try {if(p.HasExited)return true;p.StandardInput.Close();if(p.WaitForExit(5500))return true;p.Kill();p.WaitForExit(1500);return false;}
        catch(InvalidOperationException){return true;}
        catch(System.ComponentModel.Win32Exception){return false;}
      }
      public void Dispose(){if(job!=IntPtr.Zero){CloseHandle(job);job=IntPtr.Zero;}if(p!=null){p.Dispose();p=null;}}
    }
}
