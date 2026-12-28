using System.Drawing.Drawing2D;
using System.Drawing.Text;
namespace WavWiz.Player;

/// <summary>0.9.1: dark WavWiz taskbar tray menu (replaces native light ContextMenuStrip).
/// Rounded dark card with WavWiz logo + connection status header, taller rows, crisp vector icons,
/// inline expandable Output picker, and larger Server & pairing card row.</summary>
internal sealed class TrayMenuForm : Form
{
    internal sealed class OutputOption
    {
        public required string EndpointId { get; init; }
        public required string Label { get; init; }
        public required string Detail { get; init; }
        public required bool Active { get; init; }
        public required bool Connected { get; init; }
        public required Action Select { get; init; }
    }

    internal sealed class Model
    {
        public required string Title { get; init; }
        public required string StatusText { get; init; }
        public required Color StatusDot { get; init; }
        public bool NotPaired { get; init; }
        public bool JukeboxOn { get; init; }
        public bool SyncPending { get; init; }
        public bool StartWithWindows { get; set; }
        public required List<OutputOption> Outputs { get; init; }
        public required Action OnPairAgain { get; init; }
        public required Action OnOpenPlayer { get; init; }
        public required Action OnJukebox { get; init; }
        public required Action OnMiniPlayer { get; init; }
        public required Action OnCalibrate { get; init; }
        public required Action OnRestoreSpeakers { get; init; }
        public required Action OnOpenBrowser { get; init; }
        public required Action OnServerPairing { get; init; }
        public required Action<bool> OnToggleAutostart { get; init; }
        public required Action OnOpenLogs { get; init; }
        public required Action OnExit { get; init; }
    }

    private sealed class Row
    {
        public required string Kind { get; init; } // sep | item | pair | check | sub | output
        public string Icon { get; init; } = "";
        public string Text { get; init; } = "";
        public string Sub { get; init; } = "";
        public string Hint { get; init; } = "";
        public bool Bold { get; init; }
        public bool Checked { get; set; }
        public bool Enabled { get; init; } = true;
        public bool Highlight { get; init; }
        public Action? Click { get; init; }
        public Rectangle Rect { get; set; }
    }

    private readonly Model _m;
    private readonly List<Row> _rows = new();
    private readonly Bitmap? _logo;
    private bool _outputsOpen;
    private int _hover = -1;
    private readonly Point _anchor;

    private static readonly Color Bg = Color.FromArgb(22, 24, 29);
    private static readonly Color BorderCol = Color.FromArgb(30, 255, 255, 255);
    private static readonly Color SepCol = Color.FromArgb(22, 255, 255, 255);
    private static readonly Color Ink = Color.FromArgb(232, 237, 240);
    private static readonly Color Dim = Color.FromArgb(174, 180, 188);
    private static readonly Color HintCol = Color.FromArgb(142, 149, 158);
    private static readonly Color Accent = Color.FromArgb(255, 106, 61);
    private static readonly Color CheckBg = Color.FromArgb(255, 90, 40);
    private static readonly Color HoverFill = Color.FromArgb(36, 255, 90, 40);
    private static readonly Color PairFill = Color.FromArgb(11, 255, 255, 255);
    private static readonly Color PairBorder = Color.FromArgb(22, 255, 255, 255);
    private static readonly Color WarnFill = Color.FromArgb(36, 239, 68, 68);

    public TrayMenuForm(Model m, Point anchor)
    {
        _m = m; _anchor = anchor;
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        TopMost = true;
        StartPosition = FormStartPosition.Manual;
        DoubleBuffered = true;
        BackColor = Bg;
        KeyPreview = true;
        try
        {
            using var st = typeof(TrayMenuForm).Assembly.GetManifestResourceStream("wavwiz.ico");
            if (st != null) { using var ic = new Icon(st, 64, 64); _logo = ic.ToBitmap(); }
        }
        catch { }

        BuildRows();
        LayoutAndPlace();

        Deactivate += (_, _) => { if (!IsDisposed) Close(); };
        KeyDown += (_, e) => OnKey(e);
        MouseMove += (_, e) => UpdateHover(e.Location);
        MouseLeave += (_, _) => { if (_hover != -1) { _hover = -1; Invalidate(); } };
        MouseUp += (_, e) => { if (e.Button == MouseButtons.Left) ActivateAt(e.Location); };
        FormClosed += (_, _) => _logo?.Dispose();
    }

    private double K => DeviceDpi / 96.0;
    private int S(int px) => (int)Math.Round(px * K);

    private void BuildRows()
    {
        _rows.Clear();
        if (_m.NotPaired)
            _rows.Add(new Row { Kind = "item", Icon = "pair", Text = "Not paired — Pair again", Bold = true, Highlight = true, Click = () => RunAndClose(_m.OnPairAgain) });

        _rows.Add(new Row { Kind = "item", Icon = "play", Text = "Open player", Bold = true, Click = () => RunAndClose(_m.OnOpenPlayer) });
        _rows.Add(new Row { Kind = "item", Icon = "music", Text = _m.JukeboxOn ? "Stop Jukebox" : "Start Jukebox", Click = () => RunAndClose(_m.OnJukebox) });
        _rows.Add(new Row { Kind = "item", Icon = "mini", Text = "Mini player", Hint = "Alt+M", Click = () => RunAndClose(_m.OnMiniPlayer) });
        _rows.Add(new Row { Kind = "item", Icon = "cal", Text = "Calibrate speakers", Click = () => RunAndClose(_m.OnCalibrate) });
        _rows.Add(new Row
        {
            Kind = "sub", Icon = "out", Text = "Output on this PC", Hint = _outputsOpen ? "⌄" : "›",
            Click = () => { _outputsOpen = !_outputsOpen; BuildRows(); LayoutAndPlace(); Invalidate(); }
        });

        if (_outputsOpen)
        {
            if (_m.Outputs.Count == 0)
            {
                _rows.Add(new Row { Kind = "output", Text = "No outputs found", Enabled = false });
            }
            else
            {
                foreach (var o in _m.Outputs)
                {
                    var opt = o;
                    _rows.Add(new Row
                    {
                        Kind = "output", Text = opt.Label, Sub = opt.Detail, Checked = opt.Active, Enabled = opt.Connected,
                        Click = opt.Connected ? () => RunAndClose(opt.Select) : null
                    });
                }
            }
        }

        if (_m.SyncPending)
            _rows.Add(new Row { Kind = "item", Icon = "out", Text = "Restore my speakers", Click = () => RunAndClose(_m.OnRestoreSpeakers) });

        _rows.Add(new Row { Kind = "sep" });
        _rows.Add(new Row { Kind = "item", Icon = "web", Text = "Open in my web browser", Click = () => RunAndClose(_m.OnOpenBrowser) });
        _rows.Add(new Row { Kind = "pair", Icon = "pair", Text = "Server & pairing", Sub = "Choose a server or pair this PC again", Bold = true, Click = () => RunAndClose(_m.OnServerPairing) });
        _rows.Add(new Row
        {
            Kind = "check", Icon = "power", Text = "Start with Windows", Checked = _m.StartWithWindows,
            Click = () => { _m.StartWithWindows = !_m.StartWithWindows; _m.OnToggleAutostart(_m.StartWithWindows); BuildRows(); Invalidate(); }
        });
        _rows.Add(new Row { Kind = "item", Icon = "logs", Text = "Open log folder", Click = () => RunAndClose(_m.OnOpenLogs) });
        _rows.Add(new Row { Kind = "sep" });
        _rows.Add(new Row { Kind = "item", Icon = "exit", Text = "Exit", Click = () => RunAndClose(_m.OnExit) });
    }

    private void RunAndClose(Action act)
    {
        // Close() disposes this menu, which destroys its window handle. BeginInvoke on this form then throws
        // "Invoke or BeginInvoke cannot be called on a control until the window handle has been created."
        // Post the action to the Windows Forms UI thread instead, so it still runs after the menu has closed.
        // Only a Windows Forms context marshals back to that thread. Any other current context can run on the
        // thread pool, so if this is not the Windows Forms context, run the action here: the click is already on the UI thread.
        var ui = SynchronizationContext.Current as WindowsFormsSynchronizationContext;
        Close();
        if (ui != null) ui.Post(_ => act(), null);
        else act();
    }

    private void LayoutAndPlace()
    {
        int pad = S(8);
        int w = S(340);
        int innerW = w - pad * 2;
        int y = pad + S(58); // header height
        y += S(13);          // separator below header

        foreach (var r in _rows)
        {
            int h = r.Kind switch
            {
                "sep" => S(13),
                "pair" => S(54),
                "output" => string.IsNullOrEmpty(r.Sub) ? S(34) : S(42),
                _ => S(42),
            };
            r.Rect = new Rectangle(pad, y, innerW, h);
            y += h + (r.Kind == "pair" ? S(4) : S(1));
        }

        int totalH = y + pad;
        var wa = Screen.FromPoint(_anchor).WorkingArea;
        int margin = S(8);
        int x = Math.Clamp(_anchor.X - w + S(24), wa.X + margin, Math.Max(wa.X + margin, wa.Right - w - margin));
        int top = _anchor.Y - totalH - S(8);
        if (top < wa.Y + margin) top = Math.Min(wa.Bottom - totalH - margin, _anchor.Y + S(8));
        top = Math.Max(wa.Y + margin, Math.Min(top, wa.Bottom - totalH - margin));

        Bounds = new Rectangle(x, top, w, totalH);
        using var gp = RoundRect(0, 0, w, totalH, S(14));
        var old = Region;
        Region = new Region(gp);
        old?.Dispose();
    }

    private void UpdateHover(Point pt)
    {
        int next = -1;
        for (int i = 0; i < _rows.Count; i++)
        {
            if (_rows[i].Kind != "sep" && _rows[i].Enabled && _rows[i].Rect.Contains(pt)) { next = i; break; }
        }
        if (next != _hover) { _hover = next; Cursor = next >= 0 ? Cursors.Hand : Cursors.Default; Invalidate(); }
    }

    private void ActivateAt(Point pt)
    {
        for (int i = 0; i < _rows.Count; i++)
        {
            var r = _rows[i];
            if (r.Kind != "sep" && r.Enabled && r.Rect.Contains(pt)) { r.Click?.Invoke(); return; }
        }
    }

    private void OnKey(KeyEventArgs e)
    {
        if (e.KeyCode == Keys.Escape) { Close(); e.Handled = true; return; }
        if (e.KeyCode is Keys.Down or Keys.Up)
        {
            int step = e.KeyCode == Keys.Down ? 1 : -1;
            int idx = _hover;
            for (int tries = 0; tries < _rows.Count; tries++)
            {
                idx = (idx + step + _rows.Count) % _rows.Count;
                if (_rows[idx].Kind != "sep" && _rows[idx].Enabled) { _hover = idx; Invalidate(); break; }
            }
            e.Handled = true;
        }
        else if (e.KeyCode == Keys.Enter && _hover >= 0 && _hover < _rows.Count)
        {
            _rows[_hover].Click?.Invoke();
            e.Handled = true;
        }
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
        g.Clear(Bg);

        int pad = S(8);
        using (var borderPen = new Pen(BorderCol, 1f))
        using (var gp = RoundRect(0, 0, Width - 1, Height - 1, S(14)))
            g.DrawPath(borderPen, gp);

        // Header: logo + WavWiz Player + status dot & status line
        int hx = pad + S(10), hy = pad + S(10);
        int logoSz = S(36);
        if (_logo != null) g.DrawImage(_logo, new Rectangle(hx, hy, logoSz, logoSz));

        using var fHead = new Font("Segoe UI", 11.5f, FontStyle.Bold, GraphicsUnit.Point);
        using var fSub = new Font("Segoe UI", 9.5f, FontStyle.Regular, GraphicsUnit.Point);
        using var fRow = new Font("Segoe UI", 10.5f, FontStyle.Regular, GraphicsUnit.Point);
        using var fRowBold = new Font("Segoe UI", 10.5f, FontStyle.Bold, GraphicsUnit.Point);
        using var fHint = new Font("Segoe UI", 9f, FontStyle.Regular, GraphicsUnit.Point);
        using var bInk = new SolidBrush(Ink);
        using var bDim = new SolidBrush(Dim);
        using var bHint = new SolidBrush(HintCol);

        int tx = hx + logoSz + S(12);
        g.DrawString(_m.Title, fHead, bInk, tx, hy - S(1));
        int dotSz = S(8);
        int sy = hy + S(23);
        using (var bDot = new SolidBrush(_m.StatusDot))
            g.FillEllipse(bDot, tx, sy + S(4), dotSz, dotSz);
        g.DrawString(_m.StatusText, fSub, bDim, new RectangleF(tx + dotSz + S(6), sy, Width - tx - dotSz - pad - S(12), S(20)),
            new StringFormat { Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap });

        // Header separator
        int hSepY = pad + S(58) + S(6);
        using (var pSep = new Pen(SepCol, 1f))
            g.DrawLine(pSep, pad + S(8), hSepY, Width - pad - S(8), hSepY);

        var sfLeft = new StringFormat { Alignment = StringAlignment.Near, LineAlignment = StringAlignment.Center, Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap };
        var sfRight = new StringFormat { Alignment = StringAlignment.Far, LineAlignment = StringAlignment.Center, FormatFlags = StringFormatFlags.NoWrap };

        for (int i = 0; i < _rows.Count; i++)
        {
            var r = _rows[i];
            if (r.Kind == "sep")
            {
                int cy = r.Rect.Top + r.Rect.Height / 2;
                using var pSep = new Pen(SepCol, 1f);
                g.DrawLine(pSep, r.Rect.Left + S(8), cy, r.Rect.Right - S(8), cy);
                continue;
            }

            bool isHover = i == _hover;
            if (r.Kind == "pair")
            {
                using var gp = RoundRect(r.Rect.X, r.Rect.Y, r.Rect.Width, r.Rect.Height, S(10));
                using var bFill = new SolidBrush(isHover ? HoverFill : PairFill);
                using var pB = new Pen(PairBorder, 1f);
                g.FillPath(bFill, gp);
                g.DrawPath(pB, gp);
            }
            else if (isHover || (i == 0 && _hover == -1 && r.Bold && !_m.NotPaired) || r.Highlight)
            {
                using var gp = RoundRect(r.Rect.X, r.Rect.Y, r.Rect.Width, r.Rect.Height, S(10));
                using var bFill = new SolidBrush(r.Highlight && !isHover ? WarnFill : HoverFill);
                g.FillPath(bFill, gp);
            }

            if (r.Kind == "output")
            {
                int ox = r.Rect.Left + S(32);
                if (r.Checked)
                {
                    using var pChk = new Pen(Accent, (float)Math.Max(1.6, 1.8 * K)) { StartCap = LineCap.Round, EndCap = LineCap.Round };
                    int cy = r.Rect.Top + r.Rect.Height / 2;
                    g.DrawLines(pChk, new[] { new Point(r.Rect.Left + S(13), cy), new Point(r.Rect.Left + S(17), cy + S(4)), new Point(r.Rect.Left + S(24), cy - S(4)) });
                }
                using var bOut = new SolidBrush(r.Enabled ? Ink : HintCol);
                if (string.IsNullOrEmpty(r.Sub))
                {
                    g.DrawString(r.Text, fSub, bOut, new RectangleF(ox, r.Rect.Top, r.Rect.Right - ox - S(10), r.Rect.Height), sfLeft);
                }
                else
                {
                    g.DrawString(r.Text, fSub, bOut, new RectangleF(ox, r.Rect.Top + S(4), r.Rect.Right - ox - S(10), S(18)), sfLeft);
                    g.DrawString(r.Sub, fHint, bHint, new RectangleF(ox, r.Rect.Top + S(21), r.Rect.Right - ox - S(10), S(16)), sfLeft);
                }
                continue;
            }

            // Icon
            int icX = r.Rect.Left + S(12);
            int icSz = S(16);
            int icY = r.Rect.Top + (r.Rect.Height - icSz) / 2;
            DrawGlyph(g, r.Icon, new Rectangle(icX, icY, icSz, icSz), Accent);

            int textLeft = r.Rect.Left + S(42);
            int textRight = r.Rect.Right - S(12);

            if (r.Kind == "pair")
            {
                g.DrawString(r.Text, fRowBold, bInk, new RectangleF(textLeft, r.Rect.Top + S(8), textRight - textLeft, S(20)), sfLeft);
                g.DrawString(r.Sub, fHint, bDim, new RectangleF(textLeft, r.Rect.Top + S(28), textRight - textLeft, S(18)), sfLeft);
            }
            else if (r.Kind == "check")
            {
                int boxSz = S(18);
                int bx = r.Rect.Right - S(12) - boxSz;
                int by = r.Rect.Top + (r.Rect.Height - boxSz) / 2;
                g.DrawString(r.Text, fRow, bInk, new RectangleF(textLeft, r.Rect.Top, bx - textLeft - S(8), r.Rect.Height), sfLeft);
                using var gp = RoundRect(bx, by, boxSz, boxSz, S(5));
                if (r.Checked)
                {
                    using var bChk = new SolidBrush(CheckBg);
                    g.FillPath(bChk, gp);
                    using var pChk = new Pen(Color.White, (float)Math.Max(1.6, 1.8 * K)) { StartCap = LineCap.Round, EndCap = LineCap.Round };
                    g.DrawLines(pChk, new[] { new Point(bx + S(4), by + S(9)), new Point(bx + S(8), by + S(13)), new Point(bx + S(14), by + S(5)) });
                }
                else
                {
                    using var pBox = new Pen(Color.FromArgb(80, 255, 255, 255), 1.2f);
                    g.DrawPath(pBox, gp);
                }
            }
            else
            {
                int hintW = string.IsNullOrEmpty(r.Hint) ? 0 : S(52);
                g.DrawString(r.Text, r.Bold ? fRowBold : fRow, bInk, new RectangleF(textLeft, r.Rect.Top, textRight - textLeft - hintW, r.Rect.Height), sfLeft);
                if (!string.IsNullOrEmpty(r.Hint))
                    g.DrawString(r.Hint, fHint, bHint, new RectangleF(textRight - hintW, r.Rect.Top, hintW, r.Rect.Height), sfRight);
            }
        }
    }

    private void DrawGlyph(Graphics g, string name, Rectangle rc, Color col)
    {
        float sw = (float)Math.Max(1.4, 1.6 * K);
        using var pen = new Pen(col, sw) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round };
        using var br = new SolidBrush(col);
        float x = rc.X, y = rc.Y, w = rc.Width, h = rc.Height;
        switch (name)
        {
            case "play":
                g.FillPolygon(br, new[] { new PointF(x + w * 0.22f, y + h * 0.14f), new PointF(x + w * 0.86f, y + h * 0.50f), new PointF(x + w * 0.22f, y + h * 0.86f) });
                break;
            case "music":
                g.DrawLine(pen, x + w * 0.35f, y + h * 0.72f, x + w * 0.35f, y + h * 0.22f);
                g.DrawLine(pen, x + w * 0.35f, y + h * 0.22f, x + w * 0.82f, y + h * 0.15f);
                g.DrawLine(pen, x + w * 0.82f, y + h * 0.15f, x + w * 0.82f, y + h * 0.65f);
                g.FillEllipse(br, x + w * 0.16f, y + h * 0.62f, w * 0.24f, h * 0.22f);
                g.FillEllipse(br, x + w * 0.63f, y + h * 0.55f, w * 0.24f, h * 0.22f);
                break;
            case "mini":
                using (var gp = RoundRect((int)(x + w * 0.10f), (int)(y + h * 0.16f), (int)(w * 0.80f), (int)(h * 0.68f), S(3)))
                    g.DrawPath(pen, gp);
                g.FillRectangle(br, x + w * 0.26f, y + h * 0.32f, w * 0.48f, h * 0.36f);
                break;
            case "cal":
                g.DrawEllipse(pen, x + w * 0.12f, y + h * 0.12f, w * 0.76f, h * 0.76f);
                g.DrawEllipse(pen, x + w * 0.34f, y + h * 0.34f, w * 0.32f, h * 0.32f);
                break;
            case "out":
                g.DrawEllipse(pen, x + w * 0.12f, y + h * 0.12f, w * 0.76f, h * 0.76f);
                g.FillEllipse(br, x + w * 0.32f, y + h * 0.32f, w * 0.36f, h * 0.36f);
                break;
            case "web":
                g.DrawLine(pen, x + w * 0.22f, y + h * 0.78f, x + w * 0.78f, y + h * 0.22f);
                g.DrawLines(pen, new[] { new PointF(x + w * 0.40f, y + h * 0.22f), new PointF(x + w * 0.78f, y + h * 0.22f), new PointF(x + w * 0.78f, y + h * 0.60f) });
                break;
            case "pair":
                g.DrawLine(pen, x + w * 0.16f, y + h * 0.34f, x + w * 0.84f, y + h * 0.34f);
                g.DrawLines(pen, new[] { new PointF(x + w * 0.64f, y + h * 0.16f), new PointF(x + w * 0.84f, y + h * 0.34f), new PointF(x + w * 0.64f, y + h * 0.50f) });
                g.DrawLine(pen, x + w * 0.84f, y + h * 0.68f, x + w * 0.16f, y + h * 0.68f);
                g.DrawLines(pen, new[] { new PointF(x + w * 0.36f, y + h * 0.52f), new PointF(x + w * 0.16f, y + h * 0.68f), new PointF(x + w * 0.36f, y + h * 0.86f) });
                break;
            case "power":
                g.DrawArc(pen, x + w * 0.16f, y + h * 0.18f, w * 0.68f, h * 0.68f, -55, 290);
                g.DrawLine(pen, x + w * 0.50f, y + h * 0.10f, x + w * 0.50f, y + h * 0.48f);
                break;
            case "logs":
                using (var gp = RoundRect((int)(x + w * 0.14f), (int)(y + h * 0.14f), (int)(w * 0.72f), (int)(h * 0.72f), S(2)))
                    g.DrawPath(pen, gp);
                g.DrawLine(pen, x + w * 0.28f, y + h * 0.36f, x + w * 0.72f, y + h * 0.36f);
                g.DrawLine(pen, x + w * 0.28f, y + h * 0.52f, x + w * 0.72f, y + h * 0.52f);
                g.DrawLine(pen, x + w * 0.28f, y + h * 0.68f, x + w * 0.58f, y + h * 0.68f);
                break;
            case "exit":
                g.DrawLine(pen, x + w * 0.22f, y + h * 0.22f, x + w * 0.78f, y + h * 0.78f);
                g.DrawLine(pen, x + w * 0.78f, y + h * 0.22f, x + w * 0.22f, y + h * 0.78f);
                break;
        }
    }

    private static GraphicsPath RoundRect(int x, int y, int w, int h, int r)
    {
        var gp = new GraphicsPath();
        int d = Math.Min(r * 2, Math.Min(w, h));
        if (d <= 0) { gp.AddRectangle(new Rectangle(x, y, w, h)); return gp; }
        gp.AddArc(x, y, d, d, 180, 90);
        gp.AddArc(x + w - d, y, d, d, 270, 90);
        gp.AddArc(x + w - d, y + h - d, d, d, 0, 90);
        gp.AddArc(x, y + h - d, d, d, 90, 90);
        gp.CloseFigure();
        return gp;
    }
}
