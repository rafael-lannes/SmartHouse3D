using System.Drawing;
using System.Text.Json.Nodes;
using HouseControl.Core;
using HouseControl.Web;
using static HouseControl.Native.Win32;

namespace HouseControl.Windows;

/// <summary>
/// The island: a small black tab hanging from the top edge of the screen. At rest it shows what
/// is on; when the pointer rests on it, it springs open into a live model of the home with
/// scenes and devices; when something changes elsewhere it peeks out to say so.
///
/// It never takes the keyboard from the app you are working in, lets every click through while
/// it is closed, and steps aside while a full-screen app, a game or a presentation is in front.
/// </summary>
internal sealed class IslandWindow : OverlayWindow
{
    // Must match island.css: the open island, and the transparent room around it for its shadow.
    private const int OpenWidth = 664, OpenHeight = 292, CanvasWidth = 820, CanvasHeight = 470;
    private const int Ear = 64;

    private readonly AppSettings _settings;
    private readonly System.Windows.Forms.Timer _pointer = new() { Interval = 40 };
    private Rectangle _tab;       // the tab at rest, in screen pixels
    private Placement.Screen _screen;
    private DateTime? _since;     // when the pointer entered (or left) the zone that changes the state
    private bool _wanted;         // true while the island is enabled (Show called, not Hide)
    private bool _suppressed;     // a full-screen app is in front

    public bool IsExpanded { get; private set; }
    public event Action<bool>? ExpandedChanged;

    public IslandWindow(WebHost host, AppSettings settings) : base(host, WS_EX_TOPMOST | WS_EX_NOACTIVATE)
    {
        _settings = settings;
        _pointer.Tick += (_, _) => PointerMoved();
    }

    protected override bool ActivatesOnClick => false;

    /// <summary>
    /// The middle of the tab, between the two ears that show what is on. There is no notch to
    /// match on a PC, so by default it is only a sliver.
    /// </summary>
    private int TabWidth => _settings.IslandWidth switch { "wide" => 190, "medium" => 100, _ => 24 };

    /// <summary>The tab's height: a title bar's, so it lines up with the windows under it.</summary>
    public int TabHeight => _settings.IslandRest == "slim" ? 6 : 30;

    /// <summary>What the web side needs to draw itself.</summary>
    public JsonObject BootInfo => new()
    {
        ["notchWidth"] = TabWidth,
        ["notchHeight"] = 30,
        ["hasNotch"] = false,
        ["rest"] = _settings.IslandRest,
        ["align"] = _settings.IslandAlign,
        ["peek"] = _settings.IslandPeek,
        ["opacity"] = _settings.IslandOpacity,
        ["expanded"] = Environment.GetEnvironmentVariable("HOUSE_ISLAND_EXPANDED") is { Length: > 0 },
    };

    public void Show()
    {
        _wanted = true;
        Place();
        if (!_suppressed) ShowWindowCore(activate: false);
        SetWindowPos(Handle, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        SetClickThrough(!IsExpanded);
        if (!_suppressed) _pointer.Start();
        if (BootInfo.Bool("expanded") == true) SetExpanded(true);
    }

    public void Hide()
    {
        _wanted = false;
        _pointer.Stop();
        SetExpanded(false);
        HideWindowCore();
    }

    /// <summary>A full-screen app came to the front, or left it.</summary>
    public void SetSuppressed(bool on)
    {
        if (on == _suppressed) return;
        _suppressed = on;
        if (!_wanted) return; // switched off altogether
        if (on)
        {
            _pointer.Stop();
            SetExpanded(false);
            HideWindowCore();
        }
        else
        {
            ShowWindowCore(activate: false);
            SetWindowPos(Handle, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            _pointer.Start();
        }
    }

    /// <summary>The display it lives on: the chosen one, or the primary display.</summary>
    private Placement.Screen ChosenScreen() =>
        Placement.All.FirstOrDefault(s => s.Device == _settings.IslandDisplay) is { Handle: not 0 } chosen ? chosen : Placement.Primary;

    /// <summary>Pins the window to the top left, centre or right of its display (below a taskbar that is up there).</summary>
    public void Place()
    {
        _screen = ChosenScreen();
        var s = _screen.Scale;
        int Px(double dip) => (int)Math.Round(dip * s);
        var top = Placement.TaskbarEdge(_screen) == Placement.Edge.Top ? _screen.Work.Top : _screen.Bounds.Top;
        var margin = Px(16);
        var canvasW = Px(CanvasWidth);
        var tabW = Px(TabWidth);
        var tabH = Px(Math.Max(TabHeight, 6));
        switch (_settings.IslandAlign)
        {
            case "left":
                SetBounds(new Rectangle(_screen.Bounds.Left, top, canvasW, Px(CanvasHeight)));
                _tab = new Rectangle(_screen.Bounds.Left + margin, top, tabW, tabH);
                break;
            case "right":
                SetBounds(new Rectangle(_screen.Bounds.Right - canvasW, top, canvasW, Px(CanvasHeight)));
                _tab = new Rectangle(_screen.Bounds.Right - margin - tabW, top, tabW, tabH);
                break;
            default:
                var center = _screen.Bounds.Left + _screen.Bounds.Width / 2;
                SetBounds(new Rectangle(center - canvasW / 2, top, canvasW, Px(CanvasHeight)));
                _tab = new Rectangle(center - tabW / 2, top, tabW, tabH);
                break;
        }
    }

    protected override void OnDpiChanged() => Place();

    private void PointerMoved()
    {
        if (!IsShown || _suppressed || BootInfo.Bool("expanded") == true) return;
        GetCursorPos(out var p);
        var s = _screen.Scale;
        int Px(double dip) => (int)Math.Round(dip * s);
        bool inside;
        TimeSpan dwell;
        if (IsExpanded)
        {
            var openLeft = _settings.IslandAlign switch
            {
                "left" => _tab.Left - Px(14),
                "right" => _tab.Right - Px(OpenWidth) - Px(14),
                _ => _tab.Left + _tab.Width / 2 - Px(OpenWidth) / 2 - Px(14),
            };
            var open = new Rectangle(openLeft, _tab.Top, Px(OpenWidth + 28), Px(30 + OpenHeight + 18));
            inside = open.Contains(p.X, p.Y);
            dwell = TimeSpan.FromMilliseconds(320);
            Track(!inside, dwell, () => SetExpanded(false));
        }
        else
        {
            // The tab and its ears; when left/right aligned the ears extend inward from the anchor edge.
            var zone = _settings.IslandAlign switch
            {
                "left" => new Rectangle(_tab.Left - Px(12), _tab.Top, _tab.Width + Px(Ear * 2 + 12), _tab.Height),
                "right" => new Rectangle(_tab.Right - _tab.Width - Px(Ear * 2), _tab.Top, _tab.Width + Px(Ear * 2 + 12), _tab.Height),
                _ => Rectangle.Inflate(_tab, Px(Ear), 0),
            };
            zone.Height = Math.Max(zone.Height, Px(8));
            inside = zone.Contains(p.X, p.Y);
            dwell = TimeSpan.FromMilliseconds(Math.Clamp(_settings.IslandDelay, 40, 1500));
            Track(inside, dwell, () => SetExpanded(true));
        }
    }

    /// <summary>Changes state once the pointer has stayed in (or out) long enough; brushing past does nothing.</summary>
    private void Track(bool wants, TimeSpan dwell, Action change)
    {
        if (!wants) { _since = null; return; }
        _since ??= DateTime.Now;
        if (DateTime.Now - _since.Value < dwell) return;
        // A button held down means a drag in another app passing by: wait until it is let go.
        if (!IsExpanded && (GetAsyncKeyState(0x01) & 0x8000) != 0) return;
        _since = null;
        change();
    }

    public void SetExpanded(bool on)
    {
        if (on == IsExpanded) return;
        IsExpanded = on;
        SetClickThrough(!on);
        Host.Call("islandState", on ? "expanded" : "collapsed");
        ExpandedChanged?.Invoke(on);
    }

    public override void Dispose()
    {
        _pointer.Dispose();
        base.Dispose();
    }
}
