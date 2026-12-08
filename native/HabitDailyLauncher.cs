using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Pipes;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace HabitDailyLauncher
{
    internal static class NativeMethods
    {
        public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
        public const uint SWP_NOSIZE = 0x0001;
        public const uint SWP_NOMOVE = 0x0002;
        public const uint SWP_NOACTIVATE = 0x0010;
        public const uint SWP_SHOWWINDOW = 0x0040;
        public const uint WM_CLOSE = 0x0010;
        public const int SW_RESTORE = 9;

        public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [DllImport("user32.dll")]
        public static extern bool SetProcessDPIAware();

        [DllImport("user32.dll")]
        public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll")]
        public static extern int GetWindowTextLength(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

        [DllImport("user32.dll")]
        public static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

        [DllImport("user32.dll")]
        public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")]
        public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    }

    internal sealed class LauncherOptions
    {
        public string DataDir;
        public int Port;
        public bool Widget;
        public bool NoBrowser;
        public bool Minimized;
        public bool Quit;
    }

    internal sealed class DueReminderItem
    {
        public string habitId;
        public string title;
        public string quote;
        public string color;
        public string icon;
        public string reminderTime;
        public string targetType;
        public int targetCount;
        public int value;
        public string unit;
    }

    internal sealed class ReminderToastForm : Form
    {
        private readonly DueReminderItem _item;
        private readonly string _baseUrl;
        private readonly HttpClient _http;
        private readonly Action<string> _onFinished;
        private readonly Action<string> _log;
        private bool _actionInProgress;

        public ReminderToastForm(
            DueReminderItem item,
            string baseUrl,
            HttpClient http,
            int stackIndex,
            Action<string> onFinished,
            Action<string> log)
        {
            _item = item;
            _baseUrl = baseUrl;
            _http = http;
            _onFinished = onFinished;
            _log = log;

            Text = "Habit Daily Reminder";
            FormBorderStyle = FormBorderStyle.FixedToolWindow;
            StartPosition = FormStartPosition.Manual;
            ShowInTaskbar = false;
            TopMost = true;
            MaximizeBox = false;
            MinimizeBox = false;
            Width = 364;
            Height = 200;
            BackColor = Color.White;
            Font = new Font("Segoe UI", 9F, FontStyle.Regular);

            Color accent = ParseColor(item.color, Color.FromArgb(14, 165, 233));

            Panel topBar = new Panel();
            topBar.Dock = DockStyle.Top;
            topBar.Height = 4;
            topBar.Paint += delegate(object sender, PaintEventArgs e)
            {
                Rectangle rect = topBar.ClientRectangle;
                if (rect.Width <= 0 || rect.Height <= 0) return;
                using (System.Drawing.Drawing2D.LinearGradientBrush brush =
                    new System.Drawing.Drawing2D.LinearGradientBrush(
                        rect,
                        Color.FromArgb(255, 92, 119),
                        Color.FromArgb(16, 201, 151),
                        0f))
                {
                    System.Drawing.Drawing2D.ColorBlend blend = new System.Drawing.Drawing2D.ColorBlend();
                    blend.Colors = new Color[]
                    {
                        Color.FromArgb(255, 92, 119),  // Coral
                        Color.FromArgb(139, 92, 246),  // Violet
                        Color.FromArgb(14, 165, 233),  // Sky
                        Color.FromArgb(16, 201, 151)   // Mint
                    };
                    blend.Positions = new float[] { 0.0f, 0.35f, 0.7f, 1.0f };
                    brush.InterpolationColors = blend;
                    e.Graphics.FillRectangle(brush, rect);
                }
            };
            Controls.Add(topBar);

            Panel accentBar = new Panel();
            accentBar.Dock = DockStyle.Left;
            accentBar.Width = 6;
            accentBar.BackColor = accent;
            Controls.Add(accentBar);

            Label headerLabel = new Label();
            headerLabel.Text = string.IsNullOrEmpty(item.reminderTime)
                ? "HABIT REMINDER"
                : string.Format("HABIT REMINDER  \u2022  {0}", item.reminderTime);
            headerLabel.ForeColor = Color.FromArgb(14, 165, 233);
            headerLabel.Font = new Font("Segoe UI", 7.5F, FontStyle.Bold);
            headerLabel.Location = new Point(18, 14);
            headerLabel.Size = new Size(322, 16);
            Controls.Add(headerLabel);

            Label titleLabel = new Label();
            titleLabel.Text = string.IsNullOrEmpty(item.title) ? "Habit" : item.title;
            titleLabel.ForeColor = Color.FromArgb(24, 32, 51);
            titleLabel.Font = new Font("Segoe UI", 11.5F, FontStyle.Bold);
            titleLabel.Location = new Point(18, 32);
            titleLabel.Size = new Size(322, 24);
            titleLabel.AutoEllipsis = true;
            Controls.Add(titleLabel);

            string subText = !string.IsNullOrEmpty(item.quote)
                ? item.quote
                : (string.Equals(item.targetType, "counter", StringComparison.OrdinalIgnoreCase)
                    ? string.Format("Progress: {0} / {1} {2}", item.value, item.targetCount, item.unit ?? "").Trim()
                    : "Stay consistent today.");

            Label quoteLabel = new Label();
            quoteLabel.Text = subText;
            quoteLabel.ForeColor = Color.FromArgb(76, 90, 120);
            quoteLabel.Font = new Font("Segoe UI", 8.75F, FontStyle.Regular);
            quoteLabel.Location = new Point(18, 58);
            quoteLabel.Size = new Size(322, 34);
            quoteLabel.AutoEllipsis = true;
            Controls.Add(quoteLabel);

            Button btnDone = CreateActionButton("Mark as Done", Color.FromArgb(16, 201, 151), Color.White, 18, 98, 154, 30);
            btnDone.Click += delegate { HandleMarkDone(); };
            Controls.Add(btnDone);

            Button btnDismiss = CreateActionButton("Dismiss", Color.FromArgb(255, 232, 238), Color.FromArgb(225, 29, 72), 182, 98, 154, 30);
            btnDismiss.Click += delegate { HandleDismiss(); };
            Controls.Add(btnDismiss);

            Button btnSnooze5 = CreateActionButton("Snooze 5m", Color.FromArgb(220, 252, 231), Color.FromArgb(4, 120, 87), 18, 135, 102, 26);
            btnSnooze5.Click += delegate { HandleSnooze(5); };
            Controls.Add(btnSnooze5);

            Button btnSnooze60 = CreateActionButton("Snooze 1h", Color.FromArgb(224, 242, 254), Color.FromArgb(3, 105, 161), 126, 135, 102, 26);
            btnSnooze60.Click += delegate { HandleSnooze(60); };
            Controls.Add(btnSnooze60);

            Button btnSnooze240 = CreateActionButton("Snooze 4h", Color.FromArgb(237, 233, 254), Color.FromArgb(109, 40, 217), 234, 135, 102, 26);
            btnSnooze240.Click += delegate { HandleSnooze(240); };
            Controls.Add(btnSnooze240);

            Rectangle workArea = Screen.PrimaryScreen.WorkingArea;
            int offsetY = stackIndex * (Height + 10);
            int x = workArea.Right - Width - 16;
            int y = workArea.Bottom - Height - 16 - offsetY;
            if (y < workArea.Top + 16)
            {
                y = workArea.Top + 16;
            }
            Location = new Point(x, y);
        }

        protected override void OnFormClosed(FormClosedEventArgs e)
        {
            base.OnFormClosed(e);
            if (_onFinished != null)
            {
                _onFinished(_item.habitId);
            }
        }

        private static Button CreateActionButton(string text, Color back, Color fore, int x, int y, int w, int h)
        {
            Button btn = new Button();
            btn.Text = text;
            btn.BackColor = back;
            btn.ForeColor = fore;
            btn.FlatStyle = FlatStyle.Flat;
            btn.FlatAppearance.BorderSize = 0;
            btn.Font = new Font("Segoe UI", 8.5F, FontStyle.Bold);
            btn.Location = new Point(x, y);
            btn.Size = new Size(w, h);
            btn.Cursor = Cursors.Hand;
            return btn;
        }

        private static Color ParseColor(string hex, Color fallback)
        {
            try
            {
                if (!string.IsNullOrEmpty(hex) && hex.StartsWith("#") && hex.Length == 7)
                {
                    return ColorTranslator.FromHtml(hex);
                }
            }
            catch
            {
            }
            return fallback;
        }

        private void HandleMarkDone()
        {
            if (_actionInProgress) return;
            _actionInProgress = true;
            int targetCount = _item.targetCount > 0 ? _item.targetCount : 1;
            string localDate = DateTime.Now.ToString("yyyy-MM-dd");
            JavaScriptSerializer ser = new JavaScriptSerializer();
            Dictionary<string, object> payload = new Dictionary<string, object>();
            payload["date"] = localDate;
            payload["action"] = "set";
            payload["value"] = targetCount;
            string json = ser.Serialize(payload);
            PostAndClose(string.Format("{0}/api/habits/{1}/checkin", _baseUrl, Uri.EscapeDataString(_item.habitId)), json);
        }

        private void HandleSnooze(int minutes)
        {
            if (_actionInProgress) return;
            _actionInProgress = true;
            string localDate = DateTime.Now.ToString("yyyy-MM-dd");
            JavaScriptSerializer ser = new JavaScriptSerializer();
            Dictionary<string, object> payload = new Dictionary<string, object>();
            payload["minutes"] = minutes;
            payload["localDate"] = localDate;
            string json = ser.Serialize(payload);
            PostAndClose(string.Format("{0}/api/reminders/{1}/snooze", _baseUrl, Uri.EscapeDataString(_item.habitId)), json);
        }

        private void HandleDismiss()
        {
            if (_actionInProgress) return;
            _actionInProgress = true;
            string localDate = DateTime.Now.ToString("yyyy-MM-dd");
            JavaScriptSerializer ser = new JavaScriptSerializer();
            Dictionary<string, object> payload = new Dictionary<string, object>();
            payload["date"] = localDate;
            string json = ser.Serialize(payload);
            PostAndClose(string.Format("{0}/api/reminders/{1}/dismiss", _baseUrl, Uri.EscapeDataString(_item.habitId)), json);
        }

        private void PostAndClose(string url, string jsonBody)
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    using (StringContent content = new StringContent(jsonBody, Encoding.UTF8, "application/json"))
                    {
                        HttpResponseMessage resp = _http.PostAsync(url, content).Result;
                        if (!resp.IsSuccessStatusCode && _log != null)
                        {
                            _log(string.Format("Reminder action failed ({0}): {1}", (int)resp.StatusCode, url));
                        }
                    }
                }
                catch (Exception ex)
                {
                    if (_log != null)
                    {
                        _log("Reminder action error: " + ex.Message);
                    }
                }
                finally
                {
                    try
                    {
                        if (!IsDisposed)
                        {
                            BeginInvoke((MethodInvoker)delegate { Close(); });
                        }
                    }
                    catch
                    {
                    }
                }
            });
        }
    }

    internal sealed class LauncherApplication : ApplicationContext
    {
        private readonly LauncherOptions _options;
        private readonly string _dataDir;
        private readonly string _hash;
        private readonly string _mutexName;
        private readonly string _pipeName;
        private readonly string _stopEventName;
        private readonly string _instanceJsonPath;
        private readonly string _logPath;
        private readonly object _logLock = new object();

        private Mutex _instanceMutex;
        private EventWaitHandle _stopWaitHandle;
        private readonly ManualResetEvent _internalShutdownEvent = new ManualResetEvent(false);

        private Process _nodeProcess;
        private StreamWriter _nodeStdin;
        private int _port;
        private string _baseUrl;

        private readonly List<Process> _managedEdgeProcesses = new List<Process>();
        private readonly object _edgeLock = new object();

        private Control _uiInvoker;
        private NotifyIcon _trayIcon;
        private ToolStripMenuItem _pauseRemindersMenuItem;
        private System.Windows.Forms.Timer _reminderTimer;

        private readonly HttpClient _httpClient = new HttpClient();
        private readonly JavaScriptSerializer _serializer = new JavaScriptSerializer();
        private readonly HashSet<string> _inFlightHabitIds = new HashSet<string>();
        private int _pollInFlight;
        private int _shuttingDown;

        public LauncherApplication(LauncherOptions options)
        {
            _options = options;
            _dataDir = ResolveDataDir(options.DataDir);
            _hash = ComputeSha256Short(_dataDir.ToLowerInvariant());
            _mutexName = "Local\\HabitDaily_Mutex_" + _hash;
            _pipeName = "HabitDaily_IPC_" + _hash;
            _stopEventName = "Local\\HabitDaily_Stop_" + _hash;
            _instanceJsonPath = Path.Combine(_dataDir, "instance.json");
            _logPath = Path.Combine(_dataDir, "logs", "launcher.log");

            _httpClient.Timeout = TimeSpan.FromSeconds(5);
        }

        public int RunApp()
        {
            if (_options.Quit)
            {
                return HandleQuitCommand();
            }

            bool createdNew;
            _instanceMutex = new Mutex(true, _mutexName, out createdNew);
            if (!createdNew)
            {
                if (!_options.NoBrowser)
                {
                    SendIpcCommand(_options.Widget ? "OPEN_WIDGET" : "OPEN_MAIN");
                }
                _instanceMutex.Dispose();
                return 0;
            }

            try
            {
                Directory.CreateDirectory(_dataDir);
                Directory.CreateDirectory(Path.Combine(_dataDir, "logs"));

                _uiInvoker = new Control();
                _uiInvoker.CreateControl();
                IntPtr ensureHandle = _uiInvoker.Handle;

                _stopWaitHandle = new EventWaitHandle(false, EventResetMode.ManualReset, _stopEventName);

                if (!StartBackend())
                {
                    CleanupResources();
                    return 1;
                }

                WriteInstanceJson();
                SetupTrayIcon();
                StartStopSignalWatcher();
                StartNamedPipeServer();
                StartReminderPoller();

                if (!_options.NoBrowser && !_options.Minimized)
                {
                    if (_options.Widget)
                    {
                        OpenWidgetWindow();
                    }
                    else
                    {
                        OpenMainWindow();
                    }
                }

                Application.Run(this);
                return 0;
            }
            catch (Exception ex)
            {
                Log("Fatal launcher exception: " + ex);
                if (!_options.NoBrowser)
                {
                    MessageBox.Show(
                        "Habit Daily failed to start:\n\n" + ex.Message,
                        "Habit Daily",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error);
                }
                CleanupResources();
                return 1;
            }
        }

        private int HandleQuitCommand()
        {
            int targetPid = ReadPidFromInstanceJson();

            try
            {
                using (EventWaitHandle stopHandle = EventWaitHandle.OpenExisting(_stopEventName))
                {
                    stopHandle.Set();
                }
            }
            catch (WaitHandleCannotBeOpenedException)
            {
                return 0;
            }
            catch
            {
            }

            Stopwatch sw = Stopwatch.StartNew();
            if (targetPid > 0)
            {
                try
                {
                    using (Process p = Process.GetProcessById(targetPid))
                    {
                        int remaining = (int)Math.Max(100, 5000 - sw.ElapsedMilliseconds);
                        p.WaitForExit(remaining);
                    }
                    return 0;
                }
                catch
                {
                }
            }

            while (sw.ElapsedMilliseconds < 5000)
            {
                bool acquired = false;
                try
                {
                    using (Mutex probe = new Mutex(false, _mutexName))
                    {
                        try
                        {
                            acquired = probe.WaitOne(150);
                        }
                        catch (AbandonedMutexException)
                        {
                            acquired = true;
                        }
                        if (acquired)
                        {
                            try { probe.ReleaseMutex(); } catch { }
                            break;
                        }
                    }
                }
                catch
                {
                    break;
                }
                Thread.Sleep(100);
            }

            return 0;
        }

        private int ReadPidFromInstanceJson()
        {
            try
            {
                if (!File.Exists(_instanceJsonPath)) return 0;
                string json = File.ReadAllText(_instanceJsonPath, Encoding.UTF8);
                Dictionary<string, object> map = _serializer.Deserialize<Dictionary<string, object>>(json);
                return map != null ? GetInt(map, "pid", 0) : 0;
            }
            catch
            {
                return 0;
            }
        }

        private void SendIpcCommand(string command)
        {
            try
            {
                using (NamedPipeClientStream client = new NamedPipeClientStream(".", _pipeName, PipeDirection.Out))
                {
                    client.Connect(2000);
                    byte[] data = Encoding.UTF8.GetBytes(command + "\n");
                    client.Write(data, 0, data.Length);
                    client.Flush();
                }
            }
            catch
            {
            }
        }

        private static string ResolveDataDir(string cliDataDir)
        {
            string raw = cliDataDir;
            if (string.IsNullOrWhiteSpace(raw))
            {
                raw = Environment.GetEnvironmentVariable("HABIT_DAILY_DATA_DIR");
            }
            if (string.IsNullOrWhiteSpace(raw))
            {
                string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
                raw = Path.Combine(appData, "HabitDaily");
            }

            string full = Path.GetFullPath(raw.Trim());
            if (full.Length > 3)
            {
                full = full.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            }
            return full;
        }

        private static string ComputeSha256Short(string input)
        {
            using (SHA256 sha = SHA256.Create())
            {
                byte[] bytes = sha.ComputeHash(Encoding.UTF8.GetBytes(input));
                StringBuilder sb = new StringBuilder(16);
                for (int i = 0; i < 8; i++)
                {
                    sb.Append(bytes[i].ToString("x2"));
                }
                return sb.ToString();
            }
        }

        private static int FindFreeLoopbackPort()
        {
            TcpListener listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            int port = ((IPEndPoint)listener.LocalEndpoint).Port;
            listener.Stop();
            return port;
        }

        private string ResolveNodeExecutable()
        {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string bundled = Path.Combine(baseDir, "runtime", "node", "node.exe");
            if (File.Exists(bundled))
            {
                return bundled;
            }

            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
            string[] parts = pathEnv.Split(Path.PathSeparator);
            for (int i = 0; i < parts.Length; i++)
            {
                string dir = parts[i].Trim();
                if (dir.Length == 0) continue;
                try
                {
                    string candidate = Path.Combine(dir, "node.exe");
                    if (File.Exists(candidate))
                    {
                        return candidate;
                    }
                }
                catch
                {
                }
            }

            string pfNode = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe");
            if (File.Exists(pfNode))
            {
                return pfNode;
            }

            return null;
        }

        private string ResolveServerScript()
        {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string[] candidates = new string[]
            {
                Path.Combine(baseDir, "app", "src", "server.mjs"),
                Path.Combine(baseDir, "src", "server.mjs"),
                Path.GetFullPath(Path.Combine(baseDir, "..", "src", "server.mjs")),
                Path.Combine(Environment.CurrentDirectory, "src", "server.mjs"),
                Path.Combine(Environment.CurrentDirectory, "app", "src", "server.mjs")
            };

            for (int i = 0; i < candidates.Length; i++)
            {
                if (File.Exists(candidates[i]))
                {
                    return Path.GetFullPath(candidates[i]);
                }
            }

            return null;
        }

        private bool StartBackend()
        {
            string nodeExe = ResolveNodeExecutable();
            if (string.IsNullOrEmpty(nodeExe))
            {
                ReportStartupError("Could not locate runtime\\node\\node.exe or node.exe on PATH.");
                return false;
            }

            string serverMjs = ResolveServerScript();
            if (string.IsNullOrEmpty(serverMjs))
            {
                ReportStartupError("Could not locate app\\src\\server.mjs.");
                return false;
            }

            _port = _options.Port > 0 ? _options.Port : FindFreeLoopbackPort();
            string appRoot = Path.GetDirectoryName(Path.GetDirectoryName(serverMjs));

            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = nodeExe;
            psi.Arguments = string.Format(
                "\"{0}\" --port {1} --host 127.0.0.1 --data-dir \"{2}\" --parent-stdin",
                serverMjs,
                _port,
                _dataDir);
            psi.WorkingDirectory = string.IsNullOrEmpty(appRoot) ? AppDomain.CurrentDomain.BaseDirectory : appRoot;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardInput = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.StandardOutputEncoding = Encoding.UTF8;
            psi.StandardErrorEncoding = Encoding.UTF8;

            ManualResetEvent listeningEvent = new ManualResetEvent(false);
            string listeningLine = null;

            _nodeProcess = new Process();
            _nodeProcess.StartInfo = psi;
            _nodeProcess.EnableRaisingEvents = true;
            _nodeProcess.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e)
            {
                if (e.Data == null) return;
                if (e.Data.StartsWith("HABIT_DAILY_LISTENING ", StringComparison.Ordinal))
                {
                    listeningLine = e.Data;
                    listeningEvent.Set();
                }
            };
            _nodeProcess.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e)
            {
                if (e.Data != null)
                {
                    Log("[node stderr] " + e.Data);
                }
            };

            Log(string.Format("Starting backend: {0} {1}", psi.FileName, psi.Arguments));
            if (!_nodeProcess.Start())
            {
                listeningEvent.Dispose();
                ReportStartupError("Failed to start Node backend process.");
                return false;
            }

            _nodeStdin = _nodeProcess.StandardInput;
            _nodeProcess.BeginOutputReadLine();
            _nodeProcess.BeginErrorReadLine();

            Stopwatch sw = Stopwatch.StartNew();
            bool ready = false;
            while (sw.ElapsedMilliseconds < 10000)
            {
                if (listeningEvent.WaitOne(100))
                {
                    ready = true;
                    break;
                }
                if (_nodeProcess.HasExited)
                {
                    break;
                }
            }
            listeningEvent.Dispose();

            if (!ready || string.IsNullOrEmpty(listeningLine))
            {
                string reason = _nodeProcess.HasExited
                    ? string.Format("Backend exited prematurely with code {0}. See {1}", _nodeProcess.ExitCode, _logPath)
                    : string.Format("Backend timed out after 10 seconds waiting for HABIT_DAILY_LISTENING. See {0}", _logPath);
                ReportStartupError(reason);
                return false;
            }

            string urlPart = listeningLine.Substring("HABIT_DAILY_LISTENING ".Length).Trim();
            Uri parsedUri;
            if (Uri.TryCreate(urlPart, UriKind.Absolute, out parsedUri))
            {
                _port = parsedUri.Port;
                _baseUrl = string.Format("http://127.0.0.1:{0}", _port);
            }
            else
            {
                _baseUrl = string.Format("http://127.0.0.1:{0}", _port);
            }

            Log("Backend listening at " + _baseUrl);
            return true;
        }

        private void ReportStartupError(string message)
        {
            Log("STARTUP ERROR: " + message);
            if (!_options.NoBrowser)
            {
                MessageBox.Show(message, "Habit Daily — Startup Error", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private void WriteInstanceJson()
        {
            try
            {
                Dictionary<string, object> data = new Dictionary<string, object>();
                data["pid"] = Process.GetCurrentProcess().Id;
                data["port"] = _port;
                string json = _serializer.Serialize(data);
                File.WriteAllText(_instanceJsonPath, json, new UTF8Encoding(false));
            }
            catch (Exception ex)
            {
                Log("Failed to write instance.json: " + ex.Message);
            }
        }

        private void SetupTrayIcon()
        {
            Icon appIcon = null;
            try
            {
                appIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch
            {
            }
            if (appIcon == null)
            {
                appIcon = SystemIcons.Application;
            }

            ContextMenuStrip menu = new ContextMenuStrip();

            ToolStripMenuItem openMainItem = new ToolStripMenuItem("Open Habit Daily");
            openMainItem.Font = new Font(openMainItem.Font, FontStyle.Bold);
            openMainItem.Click += delegate { OpenMainWindow(); };

            ToolStripMenuItem openWidgetItem = new ToolStripMenuItem("Mini-Widget (Always on Top)");
            openWidgetItem.Click += delegate { OpenWidgetWindow(); };

            _pauseRemindersMenuItem = new ToolStripMenuItem("Pause Reminders Today");
            _pauseRemindersMenuItem.Click += delegate { TogglePauseRemindersToday(); };

            ToolStripMenuItem exitItem = new ToolStripMenuItem("Exit");
            exitItem.Click += delegate { InitiateShutdown(); };

            menu.Items.Add(openMainItem);
            menu.Items.Add(openWidgetItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(_pauseRemindersMenuItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(exitItem);

            menu.Opening += delegate { RefreshPauseRemindersLabelAsync(); };

            _trayIcon = new NotifyIcon();
            _trayIcon.Icon = appIcon;
            _trayIcon.Text = "Habit Daily";
            _trayIcon.ContextMenuStrip = menu;
            _trayIcon.Visible = true;
            _trayIcon.DoubleClick += delegate { OpenMainWindow(); };
        }

        private void RefreshPauseRemindersLabelAsync()
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    string json = _httpClient.GetStringAsync(_baseUrl + "/api/settings").Result;
                    Dictionary<string, object> root = _serializer.Deserialize<Dictionary<string, object>>(json);
                    if (root != null && root.ContainsKey("settings"))
                    {
                        Dictionary<string, object> settings = root["settings"] as Dictionary<string, object>;
                        if (settings != null)
                        {
                            object pausedObj = settings.ContainsKey("remindersPausedDate") ? settings["remindersPausedDate"] : null;
                            string pausedDate = pausedObj as string;
                            string today = DateTime.Now.ToString("yyyy-MM-dd");
                            bool isPausedToday = string.Equals(pausedDate, today, StringComparison.Ordinal);
                            InvokeOnUi(delegate
                            {
                                if (_pauseRemindersMenuItem != null)
                                {
                                    _pauseRemindersMenuItem.Text = isPausedToday
                                        ? "Resume Reminders Today"
                                        : "Pause Reminders Today";
                                }
                            });
                        }
                    }
                }
                catch
                {
                }
            });
        }

        private void TogglePauseRemindersToday()
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    string json = _httpClient.GetStringAsync(_baseUrl + "/api/settings").Result;
                    Dictionary<string, object> root = _serializer.Deserialize<Dictionary<string, object>>(json);
                    string today = DateTime.Now.ToString("yyyy-MM-dd");
                    bool currentlyPaused = false;

                    if (root != null && root.ContainsKey("settings"))
                    {
                        Dictionary<string, object> settings = root["settings"] as Dictionary<string, object>;
                        if (settings != null && settings.ContainsKey("remindersPausedDate"))
                        {
                            currentlyPaused = string.Equals(settings["remindersPausedDate"] as string, today, StringComparison.Ordinal);
                        }
                    }

                    Dictionary<string, object> update = new Dictionary<string, object>();
                    update["remindersPausedDate"] = currentlyPaused ? null : today;
                    string payload = _serializer.Serialize(update);

                    using (StringContent content = new StringContent(payload, Encoding.UTF8, "application/json"))
                    {
                        HttpResponseMessage resp = _httpClient.PutAsync(_baseUrl + "/api/settings", content).Result;
                        if (resp.IsSuccessStatusCode)
                        {
                            bool nextPaused = !currentlyPaused;
                            InvokeOnUi(delegate
                            {
                                if (_pauseRemindersMenuItem != null)
                                {
                                    _pauseRemindersMenuItem.Text = nextPaused
                                        ? "Resume Reminders Today"
                                        : "Pause Reminders Today";
                                }
                            });
                        }
                    }
                }
                catch (Exception ex)
                {
                    Log("TogglePauseRemindersToday error: " + ex.Message);
                }
            });
        }

        private string FindEdgeExecutable()
        {
            string envPath = Environment.GetEnvironmentVariable("EDGE_PATH");
            if (!string.IsNullOrWhiteSpace(envPath) && File.Exists(envPath))
            {
                return envPath;
            }

            string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);

            string[] candidates = new string[]
            {
                string.IsNullOrEmpty(pf86) ? "" : Path.Combine(pf86, "Microsoft\\Edge\\Application\\msedge.exe"),
                string.IsNullOrEmpty(pf) ? "" : Path.Combine(pf, "Microsoft\\Edge\\Application\\msedge.exe"),
                string.IsNullOrEmpty(localAppData) ? "" : Path.Combine(localAppData, "Microsoft\\Edge\\Application\\msedge.exe")
            };

            for (int i = 0; i < candidates.Length; i++)
            {
                if (!string.IsNullOrEmpty(candidates[i]) && File.Exists(candidates[i]))
                {
                    return candidates[i];
                }
            }

            return null;
        }

        private const string MainWindowTitle = "Habit Daily";
        private const string WidgetWindowTitle = "Habit Daily \u2014 Mini Widget";

        private static bool IsManagedEdgeProcess(IntPtr hWnd)
        {
            uint pid;
            NativeMethods.GetWindowThreadProcessId(hWnd, out pid);
            if (pid == 0) return false;
            try
            {
                using (Process proc = Process.GetProcessById((int)pid))
                {
                    return string.Equals(proc.ProcessName, "msedge", StringComparison.OrdinalIgnoreCase);
                }
            }
            catch
            {
                return false;
            }
        }

        private void OpenMainWindow()
        {
            string url = _baseUrl + "/";
            if (FocusWindowByTitle(MainWindowTitle))
            {
                return;
            }
            LaunchEdgeApp(url, Path.Combine(_dataDir, "edge-profile"), 1180, 800, false);
        }

        private void OpenWidgetWindow()
        {
            string url = _baseUrl + "/?mode=widget";
            if (FocusWindowByTitle(WidgetWindowTitle))
            {
                EnsureMiniWidgetTopMost();
                return;
            }
            LaunchEdgeApp(url, Path.Combine(_dataDir, "edge-profile-widget"), 360, 540, true);
        }

        private void LaunchEdgeApp(string url, string userDataDir, int width, int height, bool isWidget)
        {
            try
            {
                Directory.CreateDirectory(userDataDir);
                string edgeExe = FindEdgeExecutable();

                if (!string.IsNullOrEmpty(edgeExe))
                {
                    ProcessStartInfo psi = new ProcessStartInfo();
                    psi.FileName = edgeExe;
                    psi.Arguments = string.Format(
                        "--app=\"{0}\" --user-data-dir=\"{1}\" --window-size={2},{3} --no-first-run --no-default-browser-check",
                        url,
                        userDataDir,
                        width,
                        height);
                    psi.UseShellExecute = false;

                    Process proc = Process.Start(psi);
                    if (proc != null)
                    {
                        lock (_edgeLock)
                        {
                            _managedEdgeProcesses.Add(proc);
                        }
                    }

                    if (isWidget)
                    {
                        EnsureMiniWidgetTopMostAsync();
                    }
                }
                else
                {
                    Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
                }
            }
            catch (Exception ex)
            {
                Log("Failed to launch window: " + ex.Message);
            }
        }

        private void EnsureMiniWidgetTopMostAsync()
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                for (int attempt = 0; attempt < 30; attempt++)
                {
                    if (Volatile.Read(ref _shuttingDown) != 0) return;
                    if (EnsureMiniWidgetTopMost())
                    {
                        return;
                    }
                    Thread.Sleep(250);
                }
            });
        }

        private bool EnsureMiniWidgetTopMost()
        {
            bool found = false;
            NativeMethods.EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
            {
                if (!NativeMethods.IsWindowVisible(hWnd)) return true;
                StringBuilder cls = new StringBuilder(64);
                NativeMethods.GetClassName(hWnd, cls, cls.Capacity);
                if (!string.Equals(cls.ToString(), "Chrome_WidgetWin_1", StringComparison.Ordinal)) return true;
                if (!IsManagedEdgeProcess(hWnd)) return true;

                int len = NativeMethods.GetWindowTextLength(hWnd);
                if (len <= 0) return true;
                StringBuilder sb = new StringBuilder(len + 1);
                NativeMethods.GetWindowText(hWnd, sb, sb.Capacity);
                string title = sb.ToString();
                if (string.Equals(title, WidgetWindowTitle, StringComparison.Ordinal))
                {
                    NativeMethods.SetWindowPos(
                        hWnd,
                        NativeMethods.HWND_TOPMOST,
                        0,
                        0,
                        0,
                        0,
                        NativeMethods.SWP_NOMOVE | NativeMethods.SWP_NOSIZE | NativeMethods.SWP_NOACTIVATE | NativeMethods.SWP_SHOWWINDOW);
                    found = true;
                }
                return true;
            }, IntPtr.Zero);
            return found;
        }

        private bool FocusWindowByTitle(string exactTitle)
        {
            bool focused = false;
            NativeMethods.EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
            {
                if (!NativeMethods.IsWindowVisible(hWnd)) return true;
                StringBuilder cls = new StringBuilder(64);
                NativeMethods.GetClassName(hWnd, cls, cls.Capacity);
                if (!string.Equals(cls.ToString(), "Chrome_WidgetWin_1", StringComparison.Ordinal)) return true;
                if (!IsManagedEdgeProcess(hWnd)) return true;

                int len = NativeMethods.GetWindowTextLength(hWnd);
                if (len <= 0) return true;
                StringBuilder sb = new StringBuilder(len + 1);
                NativeMethods.GetWindowText(hWnd, sb, sb.Capacity);
                string title = sb.ToString();
                if (string.Equals(title, exactTitle, StringComparison.Ordinal))
                {
                    NativeMethods.ShowWindow(hWnd, NativeMethods.SW_RESTORE);
                    NativeMethods.SetForegroundWindow(hWnd);
                    focused = true;
                    return false;
                }
                return true;
            }, IntPtr.Zero);
            return focused;
        }

        private void CloseManagedAppWindows()
        {
            bool hadManagedEdge;
            lock (_edgeLock)
            {
                hadManagedEdge = _managedEdgeProcesses.Count > 0;
            }

            if (hadManagedEdge)
            {
                NativeMethods.EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
                {
                    if (!NativeMethods.IsWindowVisible(hWnd)) return true;
                    StringBuilder cls = new StringBuilder(64);
                    NativeMethods.GetClassName(hWnd, cls, cls.Capacity);
                    if (!string.Equals(cls.ToString(), "Chrome_WidgetWin_1", StringComparison.Ordinal)) return true;
                    if (!IsManagedEdgeProcess(hWnd)) return true;

                    int len = NativeMethods.GetWindowTextLength(hWnd);
                    if (len <= 0) return true;
                    StringBuilder sb = new StringBuilder(len + 1);
                    NativeMethods.GetWindowText(hWnd, sb, sb.Capacity);
                    string title = sb.ToString();
                    if (string.Equals(title, MainWindowTitle, StringComparison.Ordinal) ||
                        string.Equals(title, WidgetWindowTitle, StringComparison.Ordinal))
                    {
                        NativeMethods.PostMessage(hWnd, NativeMethods.WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
                    }
                    return true;
                }, IntPtr.Zero);
            }

            lock (_edgeLock)
            {
                for (int i = 0; i < _managedEdgeProcesses.Count; i++)
                {
                    Process p = _managedEdgeProcesses[i];
                    try
                    {
                        if (!p.HasExited)
                        {
                            p.CloseMainWindow();
                            if (!p.WaitForExit(1000) && !p.HasExited)
                            {
                                p.Kill();
                            }
                        }
                        p.Dispose();
                    }
                    catch
                    {
                    }
                }
                _managedEdgeProcesses.Clear();
            }
        }

        private void StartStopSignalWatcher()
        {
            Thread t = new Thread(delegate()
            {
                WaitHandle[] handles = new WaitHandle[] { _stopWaitHandle, _internalShutdownEvent };
                int index = WaitHandle.WaitAny(handles);
                if (index == 0)
                {
                    InvokeOnUi(delegate { InitiateShutdown(); });
                }
            });
            t.IsBackground = true;
            t.Name = "StopSignalWatcher";
            t.Start();
        }

        private void StartNamedPipeServer()
        {
            Thread t = new Thread(delegate()
            {
                while (Volatile.Read(ref _shuttingDown) == 0)
                {
                    NamedPipeServerStream server = null;
                    try
                    {
                        server = new NamedPipeServerStream(
                            _pipeName,
                            PipeDirection.In,
                            1,
                            PipeTransmissionMode.Byte,
                            PipeOptions.Asynchronous);

                        IAsyncResult ar = server.BeginWaitForConnection(null, null);
                        WaitHandle[] handles = new WaitHandle[] { ar.AsyncWaitHandle, _internalShutdownEvent };
                        int idx = WaitHandle.WaitAny(handles);
                        if (idx == 1 || Volatile.Read(ref _shuttingDown) != 0)
                        {
                            break;
                        }

                        server.EndWaitForConnection(ar);
                        using (StreamReader reader = new StreamReader(server, Encoding.UTF8))
                        {
                            string cmd = reader.ReadLine();
                            if (!string.IsNullOrWhiteSpace(cmd))
                            {
                                string trimmed = cmd.Trim();
                                InvokeOnUi(delegate
                                {
                                    if (string.Equals(trimmed, "OPEN_WIDGET", StringComparison.OrdinalIgnoreCase))
                                    {
                                        OpenWidgetWindow();
                                    }
                                    else if (string.Equals(trimmed, "OPEN_MAIN", StringComparison.OrdinalIgnoreCase))
                                    {
                                        OpenMainWindow();
                                    }
                                });
                            }
                        }
                    }
                    catch (Exception ex)
                    {
                        if (Volatile.Read(ref _shuttingDown) == 0)
                        {
                            Log("NamedPipe error: " + ex.Message);
                            Thread.Sleep(250);
                        }
                    }
                    finally
                    {
                        if (server != null)
                        {
                            try { server.Dispose(); } catch { }
                        }
                    }
                }
            });
            t.IsBackground = true;
            t.Name = "NamedPipeServer";
            t.Start();
        }

        private void StartReminderPoller()
        {
            _reminderTimer = new System.Windows.Forms.Timer();
            _reminderTimer.Interval = 20000;
            _reminderTimer.Tick += delegate { PollDueRemindersAsync(); };
            _reminderTimer.Start();
        }

        private void PollDueRemindersAsync()
        {
            if (Volatile.Read(ref _shuttingDown) != 0) return;
            if (Interlocked.CompareExchange(ref _pollInFlight, 1, 0) != 0) return;

            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    DateTime now = DateTime.Now;
                    string url = string.Format(
                        "{0}/api/reminders/due?now={1}&localDate={2}&localTime={3}",
                        _baseUrl,
                        Uri.EscapeDataString(DateTime.UtcNow.ToString("o")),
                        Uri.EscapeDataString(now.ToString("yyyy-MM-dd")),
                        Uri.EscapeDataString(now.ToString("HH:mm")));

                    string json = _httpClient.GetStringAsync(url).Result;
                    Dictionary<string, object> root = _serializer.Deserialize<Dictionary<string, object>>(json);
                    if (root != null && root.ContainsKey("due"))
                    {
                        IList dueArr = root["due"] as IList;
                        if (dueArr != null && dueArr.Count > 0)
                        {
                            List<DueReminderItem> items = new List<DueReminderItem>();
                            for (int i = 0; i < dueArr.Count; i++)
                            {
                                Dictionary<string, object> map = dueArr[i] as Dictionary<string, object>;
                                if (map == null) continue;
                                DueReminderItem item = new DueReminderItem();
                                item.habitId = GetString(map, "habitId");
                                item.title = GetString(map, "title");
                                item.quote = GetString(map, "quote");
                                item.color = GetString(map, "color");
                                item.icon = GetString(map, "icon");
                                item.reminderTime = GetString(map, "reminderTime");
                                item.targetType = GetString(map, "targetType");
                                item.targetCount = GetInt(map, "targetCount", 1);
                                item.value = GetInt(map, "value", 0);
                                item.unit = GetString(map, "unit");
                                if (!string.IsNullOrEmpty(item.habitId))
                                {
                                    items.Add(item);
                                }
                            }

                            if (items.Count > 0)
                            {
                                InvokeOnUi(delegate { ShowReminderPopups(items); });
                            }
                        }
                    }
                }
                catch
                {
                }
                finally
                {
                    Interlocked.Exchange(ref _pollInFlight, 0);
                }
            });
        }

        private void ShowReminderPopups(List<DueReminderItem> items)
        {
            if (Volatile.Read(ref _shuttingDown) != 0) return;

            for (int i = 0; i < items.Count; i++)
            {
                DueReminderItem item = items[i];
                if (_inFlightHabitIds.Contains(item.habitId))
                {
                    continue;
                }

                int stackIdx = _inFlightHabitIds.Count;
                _inFlightHabitIds.Add(item.habitId);

                ReminderToastForm form = new ReminderToastForm(
                    item,
                    _baseUrl,
                    _httpClient,
                    stackIdx,
                    delegate(string closedHabitId)
                    {
                        _inFlightHabitIds.Remove(closedHabitId);
                    },
                    Log);
                form.Show();
            }
        }

        private static string GetString(Dictionary<string, object> map, string key)
        {
            object val;
            if (map.TryGetValue(key, out val) && val != null)
            {
                return Convert.ToString(val);
            }
            return "";
        }

        private static int GetInt(Dictionary<string, object> map, string key, int fallback)
        {
            object val;
            if (map.TryGetValue(key, out val) && val != null)
            {
                try
                {
                    return Convert.ToInt32(val);
                }
                catch
                {
                }
            }
            return fallback;
        }

        private void InvokeOnUi(Action action)
        {
            try
            {
                if (_uiInvoker != null && !_uiInvoker.IsDisposed && _uiInvoker.IsHandleCreated)
                {
                    _uiInvoker.BeginInvoke((MethodInvoker)delegate { action(); });
                }
            }
            catch
            {
            }
        }

        private void InitiateShutdown()
        {
            if (Interlocked.Exchange(ref _shuttingDown, 1) != 0)
            {
                return;
            }

            CleanupResources();
            ExitThread();
        }

        private void CleanupResources()
        {
            Interlocked.Exchange(ref _shuttingDown, 1);

            try { _internalShutdownEvent.Set(); } catch { }

            if (_reminderTimer != null)
            {
                try
                {
                    _reminderTimer.Stop();
                    _reminderTimer.Dispose();
                }
                catch { }
                _reminderTimer = null;
            }

            CloseManagedAppWindows();

            if (_trayIcon != null)
            {
                try
                {
                    _trayIcon.Visible = false;
                    _trayIcon.Dispose();
                }
                catch { }
                _trayIcon = null;
            }

            try
            {
                if (File.Exists(_instanceJsonPath))
                {
                    File.Delete(_instanceJsonPath);
                }
            }
            catch { }

            if (_nodeStdin != null)
            {
                try
                {
                    _nodeStdin.Close();
                    _nodeStdin.Dispose();
                }
                catch { }
                _nodeStdin = null;
            }

            if (_nodeProcess != null)
            {
                try
                {
                    if (!_nodeProcess.HasExited)
                    {
                        if (!_nodeProcess.WaitForExit(3000) && !_nodeProcess.HasExited)
                        {
                            _nodeProcess.Kill();
                            _nodeProcess.WaitForExit(1000);
                        }
                    }
                    _nodeProcess.Dispose();
                }
                catch { }
                _nodeProcess = null;
            }

            if (_stopWaitHandle != null)
            {
                try { _stopWaitHandle.Dispose(); } catch { }
                _stopWaitHandle = null;
            }

            if (_instanceMutex != null)
            {
                try { _instanceMutex.ReleaseMutex(); } catch { }
                try { _instanceMutex.Dispose(); } catch { }
                _instanceMutex = null;
            }

            try { _httpClient.Dispose(); } catch { }
        }

        private void Log(string message)
        {
            try
            {
                lock (_logLock)
                {
                    string dir = Path.GetDirectoryName(_logPath);
                    if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir))
                    {
                        Directory.CreateDirectory(dir);
                    }
                    string line = string.Format("[{0}] {1}{2}", DateTime.UtcNow.ToString("o"), message, Environment.NewLine);
                    File.AppendAllText(_logPath, line, Encoding.UTF8);
                }
            }
            catch
            {
            }
        }
    }

    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            NativeMethods.SetProcessDPIAware();
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            LauncherOptions options = ParseArgs(args);
            LauncherApplication app = new LauncherApplication(options);
            return app.RunApp();
        }

        private static LauncherOptions ParseArgs(string[] args)
        {
            LauncherOptions opts = new LauncherOptions();
            for (int i = 0; i < args.Length; i++)
            {
                string arg = args[i];
                if (string.Equals(arg, "--data-dir", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                {
                    opts.DataDir = args[++i];
                }
                else if (arg.StartsWith("--data-dir=", StringComparison.OrdinalIgnoreCase))
                {
                    opts.DataDir = arg.Substring("--data-dir=".Length);
                }
                else if (string.Equals(arg, "--port", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                {
                    int p;
                    if (int.TryParse(args[++i], out p))
                    {
                        opts.Port = p;
                    }
                }
                else if (arg.StartsWith("--port=", StringComparison.OrdinalIgnoreCase))
                {
                    int p;
                    if (int.TryParse(arg.Substring("--port=".Length), out p))
                    {
                        opts.Port = p;
                    }
                }
                else if (string.Equals(arg, "--widget", StringComparison.OrdinalIgnoreCase))
                {
                    opts.Widget = true;
                }
                else if (string.Equals(arg, "--no-browser", StringComparison.OrdinalIgnoreCase) ||
                         string.Equals(arg, "--headless-smoke", StringComparison.OrdinalIgnoreCase))
                {
                    opts.NoBrowser = true;
                }
                else if (string.Equals(arg, "--minimized", StringComparison.OrdinalIgnoreCase))
                {
                    opts.Minimized = true;
                }
                else if (string.Equals(arg, "--quit", StringComparison.OrdinalIgnoreCase))
                {
                    opts.Quit = true;
                }
            }
            return opts;
        }
    }
}
