using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;
using Microsoft.Web.WebView2.Core;
using Drawing = System.Drawing;
using Forms = System.Windows.Forms;

namespace LongTigravity.Hud;

internal sealed class HudPrefs
{
    public double? OriginX { get; set; }
    public double? OriginY { get; set; }
    public double Scale { get; set; } = 1.0;
    public bool Paused { get; set; }
    public bool Alerts { get; set; } = true;
    public bool Pinned { get; set; }
    public int LowThreshold { get; set; } = 15;
}

public partial class MainWindow : Window
{
    private const int GWL_EXSTYLE = -20;
    private const int WS_EX_TOOLWINDOW = 0x00000080;
    private const int WS_EX_NOACTIVATE = 0x08000000;
    private const int VK_LBUTTON = 0x01;

    private static readonly HttpClient ActivityHttp = new()
    {
        Timeout = TimeSpan.FromMilliseconds(1500)
    };

    private readonly HudConfig _config;
    private readonly string _prefsPath;
    private readonly HudPrefs _prefs;
    private readonly HashSet<string> _alertedLowBuckets = new(StringComparer.Ordinal);
    private readonly Dictionary<string, double> _lastBucketPercents = new(StringComparer.Ordinal);

    private readonly DispatcherTimer _refreshTimer;
    private readonly DispatcherTimer _activityTimer;
    private readonly DispatcherTimer _foregroundTimer;
    private readonly DispatcherTimer _hoverTimer;
    private readonly DispatcherTimer _dragTimer;

    private Forms.NotifyIcon? _notifyIcon;
    private bool _webViewReady;
    private bool _isPinned;
    private bool _isDemoWorking;
    private bool _isDemoWeak;
    private bool _isDemoDead;
    private bool _isPaused;
    private bool _notificationsEnabled = true;
    private double _hudScale = 1.0;
    private int _lowThreshold = 15;
    private string _lastQuotaStatus = "init";
    private string _lastQuotaSummary = "暂无";

    private bool _isFetching;
    private bool _isPollingActivity;
    private bool _pendingTaskEndRefresh;
    private DateTime? _lastFetchUtc;
    private readonly TimeSpan _minCooldown = TimeSpan.FromSeconds(10);
    private readonly TimeSpan _taskEndDebounce = TimeSpan.FromSeconds(4);

    private string _petState = "idle";
    private int _activeRunCount;

    private bool _wasPointerInside;
    private int _lastSentPointerX = -999;
    private int _lastSentPointerY = -999;

    private bool _isDragging;
    private POINT _dragInitialCursorPx;
    private double _dragInitialLeftDip;
    private double _dragInitialTopDip;
    private int _dragLastCursorXPx;
    private long _lastDragVelocityMs;

    [StructLayout(LayoutKind.Sequential)]
    private struct POINT
    {
        public int X;
        public int Y;
    }

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetCursorPos(out POINT lpPoint);

    [DllImport("user32.dll")]
    private static extern short GetAsyncKeyState(int vKey);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll", EntryPoint = "GetWindowLong")]
    private static extern int GetWindowLong32(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtr")]
    private static extern IntPtr GetWindowLongPtr64(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll", EntryPoint = "SetWindowLong")]
    private static extern int SetWindowLong32(IntPtr hWnd, int nIndex, int dwNewLong);

    [DllImport("user32.dll", EntryPoint = "SetWindowLongPtr")]
    private static extern IntPtr SetWindowLongPtr64(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

    private static IntPtr GetWindowLongPtr(IntPtr hWnd, int nIndex) =>
        IntPtr.Size == 8 ? GetWindowLongPtr64(hWnd, nIndex) : new IntPtr(GetWindowLong32(hWnd, nIndex));

    private static IntPtr SetWindowLongPtr(IntPtr hWnd, int nIndex, IntPtr dwNewLong) =>
        IntPtr.Size == 8 ? SetWindowLongPtr64(hWnd, nIndex, dwNewLong) : new IntPtr(SetWindowLong32(hWnd, nIndex, dwNewLong.ToInt32()));

    public MainWindow(HudConfig config)
    {
        _config = config;
        var dataDir = !string.IsNullOrEmpty(config.StateFilePath)
            ? (Path.GetDirectoryName(config.StateFilePath) ?? AppContext.BaseDirectory)
            : AppContext.BaseDirectory;
        _prefsPath = Path.Combine(dataDir, "hud-prefs.json");
        _prefs = LoadPrefs(_prefsPath);

        if (Math.Abs(_prefs.Scale - 0.8) < 0.05 || Math.Abs(_prefs.Scale - 1.0) < 0.05 || Math.Abs(_prefs.Scale - 1.25) < 0.05)
        {
            _hudScale = _prefs.Scale;
        }
        _isPaused = _prefs.Paused;
        _notificationsEnabled = _prefs.Alerts;
        _isPinned = _prefs.Pinned;
        if (_prefs.LowThreshold == 10 || _prefs.LowThreshold == 15 || _prefs.LowThreshold == 20)
        {
            _lowThreshold = _prefs.LowThreshold;
        }

        InitializeComponent();

        Width = Math.Round(144.0 * _hudScale);
        Height = Math.Round(172.0 * _hudScale);
        ApplyInitialPosition();

        SourceInitialized += OnSourceInitialized;
        Loaded += OnLoaded;
        Closed += OnClosed;
        Microsoft.Win32.SystemEvents.DisplaySettingsChanged += OnDisplaySettingsChanged;

        _refreshTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(5) };
        _refreshTimer.Tick += (_, _) => CheckScheduledRefresh();

        _activityTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(2) };
        _activityTimer.Tick += (_, _) =>
        {
            if (IsVisible) _ = PollActivityAsync();
        };

        _foregroundTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(400) };
        _foregroundTimer.Tick += (_, _) => SyncVisibilityWithForeground();

        _hoverTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(40) };
        _hoverTimer.Tick += (_, _) => HandlePointerPoll();

        _dragTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(16) };
        _dragTimer.Tick += (_, _) => HandleDragTick();
    }

    private void ApplyInitialPosition()
    {
        if (_prefs.OriginX.HasValue && _prefs.OriginY.HasValue)
        {
            var clamped = ClampOriginToVisibleScreens(_prefs.OriginX.Value, _prefs.OriginY.Value, Width, Height);
            Left = clamped.X;
            Top = clamped.Y;
        }
        else
        {
            var workArea = SystemParameters.WorkArea;
            Left = workArea.Right - Width - 20;
            Top = workArea.Top + 56;
        }
    }

    private void OnDisplaySettingsChanged(object? sender, EventArgs e)
    {
        Dispatcher.BeginInvoke(() =>
        {
            var clamped = ClampOriginToVisibleScreens(Left, Top, Width, Height);
            Left = clamped.X;
            Top = clamped.Y;
        });
    }

    private Point ClampOriginToVisibleScreens(double x, double y, double width, double height)
    {
        var screens = Forms.Screen.AllScreens;
        if (screens == null || screens.Length == 0)
        {
            var fallback = SystemParameters.WorkArea;
            return new Point(
                Math.Clamp(x, fallback.Left - width + 32, fallback.Right - 32),
                Math.Clamp(y, fallback.Top - height + 32, fallback.Bottom - 32)
            );
        }

        double scaleX = 1.0;
        double scaleY = 1.0;
        var source = PresentationSource.FromVisual(this);
        if (source?.CompositionTarget != null)
        {
            var m = source.CompositionTarget.TransformFromDevice;
            scaleX = m.M11;
            scaleY = m.M22;
        }

        Rect? matched = null;
        double bestDist = double.MaxValue;
        var candidate = new Rect(x, y, width, height);

        foreach (var scr in screens)
        {
            var waPx = scr.WorkingArea;
            var wa = new Rect(waPx.Left * scaleX, waPx.Top * scaleY, waPx.Width * scaleX, waPx.Height * scaleY);
            if (wa.IntersectsWith(candidate))
            {
                matched = wa;
                break;
            }
            double cx = wa.Left + wa.Width / 2.0;
            double cy = wa.Top + wa.Height / 2.0;
            double dist = Math.Sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy));
            if (dist < bestDist)
            {
                bestDist = dist;
                matched = wa;
            }
        }

        var target = matched ?? SystemParameters.WorkArea;
        return new Point(
            Math.Clamp(x, target.Left - width + 32, target.Right - 32),
            Math.Clamp(y, target.Top - height + 32, target.Bottom - 32)
        );
    }

    private void OnSourceInitialized(object? sender, EventArgs e)
    {
        var hwnd = new WindowInteropHelper(this).Handle;
        var exStyle = GetWindowLongPtr(hwnd, GWL_EXSTYLE).ToInt64();
        exStyle |= WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
        SetWindowLongPtr(hwnd, GWL_EXSTYLE, new IntPtr(exStyle));
    }

    private async void OnLoaded(object sender, RoutedEventArgs e)
    {
        WritePidFile();
        SyncVisibilityWithForeground();

        _refreshTimer.Start();
        _activityTimer.Start();
        _foregroundTimer.Start();
        _hoverTimer.Start();

        await InitializeWebViewAsync();
        _ = TriggerFetchAsync(force: true);
        _ = PollActivityAsync();
    }

    private void OnClosed(object? sender, EventArgs e)
    {
        Microsoft.Win32.SystemEvents.DisplaySettingsChanged -= OnDisplaySettingsChanged;
        _refreshTimer.Stop();
        _activityTimer.Stop();
        _foregroundTimer.Stop();
        _hoverTimer.Stop();
        _dragTimer.Stop();
        if (_notifyIcon != null)
        {
            _notifyIcon.Visible = false;
            _notifyIcon.Dispose();
            _notifyIcon = null;
        }
        RemovePidFile();
    }

    private async Task InitializeWebViewAsync()
    {
        try
        {
            var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var userDataDir = Path.Combine(localAppData, "LongTigravity", "WebView2");
            Directory.CreateDirectory(userDataDir);

            var env = await CoreWebView2Environment.CreateAsync(null, userDataDir);
            await WebView.EnsureCoreWebView2Async(env);

            WebView.DefaultBackgroundColor = Drawing.Color.Transparent;
            var settings = WebView.CoreWebView2.Settings;
            settings.AreDefaultContextMenusEnabled = false;
            settings.AreDevToolsEnabled = false;
            settings.IsStatusBarEnabled = false;
            settings.IsZoomControlEnabled = false;

            WebView.CoreWebView2.WebMessageReceived += OnWebMessageReceived;
            WebView.CoreWebView2.NavigationCompleted += (_, _) =>
            {
                _webViewReady = true;
                PushHudScale();
                PushHudPaused();
                PushLowThreshold();
                PushHudState(loading: _isFetching, cooldownSec: 0);
                PushDemoWorkingState();
                PushDemoWeakState();
                PushDemoDeadState();
                PushPetState();
            };

            string html;
            if (!string.IsNullOrEmpty(_config.HtmlPath) && File.Exists(_config.HtmlPath))
            {
                html = await File.ReadAllTextAsync(_config.HtmlPath, Encoding.UTF8);
            }
            else
            {
                html = "<html><body style='font-family:Segoe UI,sans-serif;padding:12px;background:rgba(24,24,28,.9);color:#fff;border-radius:12px'>未找到 hud.html，请先运行 npm run build</body></html>";
            }

            WebView.NavigateToString(html);
        }
        catch (Exception ex)
        {
            Trace.WriteLine($"[Long-tigravity] WebView2 init failed: {ex.Message}");
        }
    }

    private void OnWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        try
        {
            using var doc = JsonDocument.Parse(e.WebMessageAsJson);
            var root = doc.RootElement;
            if (!root.TryGetProperty("action", out var actionEl)) return;
            var action = actionEl.GetString();

            switch (action)
            {
                case "resize":
                    if (root.TryGetProperty("height", out var hEl) && hEl.TryGetDouble(out double hVal))
                    {
                        double wVal = root.TryGetProperty("width", out var wEl) && wEl.TryGetDouble(out double wParsed)
                            ? wParsed
                            : Width;
                        Width = Math.Clamp(wVal, 104, 260);
                        Height = Math.Clamp(hVal, 116, 320);
                    }
                    break;

                case "refresh":
                    _ = TriggerFetchAsync(force: true);
                    break;

                case "togglePin":
                    TogglePin();
                    break;

                case "close":
                    CloseFromMenu();
                    break;

                case "dragStart":
                    StartDrag();
                    break;

                case "contextMenu":
                    ShowNativeContextMenu();
                    break;
            }
        }
        catch
        {
            // Ignore malformed bridge messages
        }
    }

    private void StartDrag()
    {
        if (!GetCursorPos(out var pt)) return;
        _isDragging = true;
        _dragInitialCursorPx = pt;
        _dragInitialLeftDip = Left;
        _dragInitialTopDip = Top;
        _dragLastCursorXPx = pt.X;
        _lastDragVelocityMs = Environment.TickCount64;
        PushDragState(true);
        _dragTimer.Start();
    }

    private void HandleDragTick()
    {
        if (!_isDragging) return;

        bool leftDown = (GetAsyncKeyState(VK_LBUTTON) & 0x8000) != 0;
        if (!leftDown || !GetCursorPos(out var pt))
        {
            _dragTimer.Stop();
            _isDragging = false;
            _prefs.OriginX = Left;
            _prefs.OriginY = Top;
            SavePrefs();
            PushDragState(false);
            return;
        }

        var dpi = VisualTreeHelper.GetDpi(this);
        double scaleX = dpi.DpiScaleX > 0 ? dpi.DpiScaleX : 1.0;
        double scaleY = dpi.DpiScaleY > 0 ? dpi.DpiScaleY : 1.0;

        Left = _dragInitialLeftDip + (pt.X - _dragInitialCursorPx.X) / scaleX;
        Top = _dragInitialTopDip + (pt.Y - _dragInitialCursorPx.Y) / scaleY;

        double vx = (pt.X - _dragLastCursorXPx) / scaleX;
        _dragLastCursorXPx = pt.X;
        long nowMs = Environment.TickCount64;
        if (Math.Abs(vx) > 0.2 && (nowMs - _lastDragVelocityMs) >= 25)
        {
            _lastDragVelocityMs = nowMs;
            PushDragVelocity(vx);
        }
    }

    private void HandlePointerPoll()
    {
        if (!IsVisible || !_webViewReady || _isDragging)
        {
            if (_wasPointerInside)
            {
                _wasPointerInside = false;
                _lastSentPointerX = -1;
                _lastSentPointerY = -1;
                EvalJs("window.__setHostPointer && window.__setHostPointer(-1, -1);");
            }
            return;
        }

        if (!GetCursorPos(out var pt)) return;
        var dpi = VisualTreeHelper.GetDpi(this);
        double scaleX = dpi.DpiScaleX > 0 ? dpi.DpiScaleX : 1.0;
        double scaleY = dpi.DpiScaleY > 0 ? dpi.DpiScaleY : 1.0;

        double dipX = pt.X / scaleX;
        double dipY = pt.Y / scaleY;

        if (dipX >= Left && dipX <= Left + Width && dipY >= Top && dipY <= Top + Height)
        {
            int ix = (int)Math.Round(dipX - Left);
            int iy = (int)Math.Round(dipY - Top);
            if (!_wasPointerInside || ix != _lastSentPointerX || iy != _lastSentPointerY)
            {
                _wasPointerInside = true;
                _lastSentPointerX = ix;
                _lastSentPointerY = iy;
                EvalJs($"window.__setHostPointer && window.__setHostPointer({ix}, {iy});");
            }
        }
        else if (_wasPointerInside)
        {
            _wasPointerInside = false;
            _lastSentPointerX = -1;
            _lastSentPointerY = -1;
            EvalJs("window.__setHostPointer && window.__setHostPointer(-1, -1);");
        }
    }

    private void ShowNativeContextMenu()
    {
        var menu = new System.Windows.Controls.ContextMenu();

        var refreshItem = new System.Windows.Controls.MenuItem
        {
            Header = _isFetching ? "正在刷新额度…" : "手动刷新额度",
            IsEnabled = !_isFetching
        };
        refreshItem.Click += (_, _) => _ = TriggerFetchAsync(force: true);
        menu.Items.Add(refreshItem);

        var sizeParent = new System.Windows.Controls.MenuItem { Header = "悬浮窗大小" };
        foreach (var (label, val) in new[] { ("小 (80%)", 0.8), ("中 (100%)", 1.0), ("大 (125%)", 1.25) })
        {
            var sizeItem = new System.Windows.Controls.MenuItem
            {
                Header = label,
                IsCheckable = true,
                IsChecked = Math.Abs(_hudScale - val) < 0.05
            };
            double targetScale = val;
            sizeItem.Click += (_, _) =>
            {
                _hudScale = targetScale;
                _prefs.Scale = targetScale;
                SavePrefs();
                PushHudScale();
            };
            sizeParent.Items.Add(sizeItem);
        }
        menu.Items.Add(sizeParent);

        var pinItem = new System.Windows.Controls.MenuItem
        {
            Header = "始终置顶",
            IsCheckable = true,
            IsChecked = _isPinned
        };
        pinItem.Click += (_, _) => TogglePin();
        menu.Items.Add(pinItem);

        var pauseItem = new System.Windows.Controls.MenuItem
        {
            Header = "暂停动画（省电）",
            IsCheckable = true,
            IsChecked = _isPaused
        };
        pauseItem.Click += (_, _) =>
        {
            _isPaused = !_isPaused;
            _prefs.Paused = _isPaused;
            SavePrefs();
            PushHudPaused();
        };
        menu.Items.Add(pauseItem);

        var alertItem = new System.Windows.Controls.MenuItem
        {
            Header = $"低额度系统提醒 (≤{_lowThreshold}%)",
            IsCheckable = true,
            IsChecked = _notificationsEnabled
        };
        alertItem.Click += (_, _) =>
        {
            _notificationsEnabled = !_notificationsEnabled;
            _prefs.Alerts = _notificationsEnabled;
            SavePrefs();
        };
        menu.Items.Add(alertItem);

        var thresholdParent = new System.Windows.Controls.MenuItem { Header = $"预警阈值 (≤{_lowThreshold}%)" };
        foreach (int val in new[] { 10, 15, 20 })
        {
            int targetVal = val;
            var tItem = new System.Windows.Controls.MenuItem
            {
                Header = $"{val}%",
                IsCheckable = true,
                IsChecked = _lowThreshold == val
            };
            tItem.Click += (_, _) =>
            {
                _lowThreshold = targetVal;
                _prefs.LowThreshold = targetVal;
                SavePrefs();
                PushLowThreshold();
            };
            thresholdParent.Items.Add(tItem);
        }
        menu.Items.Add(thresholdParent);

        var demoItem = new System.Windows.Controls.MenuItem
        {
            Header = "试看工作动画",
            IsCheckable = true,
            IsChecked = _isDemoWorking
        };
        demoItem.Click += (_, _) =>
        {
            _isDemoWorking = !_isDemoWorking;
            PushDemoWorkingState();
        };
        menu.Items.Add(demoItem);

        var demoWeakItem = new System.Windows.Controls.MenuItem
        {
            Header = "试看虚弱状态",
            IsCheckable = true,
            IsChecked = _isDemoWeak
        };
        demoWeakItem.Click += (_, _) =>
        {
            _isDemoWeak = !_isDemoWeak;
            PushDemoWeakState();
        };
        menu.Items.Add(demoWeakItem);

        var demoDeadItem = new System.Windows.Controls.MenuItem
        {
            Header = "试看死亡状态",
            IsCheckable = true,
            IsChecked = _isDemoDead
        };
        demoDeadItem.Click += (_, _) =>
        {
            _isDemoDead = !_isDemoDead;
            PushDemoDeadState();
        };
        menu.Items.Add(demoDeadItem);

        menu.Items.Add(new Separator());

        var diagItem = new System.Windows.Controls.MenuItem { Header = "复制诊断信息" };
        diagItem.Click += (_, _) => CopyDiagnostics();
        menu.Items.Add(diagItem);

        var closeItem = new System.Windows.Controls.MenuItem { Header = "关闭悬浮窗" };
        closeItem.Click += (_, _) => CloseFromMenu();
        menu.Items.Add(closeItem);

        menu.PlacementTarget = this;
        menu.Placement = System.Windows.Controls.Primitives.PlacementMode.MousePoint;
        menu.IsOpen = true;
    }

    private void TogglePin()
    {
        _isPinned = !_isPinned;
        _prefs.Pinned = _isPinned;
        SavePrefs();
        PushHudState(loading: _isFetching, cooldownSec: 0);
        SyncVisibilityWithForeground();
    }

    private void CloseFromMenu()
    {
        WriteDesiredOpen(false);
        Close();
    }

    private void SyncVisibilityWithForeground()
    {
        if (_isPinned)
        {
            if (!IsVisible) Show();
            Topmost = true;
            return;
        }

        bool shouldShow = IsForegroundAntigravityOrSelf();
        if (shouldShow)
        {
            if (!IsVisible) Show();
            Topmost = true;
        }
        else if (IsVisible)
        {
            Hide();
        }
    }

    private bool IsForegroundAntigravityOrSelf()
    {
        try
        {
            var hwnd = GetForegroundWindow();
            if (hwnd == IntPtr.Zero) return false;
            GetWindowThreadProcessId(hwnd, out uint fgPid);
            if (fgPid == 0) return false;
            if (fgPid == (uint)Environment.ProcessId) return true;

            using var proc = Process.GetProcessById((int)fgPid);
            string procName = proc.ProcessName ?? "";
            string target = (_config.TargetProcessName ?? "Antigravity").Replace(".exe", "", StringComparison.OrdinalIgnoreCase);
            return !string.IsNullOrEmpty(target) &&
                   (procName.Equals(target, StringComparison.OrdinalIgnoreCase) ||
                    procName.Contains(target, StringComparison.OrdinalIgnoreCase));
        }
        catch
        {
            return false;
        }
    }

    private void CheckScheduledRefresh()
    {
        if (!IsVisible || _isFetching) return;
        double targetSec = _activeRunCount > 0 ? _config.WorkingRefreshSec : _config.RefreshSec;
        if (_lastFetchUtc == null || (DateTime.UtcNow - _lastFetchUtc.Value).TotalSeconds >= targetSec)
        {
            _ = TriggerFetchAsync(force: false);
        }
    }

    private async Task PollActivityAsync()
    {
        if (_isPollingActivity) return;
        _isPollingActivity = true;

        try
        {
            string envLs = Environment.GetEnvironmentVariable("ANTIGRAVITY_LS_ADDRESS") ?? "";
            string envCsrf = Environment.GetEnvironmentVariable("ANTIGRAVITY_CSRF_TOKEN") ?? "";
            int count = await CheckActiveTaskCountAsync(envLs, envCsrf, _config.ActivityFilePath);
            UpdatePetState(count);
        }
        finally
        {
            _isPollingActivity = false;
        }
    }

    private static async Task<int> CheckActiveTaskCountAsync(string envLs, string envCsrf, string activityPath)
    {
        var (fileActiveCount, fileLs, fileCsrf) = ReadActivityFileState(activityPath);
        string lsAddr = !string.IsNullOrWhiteSpace(fileLs) ? fileLs : envLs;
        string csrf = !string.IsNullOrWhiteSpace(fileCsrf) ? fileCsrf : envCsrf;

        if (!string.IsNullOrWhiteSpace(lsAddr) && !string.IsNullOrWhiteSpace(csrf))
        {
            int? lsCount = await QueryConversationServiceAsync(lsAddr, csrf);
            if (lsCount.HasValue) return lsCount.Value;
        }
        return fileActiveCount;
    }

    private static async Task<int?> QueryConversationServiceAsync(string lsAddress, string csrfToken)
    {
        try
        {
            using var req = new HttpRequestMessage(
                HttpMethod.Post,
                $"http://{lsAddress}/product.v1.ConversationService/ListConversations");
            req.Headers.TryAddWithoutValidation("Connect-Protocol-Version", "1");
            req.Headers.TryAddWithoutValidation("x-antigravity-csrf-token", csrfToken);
            req.Content = new StringContent("{\"pageSize\":10,\"includeArchived\":false}", Encoding.UTF8, "application/json");

            using var resp = await ActivityHttp.SendAsync(req);
            if (!resp.IsSuccessStatusCode) return null;

            string body = await resp.Content.ReadAsStringAsync();
            using var doc = JsonDocument.Parse(body);
            if (!doc.RootElement.TryGetProperty("conversations", out var convs) || convs.ValueKind != JsonValueKind.Array)
            {
                return null;
            }

            int running = 0;
            foreach (var conv in convs.EnumerateArray())
            {
                if (conv.TryGetProperty("state", out var state) &&
                    state.ValueKind == JsonValueKind.Object &&
                    state.TryGetProperty("runState", out var runState) &&
                    runState.GetString() == "RUN_STATE_RUNNING")
                {
                    running++;
                }
            }
            return running;
        }
        catch
        {
            return null;
        }
    }

    private static (int ActiveCount, string LsAddress, string CsrfToken) ReadActivityFileState(string activityPath)
    {
        try
        {
            if (string.IsNullOrEmpty(activityPath) || !File.Exists(activityPath))
            {
                return (0, "", "");
            }

            string raw = File.ReadAllText(activityPath, Encoding.UTF8);
            using var doc = JsonDocument.Parse(raw);
            var root = doc.RootElement;
            string lsAddr = root.TryGetProperty("lsAddress", out var lsEl) ? (lsEl.GetString() ?? "") : "";
            string csrf = root.TryGetProperty("csrfToken", out var csrfEl) ? (csrfEl.GetString() ?? "") : "";

            int count = 0;
            if (root.TryGetProperty("active", out var activeEl) && activeEl.ValueKind == JsonValueKind.Object)
            {
                double nowMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                foreach (var prop in activeEl.EnumerateObject())
                {
                    if (prop.Value.ValueKind == JsonValueKind.Number && prop.Value.TryGetDouble(out double ts))
                    {
                        if ((nowMs - ts) < 600_000) count++;
                    }
                }
            }
            return (count, lsAddr, csrf);
        }
        catch
        {
            return (0, "", "");
        }
    }

    private void UpdatePetState(int runningCount)
    {
        string prevState = _petState;
        int prevCount = _activeRunCount;
        _activeRunCount = runningCount;
        string nextState = runningCount > 0 ? "working" : "idle";

        if (prevState != nextState || prevCount != runningCount)
        {
            _petState = nextState;
            PushPetState();

            if (prevState == "working" && nextState == "idle")
            {
                if (_isFetching)
                {
                    _pendingTaskEndRefresh = true;
                }
                else if (_lastFetchUtc == null || (DateTime.UtcNow - _lastFetchUtc.Value) >= _taskEndDebounce)
                {
                    _ = TriggerFetchAsync(force: false);
                }
            }
        }
    }

    private async Task TriggerFetchAsync(bool force)
    {
        if (_isFetching) return;
        if (force && _lastFetchUtc.HasValue)
        {
            var elapsed = DateTime.UtcNow - _lastFetchUtc.Value;
            if (elapsed < _minCooldown)
            {
                int remaining = Math.Max(1, (int)Math.Ceiling((_minCooldown - elapsed).TotalSeconds));
                PushHudState(loading: false, cooldownSec: remaining);
                return;
            }
        }

        _isFetching = true;
        PushHudState(loading: true, cooldownSec: 0);

        string? resultJson = await Task.Run(() => RunFetchProcess(_config.NodePath, _config.FetcherPath));

        _isFetching = false;
        _lastFetchUtc = DateTime.UtcNow;
        PushHudState(loading: false, cooldownSec: 0);

        if (!string.IsNullOrEmpty(resultJson))
        {
            PushQuotaJson(resultJson);
        }
        else
        {
            PushQuotaJson("{\"status\":\"error\",\"quotas\":[],\"message\":\"刷新额度超时或进程异常\"}");
        }

        if (_pendingTaskEndRefresh)
        {
            _pendingTaskEndRefresh = false;
            await Task.Delay(1000);
            _ = TriggerFetchAsync(force: false);
        }
    }

    private static string? RunFetchProcess(string nodePath, string fetcherPath)
    {
        try
        {
            var psi = new ProcessStartInfo
            {
                FileName = nodePath,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true,
                StandardOutputEncoding = Encoding.UTF8
            };
            psi.ArgumentList.Add(fetcherPath);
            psi.ArgumentList.Add("--fetch-quota");

            var userProfile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            var curPath = Environment.GetEnvironmentVariable("PATH") ?? "";
            var extra = string.Join(";", new[]
            {
                Path.Combine(userProfile, ".local", "bin"),
                Path.Combine(localAppData, "Programs", "antigravity"),
                Path.Combine(appData, "npm"),
                curPath
            });
            psi.Environment["PATH"] = extra;

            using var proc = Process.Start(psi);
            if (proc == null) return null;

            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15));
            var outTask = proc.StandardOutput.ReadToEndAsync(cts.Token);
            var errTask = proc.StandardError.ReadToEndAsync(cts.Token);
            if (!proc.WaitForExit(15_000))
            {
                try { proc.Kill(entireProcessTree: true); } catch { }
                return null;
            }

            string output = outTask.GetAwaiter().GetResult().Trim();
            _ = errTask;
            return proc.ExitCode == 0 && !string.IsNullOrEmpty(output) ? output : null;
        }
        catch
        {
            return null;
        }
    }

    private void PushHudScale() =>
        EvalJs($"window.__setHudScale && window.__setHudScale({_hudScale.ToString("0.00", CultureInfo.InvariantCulture)});");

    private void PushHudPaused() =>
        EvalJs($"window.__setHudPaused && window.__setHudPaused({(_isPaused ? "true" : "false")});");

    private void PushLowThreshold() =>
        EvalJs($"window.__setLowThreshold && window.__setLowThreshold({_lowThreshold});");

    private void PushHudState(bool loading, int cooldownSec) =>
        EvalJs($"window.__setHudState && window.__setHudState({{pinned:{(_isPinned ? "true" : "false")},loading:{(loading ? "true" : "false")},cooldownSec:{cooldownSec}}});");

    private void PushPetState() =>
        EvalJs($"window.__setPetState && window.__setPetState('{_petState}', {_activeRunCount});");

    private void PushDemoWorkingState() =>
        EvalJs($"window.__setDemoWorking && window.__setDemoWorking({(_isDemoWorking ? "true" : "false")});");

    private void PushDemoWeakState() =>
        EvalJs($"window.__setDemoWeak && window.__setDemoWeak({(_isDemoWeak ? "true" : "false")});");

    private void PushDemoDeadState() =>
        EvalJs($"window.__setDemoDead && window.__setDemoDead({(_isDemoDead ? "true" : "false")});");

    private void PushDragState(bool dragging) =>
        EvalJs($"window.__setPetDragging && window.__setPetDragging({(dragging ? "true" : "false")});");

    private void PushDragVelocity(double vx) =>
        EvalJs($"window.__setPetDragVelocity && window.__setPetDragVelocity({vx.ToString("0.00", CultureInfo.InvariantCulture)});");

    private void PushQuotaJson(string jsonText)
    {
        string b64 = Convert.ToBase64String(Encoding.UTF8.GetBytes(jsonText));
        EvalJs($"window.__applyBase64Quota && window.__applyBase64Quota('{b64}');");
        CheckLowQuotaNotifications(jsonText);
    }

    private void EvalJs(string js)
    {
        if (!_webViewReady || WebView.CoreWebView2 == null) return;
        try
        {
            _ = WebView.CoreWebView2.ExecuteScriptAsync(js);
        }
        catch
        {
            // Ignore transient UI script dispatch issues
        }
    }

    private void CopyDiagnostics()
    {
        try
        {
            string iso = _lastFetchUtc?.ToString("o", CultureInfo.InvariantCulture) ?? "none";
            string report = string.Join(Environment.NewLine, new[]
            {
                "Long-tigravity Diagnostics (Windows)",
                $"PID: {Environment.ProcessId}",
                $"Scale: {_hudScale:0.00}",
                $"LowThreshold: {_lowThreshold}%",
                $"Notifications: {_notificationsEnabled}",
                $"Pinned: {_isPinned}, Paused: {_isPaused}",
                $"PetState: {_petState}, ActiveRuns: {_activeRunCount}",
                $"Fetcher: {_config.FetcherPath}",
                $"ActivityFile: {_config.ActivityFilePath}",
                $"LastFetch: {iso} (status={_lastQuotaStatus})",
                $"Quotas: {_lastQuotaSummary}"
            });
            System.Windows.Clipboard.SetText(report);
            PostSystemNotification("Long-tigravity 诊断信息", "已复制脱敏诊断信息到剪贴板。");
        }
        catch
        {
            // Ignore clipboard errors
        }
    }

    private void CheckLowQuotaNotifications(string jsonText)
    {
        try
        {
            using var doc = JsonDocument.Parse(jsonText);
            var root = doc.RootElement;
            string status = root.TryGetProperty("status", out var st) ? (st.GetString() ?? "error") : "error";
            _lastQuotaStatus = status;
            if (status != "ok") return;
            if (!root.TryGetProperty("quotas", out var quotas) || quotas.ValueKind != JsonValueKind.Array) return;

            var summaryParts = new List<string>();
            double threshold = _lowThreshold;

            foreach (var bucket in quotas.EnumerateArray())
            {
                if (!bucket.TryGetProperty("id", out var idEl)) continue;
                string? id = idEl.GetString();
                if (string.IsNullOrEmpty(id)) continue;

                if (!bucket.TryGetProperty("remainingPercent", out var pctEl) ||
                    pctEl.ValueKind != JsonValueKind.Number ||
                    !pctEl.TryGetDouble(out double pct))
                {
                    continue;
                }

                string pctText = Math.Abs(pct - Math.Round(pct)) < 0.01
                    ? $"{(int)Math.Round(pct)}%"
                    : $"{pct:0.0}%";
                summaryParts.Add($"{id}={pctText}");

                string resetAt = bucket.TryGetProperty("resetAt", out var rstEl) && rstEl.ValueKind == JsonValueKind.String
                    ? (rstEl.GetString() ?? "")
                    : "";
                string alertKey = $"{id}|{resetAt}";
                string group = bucket.TryGetProperty("group", out var grpEl) && grpEl.ValueKind == JsonValueKind.String
                    ? (grpEl.GetString() ?? id)
                    : id;
                string win = bucket.TryGetProperty("window", out var winEl) && winEl.ValueKind == JsonValueKind.String
                    ? (winEl.GetString() ?? "")
                    : "";

                if (_notificationsEnabled)
                {
                    if (_lastBucketPercents.TryGetValue(id, out double prevPct) &&
                        (id == "gemini-5h" || id == "gemini-weekly") &&
                        ((prevPct <= threshold && pct >= 90.0) || (pct - prevPct >= 50.0 && pct >= 80.0)))
                    {
                        string label = string.IsNullOrEmpty(win) ? group : $"{group} {win}";
                        PostSystemNotification("Long-tigravity 额度已恢复", $"{label} 额度已重置恢复至 {pctText}，小宠满血复活！");
                    }

                    if (pct <= threshold)
                    {
                        if (_alertedLowBuckets.Add(alertKey))
                        {
                            PostSystemNotification("Long-tigravity 额度预警", $"{group} {win} 仅剩 {pctText}，请留意额度消耗。");
                        }
                    }
                    else if (pct > threshold + 5.0)
                    {
                        _alertedLowBuckets.RemoveWhere(k => k.StartsWith($"{id}|", StringComparison.Ordinal));
                    }
                }

                _lastBucketPercents[id] = pct;
            }

            if (summaryParts.Count > 0)
            {
                _lastQuotaSummary = string.Join(", ", summaryParts);
            }
        }
        catch
        {
            // Ignore malformed notification payload
        }
    }

    private void PostSystemNotification(string title, string message)
    {
        try
        {
            _notifyIcon ??= new Forms.NotifyIcon
            {
                Icon = Drawing.SystemIcons.Information,
                Text = "Long-tigravity",
                Visible = true
            };
            _notifyIcon.BalloonTipTitle = title;
            _notifyIcon.BalloonTipText = message;
            _notifyIcon.BalloonTipIcon = Forms.ToolTipIcon.Warning;
            _notifyIcon.ShowBalloonTip(5000);
        }
        catch
        {
            // Ignore tray notification failure
        }
    }

    private void WritePidFile()
    {
        if (string.IsNullOrEmpty(_config.PidFilePath)) return;
        try
        {
            var dir = Path.GetDirectoryName(_config.PidFilePath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            File.WriteAllText(_config.PidFilePath, $"{Environment.ProcessId}\n", Encoding.UTF8);
        }
        catch { }
    }

    private void RemovePidFile()
    {
        if (string.IsNullOrEmpty(_config.PidFilePath)) return;
        try
        {
            if (File.Exists(_config.PidFilePath)) File.Delete(_config.PidFilePath);
        }
        catch { }
    }

    private void WriteDesiredOpen(bool desiredOpen)
    {
        if (string.IsNullOrEmpty(_config.StateFilePath)) return;
        try
        {
            var dir = Path.GetDirectoryName(_config.StateFilePath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            var payload = JsonSerializer.Serialize(new
            {
                desiredOpen,
                updatedAt = DateTime.UtcNow.ToString("o")
            });
            File.WriteAllText(_config.StateFilePath, $"{payload}\n", Encoding.UTF8);
        }
        catch { }
    }

    private static HudPrefs LoadPrefs(string prefsPath)
    {
        try
        {
            if (File.Exists(prefsPath))
            {
                var raw = File.ReadAllText(prefsPath, Encoding.UTF8);
                var parsed = JsonSerializer.Deserialize<HudPrefs>(raw, new JsonSerializerOptions
                {
                    PropertyNameCaseInsensitive = true
                });
                if (parsed != null) return parsed;
            }
        }
        catch { }
        return new HudPrefs();
    }

    private void SavePrefs()
    {
        try
        {
            var dir = Path.GetDirectoryName(_prefsPath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            var json = JsonSerializer.Serialize(_prefs, new JsonSerializerOptions { WriteIndented = true });
            File.WriteAllText(_prefsPath, $"{json}\n", Encoding.UTF8);
        }
        catch { }
    }
}
