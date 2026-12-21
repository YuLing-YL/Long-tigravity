using System;
using System.Globalization;
using System.IO;
using System.Windows;

namespace LongTigravity.Hud;

public sealed class HudConfig
{
    public string HtmlPath { get; set; } = "";
    public string FetcherPath { get; set; } = "";
    public string NodePath { get; set; } = "node.exe";
    public string PidFilePath { get; set; } = "";
    public string ActivityFilePath { get; set; } = "";
    public string StateFilePath { get; set; } = "";
    public double RefreshSec { get; set; } = 300;
    public double WorkingRefreshSec { get; set; } = 30;
    public double BgRefreshSec { get; set; } = 900;
    public string TargetBundleId { get; set; } = "com.google.antigravity";
    public string TargetProcessName { get; set; } = "Antigravity";

    public static HudConfig Parse(string[] args)
    {
        var userProfile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        var defaultDataDir = Path.Combine(userProfile, ".gemini", "antigravity", "plugin_data", "long-tigravity");

        var cfg = new HudConfig
        {
            ActivityFilePath = Path.Combine(defaultDataDir, "activity.json"),
            StateFilePath = Path.Combine(defaultDataDir, "hud-state.json"),
        };

        for (int i = 0; i < args.Length; i++)
        {
            string arg = args[i];
            string? next = (i + 1 < args.Length) ? args[i + 1] : null;
            switch (arg)
            {
                case "--html":
                    if (next != null) { cfg.HtmlPath = next; i++; }
                    break;
                case "--fetcher":
                    if (next != null) { cfg.FetcherPath = next; i++; }
                    break;
                case "--node":
                    if (next != null) { cfg.NodePath = next; i++; }
                    break;
                case "--pid-file":
                    if (next != null) { cfg.PidFilePath = next; i++; }
                    break;
                case "--activity-file":
                    if (next != null) { cfg.ActivityFilePath = next; i++; }
                    break;
                case "--state-file":
                    if (next != null) { cfg.StateFilePath = next; i++; }
                    break;
                case "--refresh-sec":
                    if (next != null && double.TryParse(next, NumberStyles.Float, CultureInfo.InvariantCulture, out double refresh) && refresh >= 30)
                    {
                        cfg.RefreshSec = refresh;
                        i++;
                    }
                    break;
                case "--working-refresh-sec":
                    if (next != null && double.TryParse(next, NumberStyles.Float, CultureInfo.InvariantCulture, out double workRefresh) && workRefresh >= 10)
                    {
                        cfg.WorkingRefreshSec = workRefresh;
                        i++;
                    }
                    break;
                case "--bg-refresh-sec":
                    if (next != null && double.TryParse(next, NumberStyles.Float, CultureInfo.InvariantCulture, out double bgRefresh) && bgRefresh >= 60)
                    {
                        cfg.BgRefreshSec = bgRefresh;
                        i++;
                    }
                    break;
                case "--target-bundle-id":
                    if (next != null) { cfg.TargetBundleId = next; i++; }
                    break;
                case "--target-process-name":
                    if (next != null && !string.IsNullOrWhiteSpace(next)) { cfg.TargetProcessName = next.Trim(); i++; }
                    break;
            }
        }

        return cfg;
    }
}

public partial class App : System.Windows.Application
{
    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);
        var config = HudConfig.Parse(e.Args);
        var window = new MainWindow(config);
        MainWindow = window;
        window.Show();
    }
}
