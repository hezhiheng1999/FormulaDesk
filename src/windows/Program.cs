using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace FormulaDesk
{
    static class Program
    {
        [STAThread]
        static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            try
            {
                using (var instance = SingleInstance.Create(AppDomain.CurrentDomain.BaseDirectory))
                {
                    if (!instance.IsPrimary) { instance.SignalPrimary(); return; }
                    using (var window = new DeskWindow())
                    {
                        window.Shown += (sender, args) => {
                            var ui = SynchronizationContext.Current;
                            instance.StartListening(() => ui.Post(state => {
                                if (!window.IsDisposed && !window.Disposing) window.ShowEditor();
                            }, null));
                        };
                        Application.Run(window);
                    }
                }
            }
            catch (Win32Exception error) { InstanceError(error); }
            catch (IOException error) { InstanceError(error); }
            catch (UnauthorizedAccessException error) { InstanceError(error); }
            catch (WaitHandleCannotBeOpenedException error) { InstanceError(error); }
        }

        static void InstanceError(Exception error)
        {
            MessageBox.Show("实例协调失败。\n" + error.Message, "FormulaDesk", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    sealed class DeskWindow : Form
    {
        const string Page = "https://formuladesk.example/index.html";
        const int PinCommand = 0x1F10;
        const int HotKeyId = 1;
        readonly WebView2 web = new WebView2();
        readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 32 * 1024 * 1024, RecursionLimit = 64 };
        readonly PinToggle pin = new PinToggle();
        readonly Panel caption = new Panel();
        readonly Label title = new Label();
        readonly PictureBox logo = new PictureBox();
        readonly FlowLayoutPanel actions = new FlowLayoutPanel();
        readonly ToolTip hints = new ToolTip();
        readonly string formulaStatePath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, FormulaStateStore.FileName);
        bool ready;
        bool sized;
        bool expanded;
        double collapsedHeight96;
        double naturalBase96;
        int dpi = 96;
        Rectangle normalBounds;
        Rectangle normalArea;
        int normalDpi;
        bool minimizedFromNormal;
        bool minimized;
        bool hotKeyRegistered;
        bool shown;
        string hotKeyError;
        bool libraryBusy;
        bool editorStarted;
        bool formulaLoadFailed;
        bool closing;
        bool closeApproved;

        public DeskWindow()
        {
            Text = "FormulaDesk";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            FormBorderStyle = FormBorderStyle.None;
            // A narrow exposed edge keeps native resizing available beside WebView2.
            BackColor = Color.FromArgb(243, 244, 246);
            AutoScaleMode = AutoScaleMode.None;
            StartPosition = FormStartPosition.Manual;
            var area = Screen.PrimaryScreen.WorkingArea;
            Location = area.Location;
            TopMost = true;
            web.Dock = DockStyle.Fill;
            Controls.Add(web);
            BuildCaption();
            Shown += async (sender, args) => await Initialize();
            FormClosing += ConfirmClose;
        }

        protected override CreateParams CreateParams
        {
            get
            {
                var parameters = base.CreateParams;
                // Retain DWM frame styles; WM_NCCALCSIZE removes the system caption.
                parameters.Style |= 0x00C00000 | 0x40000 | 0x20000 | 0x10000 | 0x80000;
                return parameters;
            }
        }

        void BuildCaption()
        {
            caption.Dock = DockStyle.Top;
            caption.BackColor = BackColor;
            title.Text = "FormulaDesk";
            title.Dock = DockStyle.Fill;
            title.TextAlign = ContentAlignment.MiddleLeft;
            title.Font = SystemFonts.MessageBoxFont;
            logo.Image = Icon.ToBitmap();
            logo.SizeMode = PictureBoxSizeMode.Zoom;
            actions.Dock = DockStyle.Right;
            actions.WrapContents = false;
            actions.Margin = actions.Padding = Padding.Empty;
            pin.CheckedChanged += (sender, e) => { TopMost = pin.Checked; UpdatePin(); };
            actions.Controls.Add(pin);
            actions.Controls.Add(CaptionButton("−", "最小化", Minimize));
            actions.Controls.Add(CaptionButton("□", "最大化或还原", ToggleMaximize));
            actions.Controls.Add(CaptionButton("×", "关闭", Close));
            caption.Controls.Add(title);
            caption.Controls.Add(logo);
            caption.Controls.Add(actions);
            logo.BringToFront();
            Controls.Add(caption);
            web.BringToFront();
            MouseEventHandler drag = (sender, e) => {
                if (e.Button != MouseButtons.Left) return;
                ReleaseCapture();
                SendMessage(Handle, 0xA1, (IntPtr)2, IntPtr.Zero);
            };
            title.MouseDown += drag;
            logo.MouseDown += drag;
            MouseEventHandler menu = (sender, e) => {
                if (e.Button != MouseButtons.Right) return;
                Point point = ((Control)sender).PointToScreen(e.Location);
                uint command = TrackPopupMenu(GetSystemMenu(Handle, false), 0x102,
                    point.X, point.Y, 0, Handle, IntPtr.Zero);
                if (command != 0) SendMessage(Handle, 0x112, (IntPtr)command, IntPtr.Zero);
            };
            title.MouseUp += menu;
            logo.MouseUp += menu;
            title.DoubleClick += (sender, e) => ToggleMaximize();
            UpdatePin();
        }

        Button CaptionButton(string text, string label, Action click)
        {
            var button = new Button { Text = text, AccessibleName = label, FlatStyle = FlatStyle.Flat,
                Margin = Padding.Empty, TabStop = true,
                Font = new Font("Segoe UI", 13), BackColor = caption.BackColor };
            button.FlatAppearance.BorderSize = 0;
            hints.SetToolTip(button, label);
            button.Click += (sender, e) => click();
            return button;
        }

        int Px(int logical) { return WindowMetrics.Scale(logical, dpi); }

        void ApplyChrome(Rectangle area)
        {
            SuspendLayout();
            Padding = new Padding(Px(3));
            caption.Height = Px(32);
            title.Padding = new Padding(Px(34), 0, 0, 0);
            logo.Size = new Size(Px(18), Px(18));
            logo.Location = new Point(Px(9), (caption.Height - logo.Height) / 2);
            actions.Width = actions.Controls.Count * Px(40);
            foreach (Control action in actions.Controls) action.Size = new Size(Px(40), caption.Height);
            MinimumSize = new Size(Math.Min(Px(400), area.Width), Math.Min(Px(220), area.Height));
            ResumeLayout(true);
        }

        protected override void OnLoad(EventArgs e)
        {
            dpi = DeviceDpi;
            var area = Screen.FromControl(this).WorkingArea;
            ApplyChrome(area);
            Bounds = WindowMetrics.Clamp(new Rectangle(area.Right - Px(590), area.Top + Px(30),
                Px(560), Px(560)), area);
            base.OnLoad(e);
        }

        protected override void OnDpiChanged(DpiChangedEventArgs e)
        {
            base.OnDpiChanged(e);
            // This form owns the device-pixel bounds, including its custom caption.
            e.Cancel = true;
            dpi = e.DeviceDpiNew;
            var area = Screen.FromRectangle(e.SuggestedRectangle).WorkingArea;
            ApplyChrome(area);
            if (WindowState == FormWindowState.Normal)
                Bounds = WindowMetrics.Clamp(e.SuggestedRectangle, area);
            RequestLayoutReport();
        }

        void RememberNormal()
        {
            normalBounds = Bounds;
            normalArea = Screen.FromControl(this).WorkingArea;
            normalDpi = dpi;
        }

        void RestoreNormal(Rectangle area)
        {
            if (normalBounds.IsEmpty || WindowState != FormWindowState.Normal) return;
            double ratio = (double)dpi / normalDpi;
            var target = new Rectangle(area.Left + (int)Math.Round((normalBounds.Left - normalArea.Left) * ratio),
                area.Top + (int)Math.Round((normalBounds.Top - normalArea.Top) * ratio),
                (int)Math.Round(normalBounds.Width * ratio), (int)Math.Round(normalBounds.Height * ratio));
            Bounds = WindowMetrics.Clamp(target, area);
            RequestLayoutReport();
        }

        void RequestLayoutReport()
        {
            if (ready) web.CoreWebView2.PostWebMessageAsJson("{\"type\":\"measure\"}");
        }

        void ToggleMaximize()
        {
            if (WindowState == FormWindowState.Maximized)
            {
                var area = Screen.FromControl(this).WorkingArea;
                WindowState = FormWindowState.Normal;
                RestoreNormal(area);
                return;
            }
            if (WindowState == FormWindowState.Normal) RememberNormal();
            WindowState = FormWindowState.Maximized;
        }

        void Minimize()
        {
            minimizedFromNormal = WindowState == FormWindowState.Normal;
            if (minimizedFromNormal) RememberNormal();
            WindowState = FormWindowState.Minimized;
        }

        public void ShowEditor()
        {
            if (!Visible) Show();
            if (WindowState == FormWindowState.Minimized) ShowWindow(Handle, 9); // SW_RESTORE
            IntPtr target = IsWindowEnabled(Handle) ? Handle : GetLastActivePopup(Handle);
            if (SetForegroundWindow(target))
            {
                if (target == Handle && ready && !ContainsFocus) web.Focus();
            }
            else
            {
                var flash = new FlashInfo { Size = (uint)Marshal.SizeOf(typeof(FlashInfo)), Window = Handle,
                    Flags = 3, Count = 3 };
                FlashWindowEx(ref flash);
            }
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            shown = true;
            if (hotKeyError != null) BeginInvoke((Action)ReportHotKeyError);
        }

        void ReportHotKeyError()
        {
            if (hotKeyError == null || IsDisposed) return;
            MessageBox.Show(this, "无法注册 Ctrl+Alt+F：" + hotKeyError +
                "\n仍可正常编辑，再次启动本目录中的 FormulaDesk.exe 可显示窗口。",
                "FormulaDesk", MessageBoxButtons.OK, MessageBoxIcon.Information);
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            hotKeyRegistered = RegisterHotKey(Handle, HotKeyId, 0x4000 | 0x2 | 0x1, (uint)Keys.F);
            hotKeyError = hotKeyRegistered ? null : new Win32Exception(Marshal.GetLastWin32Error()).Message;
            if (shown && hotKeyError != null) BeginInvoke((Action)ReportHotKeyError);
            if (Environment.OSVersion.Version >= new Version(10, 0, 22000))
            {
                int round = 2; // DWMWCP_ROUND; Windows 11 owns the corner clipping.
                Marshal.ThrowExceptionForHR(DwmSetWindowAttribute(Handle, 33, ref round, sizeof(int)));
            }
            var menu = GetSystemMenu(Handle, false);
            AppendMenu(menu, 0x800, UIntPtr.Zero, "");
            AppendMenu(menu, 0, (UIntPtr)PinCommand, "窗口置顶(&T)");
            UpdatePin();
        }

        protected override void OnHandleDestroyed(EventArgs e)
        {
            if (hotKeyRegistered) UnregisterHotKey(Handle, HotKeyId);
            hotKeyRegistered = false;
            base.OnHandleDestroyed(e);
        }

        void UpdatePin()
        {
            CheckMenuItem(GetSystemMenu(Handle, false), PinCommand, TopMost ? 8u : 0u);
            pin.Checked = TopMost;
            pin.AccessibleDescription = TopMost ? "置顶已开启" : "置顶已关闭";
            hints.SetToolTip(pin, TopMost ? "取消置顶" : "开启置顶");
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == 0x0312 && m.WParam == (IntPtr)HotKeyId)
            {
                if (!closing && Visible && WindowState != FormWindowState.Minimized && GetForegroundWindow() == Handle &&
                    IsWindowEnabled(Handle)) Hide();
                else ShowEditor();
                return;
            }
            if (m.Msg == 0x112 && (m.WParam.ToInt32() & 0xFFF0) == 0xF020)
            {
                Minimize();
                return;
            }
            if (m.Msg == 0x112 && ((m.WParam.ToInt32() & 0xFFF0) == 0xF030 ||
                ((m.WParam.ToInt32() & 0xFFF0) == 0xF120 && WindowState == FormWindowState.Maximized)))
            {
                ToggleMaximize();
                return;
            }
            if (m.Msg == 0x83)
            {
                if (IsZoomed(m.HWnd))
                {
                    // Windows can extend a maximized resize frame beyond the monitor. Keep its client reachable.
                    var frame = (NativeRect)Marshal.PtrToStructure(m.LParam, typeof(NativeRect));
                    var proposed = Rectangle.FromLTRB(frame.Left, frame.Top, frame.Right, frame.Bottom);
                    var client = Rectangle.Intersect(proposed, Screen.FromRectangle(proposed).WorkingArea);
                    if (!client.IsEmpty)
                    {
                        frame.Left = client.Left; frame.Top = client.Top;
                        frame.Right = client.Right; frame.Bottom = client.Bottom;
                        Marshal.StructureToPtr(frame, m.LParam, false);
                    }
                }
                m.Result = IntPtr.Zero;
                return;
            }
            if (m.Msg == 0x112 && (m.WParam.ToInt32() & 0xFFF0) == PinCommand)
            {
                TopMost = !TopMost;
                UpdatePin();
                return;
            }
            base.WndProc(ref m);
            if (m.Msg == 0x24) // WM_GETMINMAXINFO. The custom client fills the entire frame.
            {
                var screen = Screen.FromHandle(m.HWnd);
                var maximum = WindowMetrics.Maximized(screen.Bounds, screen.WorkingArea);
                var limits = (MinMaxInfo)Marshal.PtrToStructure(m.LParam, typeof(MinMaxInfo));
                limits.MaxPosition = maximum.Location;
                limits.MaxSize = new Point(maximum.Width, maximum.Height);
                Marshal.StructureToPtr(limits, m.LParam, false);
            }
            if (m.Msg == 0x5) // WM_SIZE: wait until the native restore has finished.
            {
                if (m.WParam == (IntPtr)1) minimized = true;
                else if (minimized)
                {
                    minimized = false;
                    bool restoreNormal = minimizedFromNormal && m.WParam == IntPtr.Zero;
                    minimizedFromNormal = false;
                    if (restoreNormal)
                    {
                        BeginInvoke((Action)(() => RestoreNormal(Screen.FromControl(this).WorkingArea)));
                    }
                }
            }
            if (m.Msg == 0x84 && m.Result == (IntPtr)1 && WindowState == FormWindowState.Normal)
            {
                long position = m.LParam.ToInt64();
                Point point = PointToClient(new Point((short)(position & 0xFFFF), (short)((position >> 16) & 0xFFFF)));
                int edge = Px(5);
                bool left = point.X < edge, right = point.X >= ClientSize.Width - edge;
                bool top = point.Y < edge, bottom = point.Y >= ClientSize.Height - edge;
                int hit = top ? (left ? 13 : right ? 14 : 12) : bottom ? (left ? 16 : right ? 17 : 15) : left ? 10 : right ? 11 : 1;
                m.Result = (IntPtr)hit;
            }
            if (IsHandleCreated && (m.Msg == 0x7E || (m.Msg == 0x1A && m.WParam == (IntPtr)47)))
            {
                var area = Screen.FromControl(this).WorkingArea;
                ApplyChrome(area);
                if (WindowState == FormWindowState.Normal) Bounds = WindowMetrics.Clamp(Bounds, area);
                RequestLayoutReport();
            }
        }

        async System.Threading.Tasks.Task Initialize()
        {
            try
            {
                string root = AppDomain.CurrentDomain.BaseDirectory;
                string app = Path.Combine(root, "app");
                if (!File.Exists(Path.Combine(app, "index.html")))
                    throw new FileNotFoundException("缺少 app/index.html，请完整解压便携包。");
                CoreWebView2Environment.GetAvailableBrowserVersionString();
                string data = Path.Combine(root, "WebView2Data");
                Directory.CreateDirectory(data);
                var environment = await CoreWebView2Environment.CreateAsync(null, data);
                await web.EnsureCoreWebView2Async(environment);
                var core = web.CoreWebView2;
                core.Settings.IsGeneralAutofillEnabled = false;
                core.Settings.IsPasswordAutosaveEnabled = false;
                core.Settings.AreDefaultContextMenusEnabled = false;
                core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                core.Settings.AreDevToolsEnabled = false;
                core.Settings.IsStatusBarEnabled = false;
                // WebView's built-in confirmation extends beyond a 400 px view.
                core.Settings.AreDefaultScriptDialogsEnabled = false;
                core.ScriptDialogOpening += ScriptDialogOpening;
                web.ZoomFactor = 1;
                core.SetVirtualHostNameToFolderMapping("formuladesk.example", app, CoreWebView2HostResourceAccessKind.Deny);
                core.NavigationStarting += (sender, e) => { e.Cancel = e.Uri != Page; };
                core.NewWindowRequested += (sender, e) => { e.Handled = true; };
                core.PermissionRequested += (sender, e) => { e.State = CoreWebView2PermissionState.Deny; };
                core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
                core.WebResourceRequested += (sender, e) =>
                {
                    if (!e.Request.Uri.StartsWith("https://formuladesk.example/", StringComparison.Ordinal) &&
                        !e.Request.Uri.StartsWith("data:", StringComparison.Ordinal))
                        e.Response = environment.CreateWebResourceResponse(null, 403, "Offline only", "");
                };
                core.WebMessageReceived += ReceiveMessage;
                core.NavigationCompleted += (sender, e) =>
                {
                    ready = e.IsSuccess;
                    if (!e.IsSuccess)
                        MessageBox.Show(this, "本地页面加载失败，错误为 " + e.WebErrorStatus, "FormulaDesk");
                };
                core.ProcessFailed += (sender, e) =>
                {
                    ready = false;
                    MessageBox.Show(this, "编辑器进程中断，请在关闭前复制仍可访问的内容。", "FormulaDesk");
                };
                core.Navigate(Page);
            }
            catch (WebView2RuntimeNotFoundException)
            {
                StartupError("系统缺少 WebView2 Runtime。可安装微软运行时，或打开 app/index.html 使用浏览器版。");
            }
            catch (Exception error)
            {
                // Initialization is a UI boundary. Preserve the concrete failure for the user.
                StartupError("启动失败。请使用可写目录并完整解压便携包。\n" + error.Message);
            }
        }

        void StartupError(string reason)
        {
            MessageBox.Show(this, reason, "FormulaDesk", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }

        void ReceiveMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (e.Source != Page) return;
            Dictionary<string, object> message;
            try
            {
                message = json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson);
            }
            catch (ArgumentException) { return; }
            if (message == null || !message.ContainsKey("type")) return;
            string type = message["type"] as string;
            if (type == "library-request") { QueueLibrary(message); return; }
            if (type == "last-formula-load")
            {
                if (message.Count == 1 && !editorStarted) BeginInvoke((Action)RestoreLastFormula);
                return;
            }
            if (type != "layout") return;
            double baseCss, totalCss, scale;
            object panel;
            if (!Number(message, "base", out baseCss) || !Number(message, "total", out totalCss) ||
                !Number(message, "scale", out scale) || scale < 0.5 || scale > 5 ||
                !message.TryGetValue("panel", out panel) ||
                (panel != null && panel as string != "examples" && panel as string != "textRender" &&
                    panel as string != "source" && panel as string != "help" && panel as string != "matrix"))
                return;
            bool isExpanded = panel != null;
            if (WindowState != FormWindowState.Normal) return;
            double base96 = Math.Ceiling(baseCss * scale) * 96.0 / dpi;
            if (!sized)
            {
                collapsedHeight96 = base96 + (Height - web.ClientSize.Height) * 96.0 / dpi;
                sized = true;
            }
            else if (!expanded) collapsedHeight96 = Height * 96.0 / dpi + base96 - naturalBase96;
            else collapsedHeight96 += base96 - naturalBase96;
            naturalBase96 = base96;
            int baseline = (int)Math.Round(collapsedHeight96 * dpi / 96);
            int addition = isExpanded ? (int)Math.Ceiling(Math.Max(0, totalCss - baseCss) * scale) : 0;
            int limit = Math.Max(MinimumSize.Height, Screen.FromControl(this).WorkingArea.Bottom - Top);
            int target = Math.Min(limit, WindowHeight.Calculate(baseline, addition, limit, isExpanded));
            expanded = isExpanded;
            if (Height != target) Height = target;
        }

        static bool Number(Dictionary<string, object> data, string key, out double value)
        {
            object item;
            value = 0;
            if (!data.TryGetValue(key, out item) || !(item is int || item is decimal || item is double))
                return false;
            value = Convert.ToDouble(item);
            return !Double.IsNaN(value) && !Double.IsInfinity(value) && value >= 0 && value <= 100000;
        }

        void RestoreLastFormula()
        {
            if (editorStarted || web.CoreWebView2 == null || web.CoreWebView2.Source != Page) return;
            string latexJson = null;
            string failure = null;
            try { latexJson = FormulaStateStore.Read(formulaStatePath); }
            catch (InvalidDataException error) { failure = error.Message; }
            catch (IOException error) { failure = error.Message; }
            catch (UnauthorizedAccessException error) { failure = error.Message; }
            if (failure != null)
            {
                formulaLoadFailed = true;
                MessageBox.Show(this, "未能恢复上次关闭时的公式。原记录已保留。\n" + failure,
                    "FormulaDesk", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                if (IsDisposed || Disposing || web.CoreWebView2 == null) return;
            }
            web.CoreWebView2.PostWebMessageAsJson(json.Serialize(new { type = "last-formula-result", latexJson }));
            editorStarted = true;
        }

        void ScriptDialogOpening(object sender, CoreWebView2ScriptDialogOpeningEventArgs e)
        {
            if (e.Uri != Page) return;
            bool confirmation = e.Kind == CoreWebView2ScriptDialogKind.Confirm ||
                e.Kind == CoreWebView2ScriptDialogKind.Beforeunload;
            // FormulaDesk has no JavaScript prompt input; unexpected prompts are cancelled.
            if (!confirmation && e.Kind != CoreWebView2ScriptDialogKind.Alert) return;
            var deferral = e.GetDeferral();
            // Leave the WebView callback before opening a modal native window.
            BeginInvoke((Action)(() =>
            {
                try
                {
                    var result = MessageBox.Show(this, e.Message, "FormulaDesk",
                        confirmation ? MessageBoxButtons.OKCancel : MessageBoxButtons.OK,
                        confirmation ? MessageBoxIcon.Question : MessageBoxIcon.Information,
                        confirmation ? MessageBoxDefaultButton.Button2 : MessageBoxDefaultButton.Button1);
                    if (result == DialogResult.OK) e.Accept();
                }
                finally { deferral.Complete(); }
            }));
        }

        void QueueLibrary(Dictionary<string, object> request)
        {
            object idValue, actionValue;
            if (!request.TryGetValue("id", out idValue) || !(idValue is int) ||
                !request.TryGetValue("action", out actionValue) || !(actionValue is string)) return;
            int id = (int)idValue;
            string action = (string)actionValue;
            if (libraryBusy || closing) { LibraryResult(id, false, null, "正在处理其他操作，请稍后再试。", false, false); return; }
            libraryBusy = true;
            BeginInvoke((Action)(() => RunLibrary(id, action, request)));
        }

        void LibraryResult(int id, bool ok, string text, string error, bool missing, bool cancelled)
        {
            if (web.CoreWebView2 == null || web.CoreWebView2.Source != Page) return;
            web.CoreWebView2.PostWebMessageAsJson(json.Serialize(new {
                type = "library-result", id, ok, text, error, missing, cancelled
            }));
        }

        void RunLibrary(int id, string action, Dictionary<string, object> request)
        {
            const string filter = "FormulaDesk 公式库 (*.library.json)|*.library.json|JSON 文件 (*.json)|*.json";
            string path = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "FormulaDesk.library.json");
            try
            {
                if (action == "load" || action == "recover")
                {
                    if (action == "recover") path += ".bak";
                    if (!File.Exists(path)) { LibraryResult(id, true, null, null, true, false); return; }
                    LibraryResult(id, true, LibraryStore.Read(path), null, false, false);
                }
                else if (action == "save" || action == "export")
                {
                    object textValue, replaceValue;
                    if (!request.TryGetValue("text", out textValue) || !(textValue is string))
                        throw new InvalidDataException("缺少公式库内容。");
                    bool replaceDamaged = request.TryGetValue("replaceDamaged", out replaceValue) && Equals(replaceValue, true);
                    if (action == "export")
                    {
                        using (var dialog = new SaveFileDialog { Title = "导出公式库备份", Filter = filter,
                            DefaultExt = "library.json", FileName = "公式库.library.json", RestoreDirectory = true,
                            SupportMultiDottedExtensions = true, OverwritePrompt = true })
                        {
                            if (dialog.ShowDialog(this) != DialogResult.OK) { LibraryResult(id, true, null, null, false, true); return; }
                            LibraryStore.WriteAtomic(dialog.FileName, (string)textValue, false, false);
                        }
                    }
                    else LibraryStore.WriteAtomic(path, (string)textValue, replaceDamaged);
                    LibraryResult(id, true, null, null, false, false);
                }
                else if (action == "import")
                {
                    using (var dialog = new OpenFileDialog { Title = "选择要导入的公式库", Filter = filter,
                        CheckFileExists = true, RestoreDirectory = true })
                    {
                        if (dialog.ShowDialog(this) != DialogResult.OK) { LibraryResult(id, true, null, null, false, true); return; }
                        LibraryResult(id, true, LibraryStore.Read(dialog.FileName), null, false, false);
                    }
                }
                else throw new InvalidDataException("未知的公式库操作。");
            }
            catch (InvalidDataException e) { LibraryResult(id, false, null, e.Message, false, false); }
            catch (IOException e) { LibraryResult(id, false, null, "公式库文件读写失败：" + e.Message, false, false); }
            catch (UnauthorizedAccessException e) { LibraryResult(id, false, null, "无法访问公式库文件：" + e.Message, false, false); }
            catch (InvalidOperationException e) { LibraryResult(id, false, null, e.Message, false, false); }
            catch (COMException e) { LibraryResult(id, false, null, "文件选择操作失败：" + e.Message, false, false); }
            finally { libraryBusy = false; }
        }

        void ConfirmClose(object sender, FormClosingEventArgs e)
        {
            // WinForms also uses TaskManagerClosing for a plain WM_CLOSE.
            if (closeApproved || (e.CloseReason != CloseReason.UserClosing &&
                e.CloseReason != CloseReason.TaskManagerClosing)) return;
            if (libraryBusy || closing) { e.Cancel = true; return; }
            if (!editorStarted) return;
            e.Cancel = true;
            closing = true;
            // Stop native input (and leave any IME composition) before asking the
            // renderer for the last edit and both unsaved-content flags.
            web.Enabled = false;
            BeginInvoke((Action)(async () => await SaveAndClose()));
        }

        async Task SaveAndClose()
        {
            try
            {
                if (!ready || web.CoreWebView2.Source != Page)
                    throw new InvalidOperationException("编辑器已中断。");
                var capture = web.CoreWebView2.ExecuteScriptAsync("window.FormulaDeskClose.capture()");
                if (await Task.WhenAny(capture, Task.Delay(5000)) != capture)
                {
                    // Observe a late WebView failure even if the user has cancelled the close.
                    var observed = capture.ContinueWith(task => task.Exception, TaskContinuationOptions.OnlyOnFaulted);
                    throw new InvalidOperationException("等待编辑器响应超时。");
                }
                if (!ready) throw new InvalidOperationException("编辑器已中断。");
                var state = json.Deserialize<Dictionary<string, object>>(await capture);
                object latex, note, library;
                if (state == null || !state.TryGetValue("latexJson", out latex) || !(latex is string) ||
                    !state.TryGetValue("noteDirty", out note) || !(note is bool) ||
                    !state.TryGetValue("libraryDirty", out library) || !(library is bool))
                    throw new InvalidDataException("未能取得当前公式和编辑状态。");

                string warning = (bool)note ? "补充说明尚未复制。\n" : "";
                if ((bool)library) warning += "公式库还有未保存的修改。\n";
                if (warning.Length > 0 &&
                    MessageBox.Show(this, warning + "确定关闭？", "FormulaDesk", MessageBoxButtons.YesNo,
                        MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;

                if (formulaLoadFailed)
                {
                    var choice = MessageBox.Show(this, "上次的公式记录读取失败。请选择是否用当前公式替换它。\n"
                        + "选“是”更新记录并关闭，选“否”保留原记录并关闭，选“取消”继续编辑。",
                        "FormulaDesk", MessageBoxButtons.YesNoCancel, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button3);
                    if (choice == DialogResult.Cancel) return;
                    if (choice == DialogResult.No) { closeApproved = true; return; }
                }
                FormulaStateStore.WriteAtomic(formulaStatePath, (string)latex);
                closeApproved = true;
            }
            catch (InvalidDataException error) { ReportSaveFailure(error); }
            catch (IOException error) { ReportSaveFailure(error); }
            catch (UnauthorizedAccessException error) { ReportSaveFailure(error); }
            catch (InvalidOperationException error) { ReportSaveFailure(error); }
            catch (ArgumentException error) { ReportSaveFailure(error); }
            catch (COMException error) { ReportSaveFailure(error); }
            finally
            {
                if (closeApproved) Close();
                else
                {
                    closing = false;
                    web.Enabled = true;
                }
            }
        }

        void ReportSaveFailure(Exception error)
        {
            closeApproved = MessageBox.Show(this, "未能保存当前公式。\n" + error.Message +
                "\n仍要关闭？选择“否”可继续编辑。", "FormulaDesk",
                MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) == DialogResult.Yes;
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) { web.Dispose(); hints.Dispose(); }
            base.Dispose(disposing);
        }

        [DllImport("user32.dll")] static extern IntPtr GetSystemMenu(IntPtr window, bool revert);
        [DllImport("user32.dll", SetLastError = true)] static extern bool RegisterHotKey(IntPtr window, int id, uint modifiers, uint key);
        [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr window, int id);
        [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] static extern IntPtr GetLastActivePopup(IntPtr window);
        [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr window);
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
        [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int command);
        [StructLayout(LayoutKind.Sequential)]
        struct FlashInfo { public uint Size; public IntPtr Window; public uint Flags, Count, Timeout; }
        [StructLayout(LayoutKind.Sequential)]
        struct MinMaxInfo { public Point Reserved, MaxSize, MaxPosition, MinTrack, MaxTrack; }
        [StructLayout(LayoutKind.Sequential)]
        struct NativeRect { public int Left, Top, Right, Bottom; }
        [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr window);
        [DllImport("user32.dll")] static extern bool FlashWindowEx(ref FlashInfo info);
        [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool AppendMenu(IntPtr menu, uint flags, UIntPtr id, string label);
        [DllImport("user32.dll")] static extern uint CheckMenuItem(IntPtr menu, uint item, uint flags);
        [DllImport("user32.dll")] static extern bool ReleaseCapture();
        [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr window, uint message, IntPtr wparam, IntPtr lparam);
        [DllImport("user32.dll")] static extern uint TrackPopupMenu(IntPtr menu, uint flags, int x, int y, int reserved, IntPtr window, IntPtr rectangle);
    }
}
