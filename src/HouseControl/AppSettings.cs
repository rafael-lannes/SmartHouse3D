using System.Drawing;
using System.Globalization;
using System.Text;
using System.Text.Json.Nodes;
using HouseControl.Core;

namespace HouseControl;

/// <summary>
/// The shell's own preferences (<c>app-settings.json</c> next to the plan): the island, the desktop
/// widget, the keyboard shortcut. Which plan is active lives in the plan store's settings.json.
/// </summary>
internal sealed class AppSettings
{
    private readonly string _path;

    public bool IslandEnabled { get; set; } = true;
    /// <summary>"tab" (a small black tab with what is on) or "slim" (a thin line until the pointer comes).</summary>
    public string IslandRest { get; set; } = "tab";
    /// <summary>How long the pointer rests on the island before it opens, in milliseconds.</summary>
    public int IslandDelay { get; set; } = 220;
    /// <summary>Peek out when something changes elsewhere.</summary>
    public bool IslandPeek { get; set; } = true;
    /// <summary>Step aside while a full-screen app, a game or a presentation is in front.</summary>
    public bool IslandHideInFullscreen { get; set; } = true;
    /// <summary>"compact" (as wide as what it shows), "medium" or "wide" (the width of a MacBook's notch).</summary>
    public string IslandWidth { get; set; } = "compact";
    /// <summary>"left", "center", or "right" along the top edge of the display.</summary>
    public string IslandAlign { get; set; } = "center";
    /// <summary>How opaque the tab's black is at rest and while peeking, in percent (20…100).</summary>
    public int IslandOpacity { get; set; } = 80;
    /// <summary>The display's device name ("\\.\DISPLAY2"); empty for the primary display.</summary>
    public string IslandDisplay { get; set; } = "";

    public bool WidgetEnabled { get; set; }
    public bool WidgetLocked { get; set; }
    /// <summary>"top-left", "top-center", "top-right", or "center".</summary>
    public string WidgetAlign { get; set; } = "top-right";
    public Point? WidgetPosition { get; set; }

    public bool HotkeyEnabled { get; set; } = true;
    /// <summary>MOD_ALT = 1, MOD_CONTROL = 2, MOD_SHIFT = 4, MOD_WIN = 8.</summary>
    public int HotkeyModifiers { get; set; } = 2 | 1;
    /// <summary>A virtual-key code; 'H' by default.</summary>
    public int HotkeyKey { get; set; } = 'H';

    /// <summary>The tray icon carries how many lights are on.</summary>
    public bool TrayBadge { get; set; } = true;

    /// <summary>"auto" (follows Windows UI language), "pt-BR", or "en".</summary>
    public string Language { get; set; } = "auto";

    /// <summary>3D rendering quality: "high", "balanced" (default), or "low".</summary>
    public string PerfQuality { get; set; } = "balanced";
    /// <summary>Maximum animation frame rate for 3D views: 60, 30 (default), or 15.</summary>
    public int PerfMaxFps { get; set; } = 30;
    /// <summary>Release WebGL/3D buffers shortly after the panel or island is hidden.</summary>
    public bool PerfUnloadHidden3D { get; set; } = true;
    /// <summary>Show the 3D house preview inside the Island and Desktop Widget.</summary>
    public bool PerfIsland3D { get; set; } = true;
    /// <summary>Automatically unload/pause 3D and background timers while a fullscreen game/app is active.</summary>
    public bool PerfGameMode { get; set; } = true;

    /// <summary>Concrete language code ("pt-BR" or "en") used by the shell and WebViews.</summary>
    public string ResolvedLanguage => Language switch
    {
        "pt-BR" or "pt" => "pt-BR",
        "en" => "en",
        _ => CultureInfo.CurrentUICulture.TwoLetterISOLanguageName.Equals("pt", StringComparison.OrdinalIgnoreCase) ? "pt-BR" : "en",
    };

    public AppSettings(string directory)
    {
        _path = Path.Combine(directory, "app-settings.json");
        Load();
    }

    private void Load()
    {
        JsonObject? json;
        try { json = File.Exists(_path) ? Json.ParseObject(File.ReadAllBytes(_path)) : null; }
        catch (IOException) { json = null; }
        if (json is null) return;
        IslandEnabled = json.Bool("islandEnabled") ?? IslandEnabled;
        IslandRest = json.Str("islandRest") is "slim" ? "slim" : "tab";
        IslandDelay = (int)(json.Num("islandDelay") ?? IslandDelay);
        IslandPeek = json.Bool("islandPeek") ?? IslandPeek;
        IslandHideInFullscreen = json.Bool("islandHideInFullscreen") ?? IslandHideInFullscreen;
        IslandDisplay = json.Str("islandDisplay") ?? "";
        IslandWidth = json.Str("islandWidth") is "medium" or "wide" ? json.Str("islandWidth")! : "compact";
        IslandAlign = json.Str("islandAlign") is "left" or "right" ? json.Str("islandAlign")! : "center";
        IslandOpacity = Math.Clamp((int)(json.Num("islandOpacity") ?? IslandOpacity), 20, 100);
        WidgetEnabled = json.Bool("widgetEnabled") ?? WidgetEnabled;
        WidgetLocked = json.Bool("widgetLocked") ?? WidgetLocked;
        WidgetAlign = json.Str("widgetAlign") is "top-left" or "top-center" or "top-right" or "center" ? json.Str("widgetAlign")! : "top-right";
        if (json.Num("widgetX") is { } x && json.Num("widgetY") is { } y) WidgetPosition = new Point((int)x, (int)y);
        HotkeyEnabled = json.Bool("hotkeyEnabled") ?? HotkeyEnabled;
        HotkeyModifiers = (int)(json.Num("hotkeyModifiers") ?? HotkeyModifiers);
        HotkeyKey = (int)(json.Num("hotkeyKey") ?? HotkeyKey);
        TrayBadge = json.Bool("trayBadge") ?? TrayBadge;
        Language = json.Str("language") is "pt-BR" or "en" or "auto" ? json.Str("language")! : "auto";
        PerfQuality = json.Str("perfQuality") is "high" or "balanced" or "low" ? json.Str("perfQuality")! : "balanced";
        PerfMaxFps = (int)(json.Num("perfMaxFps") ?? PerfMaxFps) is var fps && fps is 15 or 30 or 60 ? fps : 30;
        PerfUnloadHidden3D = json.Bool("perfUnloadHidden3D") ?? PerfUnloadHidden3D;
        PerfIsland3D = json.Bool("perfIsland3D") ?? PerfIsland3D;
        PerfGameMode = json.Bool("perfGameMode") ?? PerfGameMode;
    }

    public JsonObject PerfJson() => new()
    {
        ["quality"] = PerfQuality,
        ["maxFps"] = PerfMaxFps,
        ["unloadHidden3D"] = PerfUnloadHidden3D,
        ["island3D"] = PerfIsland3D,
        ["gameMode"] = PerfGameMode,
    };

    public JsonObject ToJson()
    {
        var json = new JsonObject
        {
            ["islandEnabled"] = IslandEnabled,
            ["islandRest"] = IslandRest,
            ["islandDelay"] = IslandDelay,
            ["islandPeek"] = IslandPeek,
            ["islandHideInFullscreen"] = IslandHideInFullscreen,
            ["islandDisplay"] = IslandDisplay,
            ["islandWidth"] = IslandWidth,
            ["islandAlign"] = IslandAlign,
            ["islandOpacity"] = IslandOpacity,
            ["widgetEnabled"] = WidgetEnabled,
            ["widgetLocked"] = WidgetLocked,
            ["widgetAlign"] = WidgetAlign,
            ["hotkeyEnabled"] = HotkeyEnabled,
            ["hotkeyModifiers"] = HotkeyModifiers,
            ["hotkeyKey"] = HotkeyKey,
            ["trayBadge"] = TrayBadge,
            ["language"] = Language,
            ["resolvedLanguage"] = ResolvedLanguage,
            ["perfQuality"] = PerfQuality,
            ["perfMaxFps"] = PerfMaxFps,
            ["perfUnloadHidden3D"] = PerfUnloadHidden3D,
            ["perfIsland3D"] = PerfIsland3D,
            ["perfGameMode"] = PerfGameMode,
        };
        if (WidgetPosition is { } p) { json["widgetX"] = p.X; json["widgetY"] = p.Y; }
        return json;
    }

    public void Save()
    {
        // A throw-away run (HOUSE_DATA_DIR) still saves: that folder is its own.
        try { Files.WriteAtomic(_path, Encoding.UTF8.GetBytes(Json.Serialize(ToJson(), pretty: true))); }
        catch (IOException e) { Log.Error("save settings", e); }
    }

    /// <summary>Applies one change from the Settings window. Returns false for an unknown key.</summary>
    public bool Set(string key, JsonNode? value)
    {
        bool B() => value?.GetValueKind() == System.Text.Json.JsonValueKind.True;
        switch (key)
        {
            case "islandEnabled": IslandEnabled = B(); break;
            case "islandRest": IslandRest = value?.GetValue<string>() == "slim" ? "slim" : "tab"; break;
            case "islandDelay": IslandDelay = Math.Clamp((int)value!.GetValue<double>(), 40, 1500); break;
            case "islandPeek": IslandPeek = B(); break;
            case "islandHideInFullscreen": IslandHideInFullscreen = B(); break;
            case "islandDisplay": IslandDisplay = value?.GetValue<string>() ?? ""; break;
            case "islandWidth": IslandWidth = value?.GetValue<string>() is "medium" or "wide" ? value.GetValue<string>() : "compact"; break;
            case "islandAlign": IslandAlign = value?.GetValue<string>() is "left" or "right" ? value.GetValue<string>() : "center"; break;
            case "islandOpacity": IslandOpacity = Math.Clamp((int)value!.GetValue<double>(), 20, 100); break;
            case "widgetEnabled": WidgetEnabled = B(); break;
            case "widgetLocked": WidgetLocked = B(); break;
            case "widgetAlign":
                var align = value?.GetValue<string>() ?? "top-right";
                WidgetAlign = align is "top-left" or "top-center" or "top-right" or "center" ? align : "top-right";
                WidgetPosition = null;
                break;
            case "hotkeyEnabled": HotkeyEnabled = B(); break;
            case "trayBadge": TrayBadge = B(); break;
            case "language":
                var lang = value?.GetValue<string>() ?? "auto";
                Language = lang is "pt-BR" or "en" or "auto" ? lang : "auto";
                break;
            case "perfQuality":
                var q = value?.GetValue<string>() ?? "balanced";
                PerfQuality = q is "high" or "balanced" or "low" ? q : "balanced";
                break;
            case "perfMaxFps":
                var fps = (int)(value?.GetValue<double>() ?? 30);
                PerfMaxFps = fps is 15 or 30 or 60 ? fps : 30;
                break;
            case "perfUnloadHidden3D": PerfUnloadHidden3D = B(); break;
            case "perfIsland3D": PerfIsland3D = B(); break;
            case "perfGameMode": PerfGameMode = B(); break;
            default: return false;
        }
        Save();
        return true;
    }
}
