namespace WavWiz.Server.Library;

/// <summary>
/// Full-resolution baseline JPEG decoder used to build Genre / Year collages on the Windows server.
/// The LGPL ffmpeg shipped with the Windows installer has scale and crop, but not overlay, the color source, or setsar,
/// so the overlay collage cannot run there. Tiles are scaled with that ffmpeg, decoded here, joined in memory, and
/// written back as a PPM that the same ffmpeg encodes to JPEG. Baseline and extended Huffman only (what our thumbnails are).
/// Anything else throws NotSupportedException.
/// </summary>
public static class JpegRgb
{
    static readonly int[] ZigZag =
    {
        0, 1, 8, 16, 9, 2, 3, 10,
        17, 24, 32, 25, 18, 11, 4, 5,
        12, 19, 26, 33, 40, 48, 41, 34,
        27, 20, 13, 6, 7, 14, 21, 28,
        35, 42, 49, 56, 57, 50, 43, 36,
        29, 22, 15, 23, 30, 37, 44, 51,
        58, 59, 52, 45, 38, 31, 39, 46,
        53, 60, 61, 54, 47, 55, 62, 63
    };

    // cos((2x+1) * u * pi / 16), and the IDCT scale C(0) = 1/sqrt(2).
    static readonly double[,] Cos = BuildCos();
    static readonly double[] Cu = { 1 / Math.Sqrt(2), 1, 1, 1, 1, 1, 1, 1 };

    static double[,] BuildCos()
    {
        var c = new double[8, 8];
        for (int x = 0; x < 8; x++)
            for (int u = 0; u < 8; u++)
                c[x, u] = Math.Cos((2 * x + 1) * u * Math.PI / 16.0);
        return c;
    }

    sealed class Huff { public int[] Min = new int[17], Max = new int[17], Ptr = new int[17]; public byte[] Vals = Array.Empty<byte>(); }
    sealed class Comp
    {
        public int Id, H, V, Tq, Td, Ta, Pred;
        public int Bw, Bh;
        public double[] Pix = Array.Empty<double>();
    }

    public static (byte[] Rgb, int W, int H) Decode(byte[] d)
    {
        if (d.Length < 4 || d[0] != 0xFF || d[1] != 0xD8) throw new FormatException("not a JPEG");
        var q = new int[4][]; var dc = new Huff?[4]; var ac = new Huff?[4]; Comp[]? comps = null; int w = 0, h = 0, dri = 0, pos = 2;
        while (pos + 4 <= d.Length)
        {
            if (d[pos] != 0xFF) throw new FormatException("bad marker");
            int m = d[pos + 1]; pos += 2;
            if (m == 0xFF) { pos--; continue; }
            if (m == 0xD8 || (m >= 0xD0 && m <= 0xD7) || m == 0x01) continue;
            if (m == 0xD9) break;
            int len = (d[pos] << 8) | d[pos + 1]; int seg = pos + 2, end = pos + len; if (end > d.Length) throw new FormatException("truncated");
            switch (m)
            {
                case 0xDB:
                    for (int p = seg; p < end;)
                    {
                        int pq = d[p] >> 4, tq = d[p] & 3; p++;
                        var t = new int[64];
                        for (int i = 0; i < 64; i++) { t[i] = pq == 0 ? d[p] : (d[p] << 8) | d[p + 1]; p += pq == 0 ? 1 : 2; }
                        q[tq] = t;
                    }
                    break;
                case 0xC4:
                    for (int p = seg; p < end;)
                    {
                        int tc = d[p] >> 4, th = d[p] & 3; p++;
                        var cnt = new int[17]; int tot = 0;
                        for (int i = 1; i <= 16; i++) { cnt[i] = d[p++]; tot += cnt[i]; }
                        var hf = new Huff { Vals = d.AsSpan(p, tot).ToArray() }; p += tot;
                        int code = 0, k = 0;
                        for (int l = 1; l <= 16; l++)
                        {
                            hf.Ptr[l] = k; hf.Min[l] = code; code += cnt[l]; k += cnt[l];
                            hf.Max[l] = cnt[l] > 0 ? code - 1 : -1; code <<= 1;
                        }
                        if (tc == 0) dc[th] = hf; else ac[th] = hf;
                    }
                    break;
                case 0xC0:
                case 0xC1:
                    h = (d[seg + 1] << 8) | d[seg + 2]; w = (d[seg + 3] << 8) | d[seg + 4]; int n = d[seg + 5];
                    if (d[seg] != 8 || w == 0 || h == 0 || n is not (1 or 3)) throw new NotSupportedException("JPEG layout");
                    comps = new Comp[n];
                    for (int i = 0; i < n; i++)
                    {
                        int o = seg + 6 + i * 3;
                        comps[i] = new Comp { Id = d[o], H = Math.Max(1, d[o + 1] >> 4), V = Math.Max(1, d[o + 1] & 15), Tq = d[o + 2] & 3 };
                    }
                    break;
                case 0xC2:
                case 0xC3:
                case 0xC5:
                case 0xC6:
                case 0xC7:
                case 0xC9:
                case 0xCA:
                case 0xCB:
                case 0xCD:
                case 0xCE:
                case 0xCF:
                    throw new NotSupportedException("progressive/lossless/arithmetic JPEG");
                case 0xDD: dri = (d[seg] << 8) | d[seg + 1]; break;
                case 0xDA:
                    if (comps == null) throw new FormatException("scan before frame");
                    int ns = d[seg]; if (ns != comps.Length) throw new NotSupportedException("non-interleaved scan");
                    for (int i = 0; i < ns; i++)
                    {
                        var c = comps.First(x => x.Id == d[seg + 1 + i * 2]);
                        c.Td = d[seg + 2 + i * 2] >> 4; c.Ta = d[seg + 2 + i * 2] & 3;
                    }
                    return Scan(d, end, comps, q, dc, ac, w, h, dri);
            }
            pos = end;
        }
        throw new FormatException("no image data");
    }

    static (byte[], int, int) Scan(byte[] d, int pos, Comp[] comps, int[][] q, Huff?[] dct, Huff?[] act, int w, int h, int dri)
    {
        int hm = comps.Max(c => c.H), vm = comps.Max(c => c.V), mx = (w + 8 * hm - 1) / (8 * hm), my = (h + 8 * vm - 1) / (8 * vm);
        foreach (var c in comps)
        {
            c.Bw = mx * c.H; c.Bh = my * c.V;
            c.Pix = new double[c.Bw * 8 * c.Bh * 8];
            if (q[c.Tq] == null || dct[c.Td] == null || act[c.Ta] == null) throw new FormatException("missing table");
        }
        int bitBuf = 0, bits = 0; bool hitMarker = false;
        int Bit()
        {
            if (bits == 0)
            {
                int b = 0;
                if (!hitMarker && pos < d.Length)
                {
                    b = d[pos];
                    if (b == 0xFF) { int nx = pos + 1 < d.Length ? d[pos + 1] : 0xD9; if (nx == 0) pos += 2; else { hitMarker = true; b = 0; } }
                    else pos++;
                }
                bitBuf = b; bits = 8;
            }
            bits--; return (bitBuf >> bits) & 1;
        }
        int Get(int n) { int v = 0; for (int i = 0; i < n; i++) v = (v << 1) | Bit(); return v; }
        int Dec(Huff hf) { int code = 0; for (int l = 1; l <= 16; l++) { code = (code << 1) | Bit(); if (hf.Max[l] >= code && code >= hf.Min[l] && hf.Max[l] >= 0) return hf.Vals[hf.Ptr[l] + code - hf.Min[l]]; } throw new FormatException("bad Huffman code"); }
        int Ext(int v, int s) => s == 0 ? 0 : v < (1 << (s - 1)) ? v - (1 << s) + 1 : v;

        var coef = new int[64];
        var nat = new double[8, 8];
        var tmp = new double[8, 8];
        var blk = new double[8, 8];
        int mcu = 0;
        for (int y = 0; y < my; y++)
            for (int x = 0; x < mx; x++)
            {
                if (dri > 0 && mcu > 0 && mcu % dri == 0)
                {
                    bits = 0; hitMarker = false;
                    while (pos + 1 < d.Length && !(d[pos] == 0xFF && d[pos + 1] >= 0xD0 && d[pos + 1] <= 0xD7)) pos++;
                    pos += 2; foreach (var c in comps) c.Pred = 0;
                }
                mcu++;
                foreach (var c in comps)
                    for (int v = 0; v < c.V; v++)
                        for (int u = 0; u < c.H; u++)
                        {
                            Array.Clear(coef);
                            int s = Dec(dct[c.Td]!); if (s > 11) throw new FormatException("bad DC");
                            c.Pred += Ext(Get(s), s);
                            coef[0] = c.Pred * q[c.Tq][0];
                            for (int k = 1; k < 64;)
                            {
                                int rs = Dec(act[c.Ta]!), r = rs >> 4, sz = rs & 15;
                                if (sz == 0) { if (r == 15) { k += 16; continue; } break; }
                                k += r;
                                if (k > 63) throw new FormatException("bad AC");
                                coef[k] = Ext(Get(sz), sz) * q[c.Tq][k];
                                k++;
                            }
                            for (int i = 0; i < 64; i++) { int z = ZigZag[i]; nat[z / 8, z % 8] = coef[i]; }
                            Idct(nat, tmp, blk);
                            int bx = (x * c.H + u) * 8, by = (y * c.V + v) * 8, stride = c.Bw * 8;
                            for (int yy = 0; yy < 8; yy++)
                                for (int xx = 0; xx < 8; xx++)
                                    c.Pix[(by + yy) * stride + bx + xx] = blk[yy, xx] + 128;
                        }
            }

        var rgb = new byte[w * h * 3];
        static byte Cl(double v) => (byte)Math.Clamp((int)Math.Round(v), 0, 255);
        double Samp(Comp c, int px, int py)
        {
            int cx = Math.Min(c.Bw * 8 - 1, px * c.H / hm);
            int cy = Math.Min(c.Bh * 8 - 1, py * c.V / vm);
            return c.Pix[cy * (c.Bw * 8) + cx];
        }
        for (int py = 0; py < h; py++)
            for (int px = 0; px < w; px++)
            {
                int i = (py * w + px) * 3;
                double Y = Samp(comps[0], px, py);
                if (comps.Length == 1) { rgb[i] = rgb[i + 1] = rgb[i + 2] = Cl(Y); continue; }
                double cb = Samp(comps[1], px, py) - 128, cr = Samp(comps[2], px, py) - 128;
                rgb[i] = Cl(Y + 1.402 * cr);
                rgb[i + 1] = Cl(Y - 0.344136 * cb - 0.714136 * cr);
                rgb[i + 2] = Cl(Y + 1.772 * cb);
            }
        return (rgb, w, h);
    }

    static void Idct(double[,] src, double[,] tmp, double[,] dst)
    {
        for (int y = 0; y < 8; y++)
            for (int x = 0; x < 8; x++)
            {
                double s = 0;
                for (int u = 0; u < 8; u++) s += Cu[u] * src[y, u] * Cos[x, u];
                tmp[y, x] = s / 2;
            }
        for (int x = 0; x < 8; x++)
            for (int y = 0; y < 8; y++)
            {
                double s = 0;
                for (int v = 0; v < 8; v++) s += Cu[v] * tmp[v, x] * Cos[y, v];
                dst[y, x] = s / 2;
            }
    }
}
