// NoSnooze launcher and tray icon. It makes sure the server is running, shows a tray icon while it is, and leaves when
// the server does. The server never depends on this process. No arguments: also open the app window on Settings.
// --ring: the scheduled task that wakes the laptop.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

static class NoSnooze
{
    // The scheduled wake runs unattended, so it must never wait on a dialog.
    static bool quiet;

    const string Origin = "http://127.0.0.1:4748";
    const string NoServer = "The server didn't start. Is Node.js installed?";
    // The tray leaves once the server has been gone for this many status polls (5 s apart).
    const int GonePolls = 2;
    const string Ringing = "NoSnooze · ringing";

    static string repo;
    static NotifyIcon icon;
    static Control ui;
    static bool polling;
    static int missedPolls;
    static bool lastSawRinging;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct StartupInfo
    {
        public int cb;
        public string reserved, desktop, title;
        public int x, y, xSize, ySize, xChars, yChars, fillAttribute, flags;
        public short showWindow, reserved2;
        public IntPtr reserved3, stdInput, stdOutput, stdError;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInformation
    {
        public IntPtr process, thread;
        public int processId, threadId;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    static extern bool CreateProcess(string application, StringBuilder commandLine, IntPtr processAttributes, IntPtr threadAttributes, bool inheritHandles, uint flags, IntPtr environment, string directory, ref StartupInfo startup, out ProcessInformation info);

    [DllImport("kernel32.dll")]
    static extern bool CloseHandle(IntPtr handle);

    delegate bool WindowVisitor(IntPtr window, IntPtr param);

    [DllImport("user32.dll")]
    static extern bool EnumWindows(WindowVisitor visit, IntPtr param);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetWindowText(IntPtr window, StringBuilder text, int max);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetClassName(IntPtr window, StringBuilder text, int max);

    [DllImport("user32.dll")]
    static extern bool IsWindowVisible(IntPtr window);

    [DllImport("user32.dll")]
    static extern int GetWindowLong(IntPtr window, int index);

    [DllImport("user32.dll")]
    static extern bool IsIconic(IntPtr window);

    [DllImport("user32.dll")]
    static extern bool ShowWindow(IntPtr window, int command);

    [DllImport("user32.dll")]
    static extern bool SetForegroundWindow(IntPtr window);

    [STAThread]
    static int Main(string[] args)
    {
        repo = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, ".."));
        string mode = args.Length > 0 ? args[0] : "";
        quiet = mode == "--ring";
        if (mode != "" && mode != "--ring") return Fail("Unknown option " + mode + ".");

        bool first;
        using (var mutex = new Mutex(true, "Local\\NoSnooze.Tray", out first))
        {
            // Another instance owns the tray; it may still be starting the server, so give it time before taking over.
            if (!first)
            {
                if (!WaitUntilUp() && !(StartServer() && WaitUntilUp())) return Fail(NoServer);
                return mode == "--ring" ? 0 : OpenApp("settings");
            }
            if (!IsUp() && !(StartServer() && WaitUntilUp())) return Fail(NoServer);
            return RunTray(mode);
        }
    }

    // Everything here is only a viewer: the server keeps running if this process dies.
    static int RunTray(string mode)
    {
        // Only the unattended start has to stay silent; later menu actions must say what went wrong.
        quiet = false;
        ui = new Control();
        // Creating the handle now lets the status worker marshal to this thread before the message loop starts.
        var handle = ui.Handle;
        icon = new NotifyIcon { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath), Text = "NoSnooze", Visible = true };
        try
        {
            var menu = new ContextMenuStrip();
            menu.Items.Add("Open settings", null, (s, e) => OpenApp("settings"));
            menu.Items.Add("Test tonight", null, (s, e) => OpenApp("test"));
            menu.Items.Add("Quit", null, (s, e) => Quit());
            icon.ContextMenuStrip = menu;

            var timer = new System.Windows.Forms.Timer { Interval = 5000 };
            timer.Tick += (s, e) => Refresh();
            timer.Start();
            Refresh();
            if (mode == "") OpenApp("settings");
            Application.Run();
            return 0;
        }
        finally
        {
            icon.Visible = false;
            icon.Dispose();
        }
    }

    // Detached and outside any job object, so the scheduler ending or replacing the wake task cannot take the server down.
    static bool StartServer()
    {
        const uint DetachedProcess = 0x8, NewProcessGroup = 0x200, BreakawayFromJob = 0x01000000;
        string command = "node \"" + Path.Combine(repo, "server", "main.js") + "\"";
        var startup = new StartupInfo { cb = Marshal.SizeOf(typeof(StartupInfo)), flags = 1, showWindow = 0 };
        ProcessInformation info;
        // A job that forbids breakaway rejects the flag, and the server then has to start inside the job.
        bool started = CreateProcess(null, new StringBuilder(command), IntPtr.Zero, IntPtr.Zero, false, DetachedProcess | NewProcessGroup | BreakawayFromJob, IntPtr.Zero, repo, ref startup, out info)
            || CreateProcess(null, new StringBuilder(command), IntPtr.Zero, IntPtr.Zero, false, DetachedProcess | NewProcessGroup, IntPtr.Zero, repo, ref startup, out info);
        if (!started) return false;
        CloseHandle(info.process);
        CloseHandle(info.thread);
        return true;
    }

    // The status is fetched off the UI thread so a slow answer never freezes the menu.
    static void Refresh()
    {
        if (polling) return;
        polling = true;
        ThreadPool.QueueUserWorkItem(_ =>
        {
            string text = null;
            try { text = Describe(); }
            catch { }
            try { ui.BeginInvoke((Action)(() => Show(text))); }
            catch (InvalidOperationException) { }
        });
    }

    static void Show(string text)
    {
        polling = false;
        if (text != null)
        {
            missedPolls = 0;
            lastSawRinging = text == Ringing;
            icon.Text = text;
        }
        // The server picks a ringing alarm up again from disk, so one that died mid-alarm is started again rather than left silent.
        else if (lastSawRinging) StartServer();
        else if (++missedPolls >= GonePolls) Application.Exit();
    }

    // Null when the server does not answer.
    static string Describe()
    {
        int status;
        string alarm = Send("GET", "/api/alarm", null, out status);
        if (alarm == null) return null;
        if (alarm.Contains("\"phase\":\"ringing\"")) return Ringing;
        string next = Send("GET", "/api/next", null, out status);
        Match m = next == null ? Match.Empty : Regex.Match(next, "\"at\":\"([^\"]+)\"");
        if (!m.Success) return "NoSnooze";
        DateTime at = DateTime.Parse(m.Groups[1].Value, null, System.Globalization.DateTimeStyles.RoundtripKind).ToLocalTime();
        return "NoSnooze · next alarm " + at.ToString("HH:mm");
    }

    // The server decides whether quitting is allowed; only a refusal makes the stop phrase worth asking for.
    static void Quit()
    {
        int status;
        Send("POST", "/api/quit", "{}", out status);
        if (status == 400)
        {
            Match stop = Regex.Match(Send("GET", "/api/stop-phrase", null, out status) ?? "", "\"phrase\":\"([^\"]+)\"");
            string phrase = AskPhrase(stop.Groups[1].Value);
            if (phrase == null) return;
            Send("POST", "/api/quit", "{\"phrase\":\"" + phrase.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"}", out status);
        }
        if (status == 200) Application.Exit();
        else if (status == 400) Tell("That wasn't the stop phrase. NoSnooze is still running.");
        else if (status == 0) Tell("Couldn't reach the server, so nothing was quit.");
        else Tell("Quit failed (" + status + "). NoSnooze is still running.");
    }

    static void Tell(string text)
    {
        MessageBox.Show(text, "NoSnooze", MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }

    // The phrase is shown in full: typing it is the effort, not knowing it.
    static string AskPhrase(string stopPhrase)
    {
        using (var form = new Form { Text = "NoSnooze", ClientSize = new Size(420, 124), FormBorderStyle = FormBorderStyle.FixedDialog, StartPosition = FormStartPosition.CenterScreen, MaximizeBox = false, MinimizeBox = false, TopMost = true })
        {
            var label = new Label { Text = "An alarm is due or still running. To quit, type the stop phrase:", Left = 12, Top = 10, Width = 396, Height = 20 };
            var shown = new Label { Text = stopPhrase, Left = 12, Top = 32, Width = 396, Height = 20, Font = new Font(Control.DefaultFont, FontStyle.Bold) };
            var box = new TextBox { Left = 12, Top = 58, Width = 396 };
            var ok = new Button { Text = "Quit", DialogResult = DialogResult.OK, Left = 252, Top = 90, Width = 75, Height = 24 };
            var cancel = new Button { Text = "Cancel", DialogResult = DialogResult.Cancel, Left = 333, Top = 90, Width = 75, Height = 24 };
            form.Controls.AddRange(new Control[] { label, shown, box, ok, cancel });
            form.AcceptButton = ok;
            form.CancelButton = cancel;
            return form.ShowDialog() == DialogResult.OK ? box.Text : null;
        }
    }

    // Chrome titles an app window after its page. The alarm's kiosk window has the same title but no caption.
    static IntPtr FindAppWindow()
    {
        const int Style = -16, Caption = 0x00C00000;
        IntPtr found = IntPtr.Zero;
        EnumWindows((window, param) =>
        {
            var title = new StringBuilder(32);
            var kind = new StringBuilder(32);
            GetWindowText(window, title, title.Capacity);
            GetClassName(window, kind, kind.Capacity);
            if (!IsWindowVisible(window) || title.ToString() != "NoSnooze" || kind.ToString() != "Chrome_WidgetWin_1" || (GetWindowLong(window, Style) & Caption) != Caption) return true;
            found = window;
            return false;
        }, IntPtr.Zero);
        return found;
    }

    // One app window, in the alarm's Chrome profile so the camera grant made there is the one the morning uses. An open
    // window is brought to the front and gets the page it was asked for with its next heartbeat.
    static int OpenApp(string route)
    {
        const int Restore = 9;
        // The window size counts Windows' invisible resize borders and the title bar; this one leaves the 1100×768 page area.
        const string Size = "1116,807";
        IntPtr window = FindAppWindow();
        if (window != IntPtr.Zero)
        {
            int status;
            Send("POST", "/api/ui/route", "{\"route\":\"" + route + "\"}", out status);
            if (IsIconic(window)) ShowWindow(window, Restore);
            SetForegroundWindow(window);
            return 0;
        }
        string data = Environment.GetEnvironmentVariable("DATA_DIR") ?? Path.Combine(repo, "data");
        string profile = Path.Combine(Path.GetFullPath(data), "chrome-alarm");
        string chrome = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Google", "Chrome", "Application", "chrome.exe");
        try
        {
            // The pose models run on the GPU, and on a laptop with two Chrome otherwise picks the slower built-in one.
            Process.Start(new ProcessStartInfo(chrome, "--app=" + Origin + "/app.html#/" + route + " --user-data-dir=\"" + profile + "\" --window-size=" + Size + " --autoplay-policy=no-user-gesture-required --force_high_performance_gpu") { UseShellExecute = false });
        }
        catch (Exception e) { return Fail("Couldn't start Chrome: " + e.Message); }
        return 0;
    }

    static bool WaitUntilUp()
    {
        for (int i = 0; i < 240; i++)
        {
            if (IsUp()) return true;
            Thread.Sleep(250);
        }
        return false;
    }

    // Status 0 means the server could not be reached. The Origin header satisfies the server's guard against pages on other origins.
    static string Send(string method, string path, string json, out int status)
    {
        status = 0;
        try
        {
            var req = (HttpWebRequest)WebRequest.Create(Origin + path);
            req.Method = method;
            req.Timeout = 5000;
            req.Proxy = null;
            // Node drops an idle connection after 5 s, the same as the status poll, so a reused one can be closed under it.
            req.KeepAlive = false;
            if (json != null)
            {
                req.Headers.Add("Origin", Origin);
                req.ContentType = "application/json";
                byte[] bytes = Encoding.UTF8.GetBytes(json);
                using (var stream = req.GetRequestStream()) stream.Write(bytes, 0, bytes.Length);
            }
            using (var res = (HttpWebResponse)req.GetResponse())
            using (var reader = new StreamReader(res.GetResponseStream(), Encoding.UTF8))
            {
                status = (int)res.StatusCode;
                return reader.ReadToEnd();
            }
        }
        catch (WebException e)
        {
            var res = e.Response as HttpWebResponse;
            if (res == null) return null;
            status = (int)res.StatusCode;
            using (var reader = new StreamReader(res.GetResponseStream(), Encoding.UTF8)) return reader.ReadToEnd();
        }
        catch { return null; }
    }

    // 127.0.0.1, not "localhost": the server does not listen on IPv6, so localhost would time out.
    static bool IsUp()
    {
        int status;
        return Send("GET", "/api/next", null, out status) != null;
    }

    static int Fail(string msg)
    {
        if (quiet) return 1;
        MessageBox.Show(msg, "NoSnooze", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        return 1;
    }
}
