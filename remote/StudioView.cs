// Single-application view for one disposable Modal Windows sandbox. Only
// Roblox Studio and the optional official sign-in browser are shown.
// No clipboard read, free text input, shell or file API.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.WebSockets;
using System.Runtime.InteropServices;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

public sealed class StudioView {
    const string Home = @"C:\Rayro\";
    const string Selected = "RAYRO_FACE_SELECTED";
    readonly string executable;
    readonly string browser;
    readonly string keyboard;
    DateTime browserUntil = DateTime.MinValue;
    readonly string owner;
    readonly string[] titles;
    readonly string[] descriptions;
    readonly DateTime ends;
    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 4096, RecursionLimit = 3 };
    readonly ImageCodecInfo jpeg = ImageCodecInfo.GetImageEncoders().First(x => x.MimeType == "image/jpeg");
    DateTime lastOpen = DateTime.MinValue;
    DateTime lastText = DateTime.MinValue;
    DateTime lastTap = DateTime.MinValue;
    bool selected;
    string marker;
    int launches;
    Rectangle last;
    Rectangle lastDialog;
    IntPtr lastWindow;
    int generation;
    int displayedMask;
    bool stale;
    byte[] prior;

    [StructLayout(LayoutKind.Sequential)]
    struct Rect { public int Left, Top, Right, Bottom; }
    delegate bool EachWindow(IntPtr window, IntPtr param);
    [DllImport("user32.dll")] static extern bool EnumWindows(EachWindow cb, IntPtr param);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr w);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr w, int cmd);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr w);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr w, out Rect r);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out int process);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string name);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point p);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern void mouse_event(uint flags, uint x, uint y, int data, UIntPtr extra);

    public StudioView(string studio, string edge, string osk, string session, string[] names, string[] desc, int seconds) {
        executable = studio;
        browser = edge;
        keyboard = osk;
        owner = session;
        if (names == null || desc == null || names.Length == 0 || names.Length > 6 || names.Length != desc.Length)
            throw new ArgumentException("selection");
        titles = names;
        descriptions = desc;
        ends = DateTime.UtcNow.AddSeconds(Math.Min(seconds, 900));
    }
    HashSet<int> Processes(string path) {
        var ids = new HashSet<int>();
        foreach (Process proc in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(path))) {
            using (proc) {
                try {
                    if (String.Equals(proc.MainModule.FileName, path, StringComparison.OrdinalIgnoreCase))
                        ids.Add(proc.Id);
                } catch { }
            }
        }
        return ids;
    }
    static bool Belongs(IntPtr hwnd, HashSet<int> ids) {
        int pid;
        return hwnd != IntPtr.Zero && GetWindowThreadProcessId(hwnd, out pid) != 0 && ids.Contains(pid);
    }
    // Test only the six known, static Rayro captions. Do not query or log
    // arbitrary window titles, Studio text boxes, browser contents or URLs.
    internal static int PanelMask(HashSet<int> studios, int count) {
        int foreground;
        var top = GetForegroundWindow();
        if (count < 1 || count > 6 || top == IntPtr.Zero ||
            GetWindowThreadProcessId(top, out foreground) == 0 || !studios.Contains(foreground)) return 0;
        int found = 0;
        for (int i = 1; i <= count; i++) {
            string caption = "Rayro · Masque " + i + " / " + count;
            var window = FindWindowEx(IntPtr.Zero, IntPtr.Zero, null, caption);
            int pid;
            if (window == IntPtr.Zero || !IsWindowVisible(window) || IsIconic(window) ||
                GetWindowThreadProcessId(window, out pid) == 0 || pid != foreground) continue;
            if (found != 0) return 0;
            found = i;
        }
        return found;
    }
    void Open() {
        if ((DateTime.UtcNow - lastOpen).TotalSeconds < 22) return;
        lastOpen = DateTime.UtcNow;
        selected = false;
        // A prior successful launch must never mark a failed re-open as ready.
        marker = Home + "status-" + (++launches).ToString() + ".log";
        Process.Start(new ProcessStartInfo {
            FileName = executable, WorkingDirectory = Home, UseShellExecute = false,
            Arguments = @"--task RunScript --localPlaceFile C:\Rayro\atelier.rbxlx --runScriptFile C:\Rayro\select.luau --outputFile " + marker
        }).Dispose();
    }
    bool IsSelected() {
        if (!selected) {
            try {
                using (var file = File.Open(marker, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                using (var reader = new StreamReader(file)) {
                    string line;
                    while ((line = reader.ReadLine()) != null)
                        if (line.Contains(Selected)) { selected = true; break; }
                }
            } catch (IOException) { }
        }
        return selected;
    }
    static void Focus(HashSet<int> ids) {
        IntPtr found = IntPtr.Zero;
        EnumWindows((w, p) => {
            if (IsWindowVisible(w) && Belongs(w, ids)) { found = w; return false; }
            return true;
        }, IntPtr.Zero);
        if (found != IntPtr.Zero) {
            if (IsIconic(found)) ShowWindow(found, 9);
            SetForegroundWindow(found);
        }
    }

    static Rectangle Dialog(IntPtr window) {
        Rect r;
        if (window == IntPtr.Zero || IsIconic(window) || !GetWindowRect(window, out r)) return Rectangle.Empty;
        return Rectangle.Intersect(Screen.PrimaryScreen.Bounds, Rectangle.FromLTRB(r.Left,r.Top,r.Right,r.Bottom));
    }
    // Targets are tied to the exact foreground window and its last position.
    // No OS window identifiers or window titles are exposed to the phone.
    bool Current(HashSet<int> ids) {
        return !last.IsEmpty && lastWindow != IntPtr.Zero && lastWindow == GetForegroundWindow()
            && Belongs(lastWindow, ids) && !lastDialog.IsEmpty && lastDialog == Dialog(lastWindow);
    }
    void Forget() {
        last = Rectangle.Empty;
        lastDialog = Rectangle.Empty;
        lastWindow = IntPtr.Zero;
    }
    // Only draw the visible parts of windows owned by the verified executable.
    // Do not display the surrounding Windows desktop even during startup.
    byte[] Frame(HashSet<int> ids) {
        var top = GetForegroundWindow();
        if (!Belongs(top,ids)) return null;
        var front = Dialog(top);
        if (front.IsEmpty) return null;
        var screen = Screen.PrimaryScreen.Bounds;
        var area = Rectangle.Empty;
        using (var visible = new Region()) using (var hidden = new Region()) {
            visible.MakeEmpty();
            hidden.MakeEmpty();
            EnumWindows((w, p) => {
                Rect r;
                if (!IsWindowVisible(w) || IsIconic(w) || !GetWindowRect(w, out r)) return true;
                var frame = Rectangle.Intersect(screen, Rectangle.FromLTRB(r.Left,r.Top,r.Right,r.Bottom));
                if (frame.Width < 2 || frame.Height < 2) return true;
                if (Belongs(w,ids)) {
                    using (var piece = new Region(frame)) {
                        piece.Exclude(hidden);
                        visible.Union(piece);
                    }
                    area = area.IsEmpty ? frame : Rectangle.Union(area,frame);
                }
                hidden.Union(frame);
                return true;
            },IntPtr.Zero);
            if (area.Width < 120 || area.Height < 80 || !Belongs(GetForegroundWindow(), ids)) {
                last = Rectangle.Empty;
                return null;
            }
            using (var bmp = new Bitmap(area.Width,area.Height,PixelFormat.Format24bppRgb))
            using (var g = Graphics.FromImage(bmp)) using (var matrix = new Matrix()) {
                var pieces = visible.GetRegionScans(matrix);
                if (pieces.Length == 0) return null;
                g.Clear(Color.FromArgb(21,22,28));
                foreach (var piece in pieces) {
                    var r = Rectangle.Round(piece);
                    if (r.Width > 0 && r.Height > 0)
                        g.CopyFromScreen(r.Left,r.Top,r.Left-area.Left,r.Top-area.Top,r.Size);
                }
                if (GetForegroundWindow() != top || front != Dialog(top)) return null;
                using (var output = new MemoryStream()) using (var opts = new EncoderParameters(1)) {
                    opts.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 76L);
                    bmp.Save(output, jpeg, opts);
                    if (area != last || top != lastWindow || front != lastDialog) generation++;
                    lastWindow = top;
                    lastDialog = front;
                    last = area;
                    return output.ToArray();
                }
            }
        }
    }
    static void Mouse(uint flag, int change = 0) {
        mouse_event(flag,0,0,change,UIntPtr.Zero);
    }
    void Input(string msg, HashSet<int> ids) {
        if (msg == "open") { Open(); return; }
        if (msg == "focus") {
            browserUntil = DateTime.MinValue;
            Focus(Processes(executable));
            return;
        }
        if (msg == "browser") {
            browserUntil = DateTime.UtcNow.AddMinutes(4);
            Focus(Processes(browser));
            return;
        }
        if (msg == "keyboard") {
            if (browserUntil <= DateTime.UtcNow) return;
            var keys = Processes(keyboard);
            if (keys.Count == 0) {
                if (Belongs(GetForegroundWindow(), Processes(browser))) Process.Start(keyboard).Dispose();
            } else {
                foreach (var id in keys) using (var proc = Process.GetProcessById(id)) proc.CloseMainWindow();
            }
            return;
        }
        // Each command carries the generation of the image that the user
        // actually saw. A click on a closed or moved dialog is discarded.
        int split = msg.IndexOf(' ');
        int target;
        if (split < 2 || msg[0] != '@' || !Int32.TryParse(msg.Substring(1,split-1), out target) ||
            target != generation || !Current(ids)) { stale = true; return; }
        msg = msg.Substring(split+1);
        // A button can paste one of the prepared values. Only accept an
        // explicit number for a multi-mask workspace. Never accept text.
        int index = 0;
        if (msg.StartsWith("name ") || msg.StartsWith("description ")) {
            string[] parts = msg.Split(' ');
            if (parts.Length != 2 || parts[1].Length != 1 || parts[1][0] < '1' || parts[1][0] > '6') return;
            index = parts[1][0] - '1';
            if (index >= titles.Length) return;
            msg = parts[0];
        } else if (titles.Length > 1 && (msg == "name" || msg == "description")) return;
        // Never accept arbitrary text or system shortcuts over the socket.
        switch(msg) {
            case "next": SendKeys.SendWait("{TAB}"); return;
            case "back": SendKeys.SendWait("+{TAB}"); return;
            case "enter": SendKeys.SendWait("{ENTER}"); return;
            case "escape": SendKeys.SendWait("{ESC}"); return;
            case "up": SendKeys.SendWait("{UP}"); return;
            case "down": SendKeys.SendWait("{DOWN}"); return;
            case "clear": SendKeys.SendWait("^a{BACKSPACE}"); return;
            case "name":
            case "description":
                var studios = Processes(executable);
                var observed = PanelMask(studios, titles.Length);
                if (observed != displayedMask || (observed > 0 && observed != index+1)) {
                    stale = true;
                    return;
                }
                if ((observed == 0 && !IsSelected()) || !Belongs(GetForegroundWindow(), studios) ||
                    (DateTime.UtcNow - lastText).TotalMilliseconds < 450) return;
                lastText = DateTime.UtcNow;
                var text = msg == "name" ? titles[index] : descriptions[index];
                if (String.IsNullOrEmpty(text)) return;
                Clipboard.SetText(text);
                try {
                    if (Current(ids)) SendKeys.SendWait("^a^v");
                    Thread.Sleep(180);
                } finally { Clipboard.Clear(); }
                return;
        }
        var a = msg.Split(' ');
        int x, y;
        if (a.Length != 3 || !Int32.TryParse(a[1],out x) || !Int32.TryParse(a[2],out y)) return;
        if (x < 0 || y < 0 || x >= last.Width || y >= last.Height) return;
        var point = new Point(last.Left+x,last.Top+y);
        if (!Belongs(WindowFromPoint(point), ids)) return;
        SetCursorPos(point.X,point.Y);
        Thread.Sleep(20);
        if (!Belongs(WindowFromPoint(point), ids) || !Current(ids)) { stale = true; return; }
        if ((DateTime.UtcNow - lastTap).TotalMilliseconds < 90) return;
        lastTap = DateTime.UtcNow;
        switch (a[0]) {
            case "tap": Mouse(2); Mouse(4); break;
            case "menu": Mouse(8); Mouse(16); break;
            case "wheelUp": Mouse(0x0800, 240); break;
            case "wheelDown": Mouse(0x0800, -240); break;
        }
    }

    bool Accepts(HttpListenerRequest req) {
        if (req.HttpMethod != "GET") return false;
        try {
            var data = json.Deserialize<Dictionary<string,string>>(req.Headers["X-Verified-User-Data"]);
            return data != null && data["rayro"] == owner;
        } catch { return false; }
    }
    static void Send(WebSocket ws, byte[] payload, WebSocketMessageType type) {
        using (var limit = new CancellationTokenSource(6500)) {
            ws.SendAsync(new ArraySegment<byte>(payload), type, true, limit.Token).GetAwaiter().GetResult();
        }
    }
    void Stream(WebSocket socket) {
        prior = null;
        Forget();
        var storage = new ArraySegment<byte>(new byte[80]);
        while (socket.State == WebSocketState.Open && DateTime.UtcNow < ends) {
            WebSocketReceiveResult result;
            using (var limit = new CancellationTokenSource(14000))
                result = socket.ReceiveAsync(storage, limit.Token).GetAwaiter().GetResult();
            if (result.MessageType == WebSocketMessageType.Close) {
                using (var limit = new CancellationTokenSource(1800))
                    socket.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "", limit.Token).GetAwaiter().GetResult();
                break;
            }
            if (result.MessageType != WebSocketMessageType.Text || !result.EndOfMessage) break;
            var cmd = System.Text.Encoding.ASCII.GetString(storage.Array, 0, result.Count);
            var studios = Processes(executable);
            var ids = new HashSet<int>(studios);
            var edge = Processes(browser);
            bool inBrowser = browserUntil > DateTime.UtcNow;
            if (inBrowser) {
                ids.UnionWith(edge);
                ids.UnionWith(Processes(keyboard));
            }
            stale = false;
            if (cmd != "view") {
                Input(cmd,ids);
                Thread.Sleep(98);
            }
            int before = generation;
            var frame = Frame(ids);
            if (frame == null) Forget();
            int mask = frame == null ? 0 : PanelMask(studios, titles.Length);
            if (mask != displayedMask) {
                displayedMask = mask;
                generation++;
            }
            bool updated = frame != null && (before != generation || stale || prior == null || prior.Length != frame.Length || !prior.SequenceEqual(frame));
            bool edgeActive = Belongs(GetForegroundWindow(), edge);
            string state = edgeActive ? (inBrowser ? "browser" : "signin") :
                frame == null ? (ids.Count == 0 ? "starting" : "waiting") : (mask > 0 || IsSelected()) ? "ready" : "visible";
            var dialog = Rectangle.Intersect(last, lastDialog);
            int[] panel = dialog.Width < 64 || dialog.Height < 48 ? null :
                new int[] { dialog.Left - last.Left, dialog.Top - last.Top, dialog.Width, dialog.Height };
            var control = json.Serialize(new { state = state, image = updated, context = frame == null ? 0 : generation,
                panel = panel, stale = stale, mask = mask });
            Send(socket, System.Text.Encoding.ASCII.GetBytes(control), WebSocketMessageType.Text);
            if (updated) Send(socket, frame, WebSocketMessageType.Binary);
            prior = frame;
            Thread.Sleep(55);
        }
    }
    public void Run() {
        using (var http = new HttpListener()) {
            http.Prefixes.Add("http://+:8080/");
            http.Start();
            Open();
            while (DateTime.UtcNow < ends) {
                var ctx = http.GetContext();
                try {
                    if (!Accepts(ctx.Request) || DateTime.UtcNow >= ends) {
                        ctx.Response.StatusCode = 403;
                        ctx.Response.Close();
                    } else if (ctx.Request.RawUrl == "/health") {
                        ctx.Response.Close(new byte[]{79,75},false);
                    } else if (ctx.Request.RawUrl == "/studio" && ctx.Request.IsWebSocketRequest) {
                        using (var ws = ctx.AcceptWebSocketAsync(null).GetAwaiter().GetResult().WebSocket)
                            Stream(ws);
                    } else {
                        ctx.Response.StatusCode = 404;
                        ctx.Response.Close();
                    }
                } catch (Exception e) {
                    // Only the exception class can be logged. Never send input data or screenshots to logs.
                    Console.Error.WriteLine(e.GetType().Name);
                    try { ctx.Response.Abort(); } catch { }
                }
            }
        }
    }
}
