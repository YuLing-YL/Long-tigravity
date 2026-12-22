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
    private readonly HashSet<string> _alertedBurnBuckets = new(StringComparer.Ordinal);
    private readonly Dictionary<string, double> _lastBucketPercents = new(StringComparer.Ordinal);

    private readonly DispatcherTimer _refreshTimer;
    private readonly DispatcherTimer _activityTimer;
    private readonly DispatcherTimer _foregroundTimer;
    private readonly DispatcherTimer _hoverTimer;
    private readonly DispatcherTimer _dragTimer;

    private Forms.NotifyIcon? _notifyIcon;
    private Forms.ContextMenuStrip? _trayMenu;
    private bool _webViewReady;
    private bool _isPinned;
    private bool _isDemoWorking;
    private bool _isDemoOverdrive;
    private bool _isDemoWeak;
    private bool _isDemoDead;
    private bool _isPaused;
    private bool _notificationsEnabled = true;
    private double _hudScale = 1.0;
    private int _lowThreshold = 15;
    private string _displayMode = "pet";
    private string _localePref = "auto";
    private string _petSkin = "yellow";
    private string _gaugeSlotsJson = "null";
    private DateTime? _lastStateFileWriteUtc;
    private string _lastQuotaStatus = "init";
    private string _lastQuotaSummary = "N/A";
    private string _lastCompactStatusText = "Long-tigravity";

    private bool _isFetching;
    private bool _isPollingActivity;
    private bool _pendingTaskEndRefresh;
    private DateTime? _lastFetchUtc;
    private readonly TimeSpan _minCooldown = TimeSpan.FromSeconds(10);
    private readonly TimeSpan _taskEndDebounce = TimeSpan.FromSeconds(4);

    private string _petState = "idle";
    private int _activeRunCount;
    private string _activeRunSource = "init";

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
        LoadSharedState(initialMigration: true);

        InitializeComponent();

        Width = Math.Round(144.0 * _hudScale);
        Height = Math.Round(172.0 * _hudScale);
        ApplyInitialPosition();

        SourceInitialized += OnSourceInitialized;
        Loaded += OnLoaded;
        Closed += OnClosed;
        Microsoft.Win32.SystemEvents.DisplaySettingsChanged += OnDisplaySettingsChanged;

        _refreshTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(5) };
        _refreshTimer.Tick += (_, _) =>
        {
            CheckStateFileReload();
            CheckScheduledRefresh();
        };

        _activityTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(2) };
        _activityTimer.Tick += (_, _) =>
        {
            if (IsVisible || _displayMode == "tray") _ = PollActivityAsync();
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

    private string EffectiveLocale
    {
        get
        {
            if (_localePref == "zh" || _localePref == "en") return _localePref;
            var name = CultureInfo.CurrentUICulture.Name.ToLowerInvariant();
            return name.StartsWith("zh", StringComparison.Ordinal) ? "zh" : "en";
        }
    }

    private string L(string zh, string en) => EffectiveLocale == "en" ? en : zh;

    private void SyncTrayIconVisibility()
    {
        bool wantTray = _displayMode == "both" || _displayMode == "tray";
        if (wantTray)
        {
            if (_notifyIcon == null)
            {
                _trayMenu = new Forms.ContextMenuStrip();
                _trayMenu.Opening += (_, _) => PopulateTrayMenu(_trayMenu);
                _notifyIcon = new Forms.NotifyIcon
                {
                    Icon = Drawing.SystemIcons.Information,
                    Text = TruncateNotifyText(_lastCompactStatusText),
                    ContextMenuStrip = _trayMenu,
                    Visible = true
                };
            }
            _notifyIcon.Text = TruncateNotifyText(_lastCompactStatusText);
            _notifyIcon.Visible = true;
        }
        else if (_notifyIcon != null)
        {
            _notifyIcon.Visible = false;
        }
    }

    private static string TruncateNotifyText(string text)
    {
        if (string.IsNullOrEmpty(text)) return "Long-tigravity";
        return text.Length > 63 ? text.Substring(0, 63) : text;
    }

    private async void OnLoaded(object sender, RoutedEventArgs e)
    {
        WritePidFile();
        SyncTrayIconVisibility();
        SyncVisibilityWithForeground();

        _refreshTimer.Start();
        _activityTimer.Start();
        _foregroundTimer.Start();
        _hoverTimer.Start();

        await InitializeWebViewAsync();
        _ = TriggerFetchAsync(force: false);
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
        if (_trayMenu != null)
        {
            _trayMenu.Dispose();
            _trayMenu = null;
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
                PushPetSkin();
                PushLocale();
                PushCustomSlots();
                PushHudScale();
                PushHudPaused();
                PushLowThreshold();
                PushHudState(loading: _isFetching, cooldownSec: 0);
                PushDemoWorkingState();
                PushDemoOverdriveState();
                PushDemoWeakState();
                PushDemoDeadState();
                PushPetState();
            };

            if (!string.IsNullOrEmpty(_config.HtmlPath) && File.Exists(_config.HtmlPath))
            {
                // Navigate via file URI to avoid WebView2 NavigateToString's 2 MiB limit (e.g. PNG fallback without ffmpeg)
                var fileUri = new Uri(Path.GetFullPath(_config.HtmlPath)).AbsoluteUri;
                WebView.CoreWebView2.Navigate(fileUri);
            }
            else
            {
                string html = "<html><body style='font-family:Segoe UI,sans-serif;padding:12px;background:rgba(24,24,28,.9);color:#fff;border-radius:12px'>未找到 hud.html，请先运行 npm run build</body></html>";
                WebView.NavigateToString(html);
            }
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
            Header = _isFetching ? L("正在刷新额度…", "Refreshing quota…") : L("手动刷新额度", "Refresh Quota"),
            IsEnabled = !_isFetching
        };
        refreshItem.Click += (_, _) => _ = TriggerFetchAsync(force: true);
        menu.Items.Add(refreshItem);

        // Consolidated Settings submenu
        var settingsParent = new System.Windows.Controls.MenuItem { Header = L("设置", "Settings") };

        var skinParent = new System.Windows.Controls.MenuItem { Header = L("形象", "Appearance") };
        foreach (var (label, skin) in new[]
        {
            (L("黄色奶龙（默认）", "Yellow Nailong (Default)"), "yellow"),
            (L("Gemini 彩色奶龙", "Gemini Rainbow Nailong"), "gemini")
        })
        {
            string targetSkin = skin;
            var sItem = new System.Windows.Controls.MenuItem
            {
                Header = label,
                IsCheckable = true,
                IsChecked = _petSkin == skin
            };
            sItem.Click += (_, _) => SetPetSkin(targetSkin);
            skinParent.Items.Add(sItem);
        }
        settingsParent.Items.Add(skinParent);

        var modeParent = new System.Windows.Controls.MenuItem { Header = L("显示模式", "Display Mode") };
        foreach (var (label, mode) in new[]
        {
            (L("桌宠悬浮", "Floating Pet"), "pet"),
            (L("桌宠 + 托盘", "Pet + Tray"), "both"),
            (L("仅托盘精简", "Tray Only"), "tray")
        })
        {
            string targetMode = mode;
            var mItem = new System.Windows.Controls.MenuItem
            {
                Header = label,
                IsCheckable = true,
                IsChecked = _displayMode == mode
            };
            mItem.Click += (_, _) => SetDisplayMode(targetMode);
            modeParent.Items.Add(mItem);
        }
        settingsParent.Items.Add(modeParent);

        var sizeParent = new System.Windows.Controls.MenuItem { Header = L("悬浮窗大小", "HUD Size") };
        foreach (var (label, val) in new[]
        {
            (L("小 (80%)", "Small (80%)"), 0.8),
            (L("中 (100%)", "Medium (100%)"), 1.0),
            (L("大 (125%)", "Large (125%)"), 1.25)
        })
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
        settingsParent.Items.Add(sizeParent);

        var pinItem = new System.Windows.Controls.MenuItem
        {
            Header = L("始终置顶", "Always on Top"),
            IsCheckable = true,
            IsChecked = _isPinned
        };
        pinItem.Click += (_, _) => TogglePin();
        settingsParent.Items.Add(pinItem);

        var pauseItem = new System.Windows.Controls.MenuItem
        {
            Header = L("暂停动画（省电）", "Pause Animations (Low Power)"),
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
        settingsParent.Items.Add(pauseItem);

        settingsParent.Items.Add(new Separator());

        var alertItem = new System.Windows.Controls.MenuItem
        {
            Header = L($"低额度与消耗预警 (≤{_lowThreshold}%)", $"Low & Burn-Rate Alerts (≤{_lowThreshold}%)"),
            IsCheckable = true,
            IsChecked = _notificationsEnabled
        };
        alertItem.Click += (_, _) =>
        {
            _notificationsEnabled = !_notificationsEnabled;
            _prefs.Alerts = _notificationsEnabled;
            SavePrefs();
        };
        settingsParent.Items.Add(alertItem);

        var thresholdParent = new System.Windows.Controls.MenuItem
        {
            Header = L($"预警阈值 (≤{_lowThreshold}%)", $"Alert Threshold (≤{_lowThreshold}%)")
        };
        foreach (int val in new[] { 10, 15, 20 })
        {
            int targetVal = val;
            var tItem = new System.Windows.Controls.MenuItem
            {
                Header = $"{val}%",
                IsCheckable = true,
                IsChecked = _lowThreshold == val
            };
            tItem.Click += (_, _) => SetLowThreshold(targetVal);
            thresholdParent.Items.Add(tItem);
        }
        settingsParent.Items.Add(thresholdParent);

        var langParent = new System.Windows.Controls.MenuItem { Header = L("语言 / Language", "Language") };
        foreach (var (label, code) in new[] { (L("跟随系统 (Auto)", "Auto"), "auto"), ("中文", "zh"), ("English", "en") })
        {
            string targetCode = code;
            var lItem = new System.Windows.Controls.MenuItem
            {
                Header = label,
                IsCheckable = true,
                IsChecked = _localePref == code
            };
            lItem.Click += (_, _) => SetLocalePref(targetCode);
            langParent.Items.Add(lItem);
        }
        settingsParent.Items.Add(langParent);

        settingsParent.Items.Add(new Separator());

        var previewParent = new System.Windows.Controls.MenuItem { Header = L("试看动画", "Preview Animations") };

        var demoItem = new System.Windows.Controls.MenuItem
        {
            Header = L("试看工作动画", "Preview Working Animation"),
            IsCheckable = true,
            IsChecked = _isDemoWorking
        };
        demoItem.Click += (_, _) =>
        {
            _isDemoWorking = !_isDemoWorking;
            PushDemoWorkingState();
        };
        previewParent.Items.Add(demoItem);

        var demoOverdriveItem = new System.Windows.Controls.MenuItem
        {
            Header = L("试看努力打工 (≥2任务)", "Preview Overdrive (≥2 Tasks)"),
            IsCheckable = true,
            IsChecked = _isDemoOverdrive
        };
        demoOverdriveItem.Click += (_, _) =>
        {
            _isDemoOverdrive = !_isDemoOverdrive;
            PushDemoOverdriveState();
        };
        previewParent.Items.Add(demoOverdriveItem);

        var demoWeakItem = new System.Windows.Controls.MenuItem
        {
            Header = L("试看虚弱状态", "Preview Weak State"),
            IsCheckable = true,
            IsChecked = _isDemoWeak
        };
        demoWeakItem.Click += (_, _) =>
        {
            _isDemoWeak = !_isDemoWeak;
            PushDemoWeakState();
        };
        previewParent.Items.Add(demoWeakItem);

        var demoDeadItem = new System.Windows.Controls.MenuItem
        {
            Header = L("试看死亡状态", "Preview Exhausted State"),
            IsCheckable = true,
            IsChecked = _isDemoDead
        };
        demoDeadItem.Click += (_, _) =>
        {
            _isDemoDead = !_isDemoDead;
            PushDemoDeadState();
        };
        previewParent.Items.Add(demoDeadItem);

        settingsParent.Items.Add(previewParent);
        menu.Items.Add(settingsParent);

        menu.Items.Add(new Separator());

        var diagItem = new System.Windows.Controls.MenuItem { Header = L("复制诊断信息", "Copy Diagnostics") };
        diagItem.Click += (_, _) => CopyDiagnostics();
        menu.Items.Add(diagItem);

        var restartItem = new System.Windows.Controls.MenuItem { Header = L("重启悬浮窗", "Restart HUD") };
        restartItem.Click += (_, _) => RestartFromMenu();
        menu.Items.Add(restartItem);

        var closeItem = new System.Windows.Controls.MenuItem { Header = L("关闭悬浮窗", "Quit HUD") };
        closeItem.Click += (_, _) => CloseFromMenu();
        menu.Items.Add(closeItem);

        menu.PlacementTarget = this;
        menu.Placement = System.Windows.Controls.Primitives.PlacementMode.MousePoint;
        menu.IsOpen = true;
    }

    private void PopulateTrayMenu(Forms.ContextMenuStrip menu)
    {
        menu.Items.Clear();

        var refreshItem = new Forms.ToolStripMenuItem(_isFetching ? L("正在刷新额度…", "Refreshing quota…") : L("手动刷新额度", "Refresh Quota"))
        {
            Enabled = !_isFetching
        };
        refreshItem.Click += (_, _) => Dispatcher.BeginInvoke(() => _ = TriggerFetchAsync(force: true));
        menu.Items.Add(refreshItem);

        var settingsItem = new Forms.ToolStripMenuItem(L("设置", "Settings"));

        var skinItem = new Forms.ToolStripMenuItem(L("形象", "Appearance"));
        foreach (var (label, skin) in new[]
        {
            (L("黄色奶龙（默认）", "Yellow Nailong (Default)"), "yellow"),
            (L("Gemini 彩色奶龙", "Gemini Rainbow Nailong"), "gemini")
        })
        {
            string targetSkin = skin;
            var sub = new Forms.ToolStripMenuItem(label) { Checked = _petSkin == skin };
            sub.Click += (_, _) => Dispatcher.BeginInvoke(() => SetPetSkin(targetSkin));
            skinItem.DropDownItems.Add(sub);
        }
        settingsItem.DropDownItems.Add(skinItem);

        var modeItem = new Forms.ToolStripMenuItem(L("显示模式", "Display Mode"));
        foreach (var (label, mode) in new[]
        {
            (L("桌宠悬浮", "Floating Pet"), "pet"),
            (L("桌宠 + 托盘", "Pet + Tray"), "both"),
            (L("仅托盘精简", "Tray Only"), "tray")
        })
        {
            string targetMode = mode;
            var sub = new Forms.ToolStripMenuItem(label) { Checked = _displayMode == mode };
            sub.Click += (_, _) => Dispatcher.BeginInvoke(() => SetDisplayMode(targetMode));
            modeItem.DropDownItems.Add(sub);
        }
        settingsItem.DropDownItems.Add(modeItem);

        var thresholdItem = new Forms.ToolStripMenuItem(L($"预警阈值 (≤{_lowThreshold}%)", $"Alert Threshold (≤{_lowThreshold}%)"));
        foreach (int val in new[] { 10, 15, 20 })
        {
            int targetVal = val;
            var sub = new Forms.ToolStripMenuItem($"{val}%") { Checked = _lowThreshold == val };
            sub.Click += (_, _) => Dispatcher.BeginInvoke(() => SetLowThreshold(targetVal));
            thresholdItem.DropDownItems.Add(sub);
        }
        settingsItem.DropDownItems.Add(thresholdItem);

        var langItem = new Forms.ToolStripMenuItem(L("语言 / Language", "Language"));
        foreach (var (label, code) in new[] { (L("跟随系统 (Auto)", "Auto"), "auto"), ("中文", "zh"), ("English", "en") })
        {
            string targetCode = code;
            var sub = new Forms.ToolStripMenuItem(label) { Checked = _localePref == code };
            sub.Click += (_, _) => Dispatcher.BeginInvoke(() => SetLocalePref(targetCode));
            langItem.DropDownItems.Add(sub);
        }
        settingsItem.DropDownItems.Add(langItem);

        var pauseItem = new Forms.ToolStripMenuItem(L("暂停动画（省电）", "Pause Animations (Low Power)")) { Checked = _isPaused };
        pauseItem.Click += (_, _) => Dispatcher.BeginInvoke(() =>
        {
            _isPaused = !_isPaused;
            _prefs.Paused = _isPaused;
            SavePrefs();
            PushHudPaused();
        });
        settingsItem.DropDownItems.Add(pauseItem);

        var alertItem = new Forms.ToolStripMenuItem(L($"低额度与消耗预警 (≤{_lowThreshold}%)", $"Low & Burn-Rate Alerts (≤{_lowThreshold}%)"))
        {
            Checked = _notificationsEnabled
        };
        alertItem.Click += (_, _) => Dispatcher.BeginInvoke(() =>
        {
            _notificationsEnabled = !_notificationsEnabled;
            _prefs.Alerts = _notificationsEnabled;
            SavePrefs();
        });
        settingsItem.DropDownItems.Add(alertItem);

        menu.Items.Add(settingsItem);
        menu.Items.Add(new Forms.ToolStripSeparator());

        var diagItem = new Forms.ToolStripMenuItem(L("复制诊断信息", "Copy Diagnostics"));
        diagItem.Click += (_, _) => Dispatcher.BeginInvoke(CopyDiagnostics);
        menu.Items.Add(diagItem);

        var restartItem = new Forms.ToolStripMenuItem(L("重启悬浮窗", "Restart HUD"));
        restartItem.Click += (_, _) => Dispatcher.BeginInvoke(RestartFromMenu);
        menu.Items.Add(restartItem);

        var closeItem = new Forms.ToolStripMenuItem(L("关闭悬浮窗", "Quit HUD"));
        closeItem.Click += (_, _) => Dispatcher.BeginInvoke(CloseFromMenu);
        menu.Items.Add(closeItem);
    }

    private void SetPetSkin(string skin)
    {
        if (skin != "yellow" && skin != "gemini") return;
        _petSkin = skin;
        MergeSharedState(new Dictionary<string, object?> { ["petSkin"] = skin });
        PushPetSkin();
    }

    private void SetDisplayMode(string mode)
    {
        if (mode != "pet" && mode != "both" && mode != "tray") return;
        _displayMode = mode;
        MergeSharedState(new Dictionary<string, object?> { ["displayMode"] = mode });
        SyncTrayIconVisibility();
        SyncVisibilityWithForeground();
    }

    private void SetLowThreshold(int val)
    {
        if (val != 10 && val != 15 && val != 20) return;
        _lowThreshold = val;
        _prefs.LowThreshold = val;
        SavePrefs();
        MergeSharedState(new Dictionary<string, object?> { ["lowThreshold"] = val });
        PushLowThreshold();
    }

    private void SetLocalePref(string code)
    {
        if (code != "auto" && code != "zh" && code != "en") return;
        _localePref = code;
        MergeSharedState(new Dictionary<string, object?> { ["locale"] = code });
        PushLocale();
    }

    private void TogglePin()
    {
        _isPinned = !_isPinned;
        _prefs.Pinned = _isPinned;
        SavePrefs();
        PushHudState(loading: _isFetching, cooldownSec: 0);
        SyncVisibilityWithForeground();
    }

    private void RestartFromMenu()
    {
        WriteDesiredOpen(true);
        RemovePidFile();
        try
        {
            string? exePath = Environment.ProcessPath;
            if (!string.IsNullOrEmpty(exePath))
            {
                var psi = new ProcessStartInfo
                {
                    FileName = exePath,
                    UseShellExecute = false,
                    CreateNoWindow = true
                };
                var args = Environment.GetCommandLineArgs();
                for (int i = 1; i < args.Length; i++)
                {
                    psi.ArgumentList.Add(args[i]);
                }
                Process.Start(psi);
            }
        }
        catch
        {
            // Ignore relaunch errors and still close cleanly
        }
        Close();
    }

    private void CloseFromMenu()
    {
        WriteDesiredOpen(false);
        Close();
    }

    private void SyncVisibilityWithForeground()
    {
        if (_displayMode == "tray")
        {
            if (IsVisible) Hide();
            return;
        }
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
        if (_isFetching) return;
        double targetSec;
        if (_displayMode == "tray")
        {
            if (_isPaused) return;
            targetSec = _activeRunCount > 0 ? _config.WorkingRefreshSec : _config.RefreshSec;
        }
        else if (IsVisible)
        {
            targetSec = _activeRunCount > 0 ? _config.WorkingRefreshSec : _config.RefreshSec;
        }
        else
        {
            if (_isPaused) return;
            targetSec = _config.BgRefreshSec;
        }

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
            var (count, source) = await CheckActiveTaskCountAsync(envLs, envCsrf, _config.ActivityFilePath);
            _activeRunSource = source;
            UpdatePetState(count);
        }
        finally
        {
            _isPollingActivity = false;
        }
    }

    private static async Task<(int Count, string Source)> CheckActiveTaskCountAsync(string envLs, string envCsrf, string activityPath)
    {
        var (fileActiveCount, fileLs, fileCsrf) = ReadActivityFileState(activityPath);
        string lsAddr = !string.IsNullOrWhiteSpace(fileLs) ? fileLs : envLs;
        string csrf = !string.IsNullOrWhiteSpace(fileCsrf) ? fileCsrf : envCsrf;

        if (!string.IsNullOrWhiteSpace(lsAddr) && !string.IsNullOrWhiteSpace(csrf))
        {
            int? lsCount = await QueryConversationServiceAsync(lsAddr, csrf);
            if (lsCount.HasValue) return (lsCount.Value, "ls");
        }
        return (fileActiveCount, "activity-file");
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
            req.Content = new StringContent("{\"pageSize\":50,\"includeArchived\":false}", Encoding.UTF8, "application/json");

            using var resp = await ActivityHttp.SendAsync(req);
            if (!resp.IsSuccessStatusCode) return null;

            string body = await resp.Content.ReadAsStringAsync();
            using var doc = JsonDocument.Parse(body);
            if (!doc.RootElement.TryGetProperty("conversations", out var convs) || convs.ValueKind != JsonValueKind.Array)
            {
                return null;
            }

            var nowUtc = DateTimeOffset.UtcNow;
            var runningRoots = new HashSet<string>(StringComparer.Ordinal);
            int fallbackIdx = 0;
            foreach (var conv in convs.EnumerateArray())
            {
                if (!conv.TryGetProperty("state", out var state) ||
                    state.ValueKind != JsonValueKind.Object ||
                    !state.TryGetProperty("runState", out var runState) ||
                    runState.GetString() != "RUN_STATE_RUNNING")
                {
                    continue;
                }

                if (state.TryGetProperty("updateTime", out var updEl) &&
                    updEl.ValueKind == JsonValueKind.String &&
                    DateTimeOffset.TryParse(updEl.GetString(), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var updUtc) &&
                    (nowUtc - updUtc).TotalSeconds > 300)
                {
                    continue;
                }

                string? rootId = null;
                if (conv.TryGetProperty("metadata", out var meta) &&
                    meta.ValueKind == JsonValueKind.Object &&
                    meta.TryGetProperty("rootConversationId", out var rootEl) &&
                    rootEl.ValueKind == JsonValueKind.String)
                {
                    rootId = rootEl.GetString();
                }
                if (string.IsNullOrEmpty(rootId) &&
                    conv.TryGetProperty("id", out var idEl) &&
                    idEl.ValueKind == JsonValueKind.String)
                {
                    rootId = idEl.GetString();
                }
                runningRoots.Add(string.IsNullOrEmpty(rootId) ? $"anon-{fallbackIdx++}" : rootId);
            }
            return runningRoots.Count;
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
                        if ((nowMs - ts) < 120_000 && (nowMs - ts) >= -60_000) count++;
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

        string? resultJson = await Task.Run(() => RunFetchProcess(_config.NodePath, _config.FetcherPath, force));

        _isFetching = false;
        _lastFetchUtc = DateTime.UtcNow;
        PushHudState(loading: false, cooldownSec: 0);

        if (!string.IsNullOrEmpty(resultJson))
        {
            PushQuotaJson(resultJson);
        }
        else
        {
            string failMsg = L("刷新额度超时或进程异常", "Quota refresh timed out or failed");
            PushQuotaJson($"{{\"status\":\"error\",\"quotas\":[],\"message\":\"{failMsg}\"}}");
        }

        if (_pendingTaskEndRefresh)
        {
            _pendingTaskEndRefresh = false;
            await Task.Delay(1000);
            _ = TriggerFetchAsync(force: false);
        }
    }

    private static string? RunFetchProcess(string nodePath, string fetcherPath, bool force)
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
            if (force) psi.ArgumentList.Add("--force");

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

    private void PushPetSkin() =>
        EvalJs($"window.__setPetSkin && window.__setPetSkin('{_petSkin}');");

    private void PushLocale() =>
        EvalJs($"window.__setLocale && window.__setLocale('{EffectiveLocale}');");

    private void PushCustomSlots() =>
        EvalJs($"window.__setCustomSlots && window.__setCustomSlots({_gaugeSlotsJson});");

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

    private void PushDemoOverdriveState() =>
        EvalJs($"window.__setDemoOverdrive && window.__setDemoOverdrive({(_isDemoOverdrive ? "true" : "false")});");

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
                $"DisplayMode: {_displayMode}, PetSkin: {_petSkin}, Locale: {_localePref} (effective={EffectiveLocale})",
                $"Scale: {_hudScale:0.00}",
                $"LowThreshold: {_lowThreshold}%",
                $"Notifications: {_notificationsEnabled}",
                $"Pinned: {_isPinned}, Paused: {_isPaused}",
                $"PetState: {_petState}, ActiveRuns: {_activeRunCount} (source={_activeRunSource})",
                $"Fetcher: {_config.FetcherPath}",
                $"ActivityFile: {_config.ActivityFilePath}",
                $"StateFile: {_config.StateFilePath}",
                $"LastFetch: {iso} (status={_lastQuotaStatus})",
                $"Quotas: {_lastQuotaSummary}"
            });
            System.Windows.Clipboard.SetText(report);
            PostSystemNotification(
                L("Long-tigravity 诊断信息", "Long-tigravity Diagnostics"),
                L("已复制脱敏诊断信息到剪贴板。", "Copied redacted diagnostics to clipboard.")
            );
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

            JsonElement? trendBucketsEl = null;
            if (root.TryGetProperty("history", out var histEl) &&
                histEl.ValueKind == JsonValueKind.Object &&
                histEl.TryGetProperty("buckets", out var bEl) &&
                bEl.ValueKind == JsonValueKind.Object)
            {
                trendBucketsEl = bEl;
            }

            var summaryParts = new List<string>();
            double threshold = _lowThreshold;
            double? g5hPct = null;
            double? c5hPct = null;
            bool hasLowAlert = false;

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

                if (pct <= threshold) hasLowAlert = true;
                if (id == "gemini-5h") g5hPct = pct;
                else if (id == "3p-5h") c5hPct = pct;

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
                string label = string.IsNullOrEmpty(win) ? group : $"{group} {win}";

                if (_notificationsEnabled)
                {
                    if (_lastBucketPercents.TryGetValue(id, out double prevPct) &&
                        (id == "gemini-5h" || id == "gemini-weekly") &&
                        ((prevPct <= threshold && pct >= 90.0) || (pct - prevPct >= 50.0 && pct >= 80.0)))
                    {
                        _alertedBurnBuckets.RemoveWhere(k => k.StartsWith($"{id}|", StringComparison.Ordinal));
                        PostSystemNotification(
                            L("Long-tigravity 额度已恢复", "Long-tigravity Quota Restored"),
                            L($"{label} 额度已重置恢复至 {pctText}，小宠满血复活！", $"{label} reset to {pctText}. Ready to go!")
                        );
                    }

                    if (pct <= threshold)
                    {
                        if (_alertedLowBuckets.Add(alertKey))
                        {
                            PostSystemNotification(
                                L("Long-tigravity 额度预警", "Long-tigravity Low Quota"),
                                L($"{label} 仅剩 {pctText}，请留意额度消耗。", $"{label} is down to {pctText}.")
                            );
                        }
                    }
                    else
                    {
                        if (pct > threshold + 5.0)
                        {
                            _alertedLowBuckets.RemoveWhere(k => k.StartsWith($"{id}|", StringComparison.Ordinal));
                        }
                        if (trendBucketsEl.HasValue &&
                            trendBucketsEl.Value.TryGetProperty(id, out var trEl) &&
                            trEl.ValueKind == JsonValueKind.Object &&
                            trEl.TryGetProperty("willExhaustBeforeReset", out var weEl) &&
                            (weEl.ValueKind == JsonValueKind.True || weEl.ValueKind == JsonValueKind.False))
                        {
                            bool willExhaust = weEl.GetBoolean();
                            double etaMin = trEl.TryGetProperty("etaMinutes", out var etaEl) && etaEl.ValueKind == JsonValueKind.Number
                                ? etaEl.GetDouble()
                                : 999.0;
                            if (willExhaust && etaMin > 0 && etaMin <= 30.0)
                            {
                                if (_alertedBurnBuckets.Add(alertKey))
                                {
                                    int roundedEta = Math.Max(1, (int)Math.Round(etaMin));
                                    PostSystemNotification(
                                        L("Long-tigravity 消耗过快预警", "Long-tigravity Fast Burn Alert"),
                                        L(
                                            $"{label} 按当前速度约 {roundedEta} 分钟后耗尽（当前 {pctText}），建议控制用量或切换模型。",
                                            $"{label} may exhaust in ~{roundedEta}m at current rate ({pctText} left)."
                                        )
                                    );
                                }
                            }
                            else if (!willExhaust || etaMin > 45.0)
                            {
                                _alertedBurnBuckets.RemoveWhere(k => k.StartsWith($"{id}|", StringComparison.Ordinal));
                            }
                        }
                    }
                }

                _lastBucketPercents[id] = pct;
            }

            if (summaryParts.Count > 0)
            {
                _lastQuotaSummary = string.Join(", ", summaryParts);
            }

            var compactParts = new List<string>();
            if (g5hPct.HasValue) compactParts.Add($"G{(int)Math.Round(g5hPct.Value)}%");
            if (c5hPct.HasValue) compactParts.Add($"C{(int)Math.Round(c5hPct.Value)}%");
            string prefix = hasLowAlert ? "! " : "";
            _lastCompactStatusText = compactParts.Count > 0
                ? $"LT {prefix}{string.Join(" ", compactParts)}"
                : "Long-tigravity";
            if (_notifyIcon != null)
            {
                _notifyIcon.Text = TruncateNotifyText(_lastCompactStatusText);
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
            if (File.Exists(_config.PidFilePath))
            {
                string raw = File.ReadAllText(_config.PidFilePath, Encoding.UTF8).Trim();
                if (!string.IsNullOrEmpty(raw) && raw != Environment.ProcessId.ToString(CultureInfo.InvariantCulture))
                {
                    return;
                }
                File.Delete(_config.PidFilePath);
            }
        }
        catch { }
    }

    private void WriteDesiredOpen(bool desiredOpen)
    {
        MergeSharedState(new Dictionary<string, object?> { ["desiredOpen"] = desiredOpen });
    }

    private Dictionary<string, JsonElement> ReadSharedStateDict()
    {
        var result = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        if (string.IsNullOrEmpty(_config.StateFilePath) || !File.Exists(_config.StateFilePath)) return result;
        try
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(_config.StateFilePath, Encoding.UTF8));
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return result;
            foreach (var prop in doc.RootElement.EnumerateObject())
            {
                result[prop.Name] = prop.Value.Clone();
            }
        }
        catch { }
        return result;
    }

    private void MergeSharedState(Dictionary<string, object?> patch)
    {
        if (string.IsNullOrEmpty(_config.StateFilePath)) return;
        try
        {
            var dir = Path.GetDirectoryName(_config.StateFilePath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);

            var merged = new Dictionary<string, object?>(StringComparer.Ordinal);
            foreach (var kv in ReadSharedStateDict())
            {
                merged[kv.Key] = kv.Value;
            }
            foreach (var kv in patch)
            {
                merged[kv.Key] = kv.Value;
            }
            merged["updatedAt"] = DateTime.UtcNow.ToString("o");

            string json = JsonSerializer.Serialize(merged, new JsonSerializerOptions { WriteIndented = true });
            string tmp = $"{_config.StateFilePath}.{Environment.ProcessId}.tmp";
            File.WriteAllText(tmp, $"{json}\n", Encoding.UTF8);
            File.Move(tmp, _config.StateFilePath, overwrite: true);
            _lastStateFileWriteUtc = File.GetLastWriteTimeUtc(_config.StateFilePath);
        }
        catch { }
    }

    private void LoadSharedState(bool initialMigration)
    {
        var dict = ReadSharedStateDict();
        var migrationPatch = new Dictionary<string, object?>();

        if (dict.TryGetValue("lowThreshold", out var ltEl) && ltEl.ValueKind == JsonValueKind.Number && ltEl.TryGetInt32(out int t) && (t == 10 || t == 15 || t == 20))
        {
            _lowThreshold = t;
        }
        else if (initialMigration)
        {
            migrationPatch["lowThreshold"] = _lowThreshold;
        }

        if (dict.TryGetValue("displayMode", out var dmEl) && dmEl.ValueKind == JsonValueKind.String)
        {
            string mode = dmEl.GetString() ?? "pet";
            if (mode == "pet" || mode == "both" || mode == "tray") _displayMode = mode;
        }
        else if (initialMigration)
        {
            migrationPatch["displayMode"] = _displayMode;
        }

        if (dict.TryGetValue("locale", out var locEl) && locEl.ValueKind == JsonValueKind.String)
        {
            string loc = locEl.GetString() ?? "auto";
            if (loc == "auto" || loc == "zh" || loc == "en") _localePref = loc;
        }
        else if (initialMigration)
        {
            migrationPatch["locale"] = _localePref;
        }

        if (dict.TryGetValue("petSkin", out var skinEl) && skinEl.ValueKind == JsonValueKind.String)
        {
            string skin = skinEl.GetString() ?? "yellow";
            if (skin == "yellow" || skin == "gemini") _petSkin = skin;
        }
        else if (initialMigration)
        {
            migrationPatch["petSkin"] = _petSkin;
        }

        if (dict.TryGetValue("gaugeSlots", out var gsEl) && gsEl.ValueKind == JsonValueKind.Array && gsEl.GetArrayLength() == 4)
        {
            _gaugeSlotsJson = gsEl.GetRawText();
        }
        else
        {
            _gaugeSlotsJson = "null";
        }

        if (migrationPatch.Count > 0)
        {
            MergeSharedState(migrationPatch);
        }
        else if (!string.IsNullOrEmpty(_config.StateFilePath) && File.Exists(_config.StateFilePath))
        {
            _lastStateFileWriteUtc = File.GetLastWriteTimeUtc(_config.StateFilePath);
        }
    }

    private void CheckStateFileReload()
    {
        if (string.IsNullOrEmpty(_config.StateFilePath) || !File.Exists(_config.StateFilePath)) return;
        DateTime mtime;
        try { mtime = File.GetLastWriteTimeUtc(_config.StateFilePath); }
        catch { return; }
        if (_lastStateFileWriteUtc.HasValue && Math.Abs((mtime - _lastStateFileWriteUtc.Value).TotalMilliseconds) < 50) return;
        _lastStateFileWriteUtc = mtime;

        int prevThreshold = _lowThreshold;
        string prevMode = _displayMode;
        string prevLocale = EffectiveLocale;
        string prevSkin = _petSkin;
        string prevSlots = _gaugeSlotsJson;

        LoadSharedState(initialMigration: false);

        if (prevThreshold != _lowThreshold)
        {
            _prefs.LowThreshold = _lowThreshold;
            SavePrefs();
            PushLowThreshold();
        }
        if (prevLocale != EffectiveLocale) PushLocale();
        if (prevSkin != _petSkin) PushPetSkin();
        if (prevSlots != _gaugeSlotsJson) PushCustomSlots();
        if (prevMode != _displayMode)
        {
            SyncTrayIconVisibility();
            SyncVisibilityWithForeground();
        }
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
