using System.Text.Json;
using Microsoft.Data.Sqlite;
using WavWiz.Server.Zones;

namespace WavWiz.Server.Features;

/// <summary>Automatic first-start upgrade from classic WavWiz (0.8.4).
/// Supports in-place upgrades (the new app uses C:\ProgramData\WavWiz / /var/lib/wavwiz directly):
/// detects an existing classic wavwiz.db that has no queues.v2 yet, saves an untouched safety backup
/// before Db.Migrate() runs, then after Db.Migrate() converts classic per-zone saved queues into
/// queues.v2 via <see cref="ClassicQueueImport.Convert(Db, bool)"/> with 1:1 track ID preservation.
/// Also supports migrating from an explicit WAVWIZ_CLASSIC_DATA_DIR into an empty data directory.</summary>
public static class ClassicUpgrade
{
    public const string MarkerFileName = "classic-upgrade.json";

    public sealed record Context(string SourceDir, string SourceDbPath, string? SafetyBackupPath, bool InPlace);

    public sealed record Summary(
        string UpgradedAtUtc,
        string SourceDir,
        string? SafetyBackupPath,
        bool InPlace,
        int QueuesCreated,
        string[] QueueNames,
        int SongsKept,
        int SongsDropped,
        int RadioKept);

    static bool SamePath(string a, string b)
    {
        try { a = Path.GetFullPath(a).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar); } catch { }
        try { b = Path.GetFullPath(b).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar); } catch { }
        return string.Equals(a, b, OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal);
    }

    /// <summary>Inspects a SQLite database read-only to see if it is a classic 0.8.4 database
    /// (has existing data/settings and no non-empty queues.v2 setting yet).</summary>
    public static bool IsClassicDatabase(string dbPath)
    {
        if (!File.Exists(dbPath)) return false;
        try { if (new FileInfo(dbPath).Length == 0) return false; } catch { return false; }
        try
        {
            using var c = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = dbPath, Mode = SqliteOpenMode.ReadOnly }.ToString());
            c.Open();
            using var chk = c.CreateCommand();
            chk.CommandText = "SELECT name FROM sqlite_master WHERE type='table' AND name='setting'";
            if (chk.ExecuteScalar() == null) return false;

            using var q = c.CreateCommand();
            q.CommandText = "SELECT value_json FROM setting WHERE key=$k";
            q.Parameters.AddWithValue("$k", QueueService.StateKey);
            var qVal = q.ExecuteScalar() as string;
            if (!string.IsNullOrWhiteSpace(qVal) && qVal.Trim() is not ("[]" or "null")) return false;

            // Must have at least some classic state (zones, speakers, tracks, radio, or admin password)
            using var has = c.CreateCommand();
            has.CommandText =
                "SELECT (SELECT COUNT(*) FROM setting) + " +
                "COALESCE((SELECT COUNT(*) FROM zone), 0) + " +
                "COALESCE((SELECT COUNT(*) FROM zone_group), 0) + " +
                "COALESCE((SELECT COUNT(*) FROM track), 0)";
            var count = Convert.ToInt64(has.ExecuteScalar() ?? 0);
            return count > 0;
        }
        catch
        {
            return false;
        }
    }

    /// <summary>Step 1 (before Db is opened):
    /// - In-place: if cfg.DbPath already exists and is a classic 0.8.4 DB (no queues.v2, no marker),
    ///   copy wavwiz.db (+ WAL/SHM) to a safety backup folder before Db.Migrate() modifies anything.
    /// - Cross-folder: if cfg.DbPath does not exist yet and WAVWIZ_CLASSIC_DATA_DIR points to a classic
    ///   data folder, copy wavwiz.db, tls/, and art/ into cfg.DataDir leaving the source untouched.</summary>
    public static Context? PrepareFromClassic(ServerConfig cfg, Action<string>? log = null)
    {
        if (Environment.GetEnvironmentVariable("WAVWIZ_SKIP_CLASSIC_UPGRADE") == "1") return null;
        var marker = Path.Combine(cfg.DataDir, MarkerFileName);
        if (File.Exists(marker)) return null;

        // Case A: In-place upgrade of existing classic wavwiz.db in cfg.DataDir (C:\ProgramData\WavWiz or /var/lib/wavwiz)
        if (File.Exists(cfg.DbPath))
        {
            if (!IsClassicDatabase(cfg.DbPath)) return null;
            string? backupDir = null;
            try
            {
                var stamp = DateTime.Now.ToString("yyyyMMdd-HHmmss");
                backupDir = Path.Combine(cfg.DataDir, "backups", "pre-upgrade-0.8.4-" + stamp);
                int n = 1;
                while (Directory.Exists(backupDir)) { backupDir = Path.Combine(cfg.DataDir, "backups", $"pre-upgrade-0.8.4-{stamp}-{n}"); n++; }
                Directory.CreateDirectory(backupDir);
                File.Copy(cfg.DbPath, Path.Combine(backupDir, "wavwiz.db"), overwrite: false);
                foreach (var suffix in new[] { "-wal", "-shm" })
                {
                    var side = cfg.DbPath + suffix;
                    if (File.Exists(side)) File.Copy(side, Path.Combine(backupDir, "wavwiz.db" + suffix), overwrite: true);
                }
                var srvJson = Path.Combine(cfg.DataDir, "server.json");
                if (File.Exists(srvJson)) File.Copy(srvJson, Path.Combine(backupDir, "server.json"), overwrite: true);
                log?.Invoke($"upgrade: saved pre-upgrade 0.8.4 safety backup to {backupDir}");
            }
            catch (Exception e)
            {
                log?.Invoke($"upgrade: warning - could not create in-place safety backup: {e.Message}");
                backupDir = null;
            }
            return new Context(cfg.DataDir, cfg.DbPath, backupDir, InPlace: true);
        }

        // Case B: Explicit cross-folder classic data dir override (WAVWIZ_CLASSIC_DATA_DIR)
        var env = Environment.GetEnvironmentVariable("WAVWIZ_CLASSIC_DATA_DIR");
        if (string.IsNullOrWhiteSpace(env)) return null;
        var classicDir = env.Trim();
        if (!Directory.Exists(classicDir) || SamePath(classicDir, cfg.DataDir)) return null;

        var classicDb = Path.Combine(classicDir, "wavwiz.db");
        if (!File.Exists(classicDb)) return null;
        try { if (new FileInfo(classicDb).Length == 0) return null; } catch { return null; }

        try
        {
            Directory.CreateDirectory(cfg.DataDir);
            File.Copy(classicDb, cfg.DbPath, overwrite: false);
            foreach (var suffix in new[] { "-wal", "-shm" })
            {
                var side = classicDb + suffix;
                if (File.Exists(side)) File.Copy(side, cfg.DbPath + suffix, overwrite: true);
            }
            CopyDirMissing(Path.Combine(classicDir, "tls"), Path.Combine(cfg.DataDir, "tls"));
            var dstArt = Path.Combine(cfg.DataDir, "art");
            if (!Directory.Exists(dstArt)) CopyDirMissing(Path.Combine(classicDir, "art"), dstArt);
            log?.Invoke($"upgrade: copied classic WavWiz data from {classicDir} into {cfg.DataDir} (original left intact)");
            return new Context(classicDir, classicDb, classicDir, InPlace: false);
        }
        catch (Exception e)
        {
            log?.Invoke($"upgrade: could not copy classic WavWiz data from {classicDir}: {e.Message}");
            foreach (var suffix in new[] { "", "-wal", "-shm" })
            {
                try { if (File.Exists(cfg.DbPath + suffix)) File.Delete(cfg.DbPath + suffix); } catch { }
            }
            return null;
        }
    }

    /// <summary>Step 2 (right after Db.Migrate()): convert classic per-zone saved queues into queues.v2
    /// using 1:1 track ID mapping, and write classic-upgrade.json so migration runs only once.</summary>
    public static Summary? CompleteMigration(Db db, ServerConfig cfg, Context? ctx, Action<string>? log = null)
    {
        if (ctx == null) return null;
        ClassicQueueImport.Report rep;
        var existingQueues = db.Setting(QueueService.StateKey);
        if (string.IsNullOrWhiteSpace(existingQueues) || existingQueues.Trim() is "[]" or "null")
        {
            rep = ClassicQueueImport.Convert(db, sameLibrary: true);
        }
        else
        {
            rep = new ClassicQueueImport.Report { ClassicLibraryFound = true, ClassicLibrary = db.Path };
        }

        var summary = new Summary(
            DateTimeOffset.UtcNow.ToString("O"),
            ctx.SourceDir,
            ctx.SafetyBackupPath,
            ctx.InPlace,
            rep.Queues.Count,
            rep.Queues.ToArray(),
            rep.SongsKept,
            rep.SongsDropped,
            rep.RadioKept);

        try
        {
            var marker = Path.Combine(cfg.DataDir, MarkerFileName);
            File.WriteAllText(marker, JsonSerializer.Serialize(summary, new JsonSerializerOptions { WriteIndented = true }));
        }
        catch { }

        log?.Invoke($"upgrade: classic WavWiz upgrade complete ({(ctx.InPlace ? "in-place" : "copied")}): {summary.QueuesCreated} queue(s), {summary.SongsKept} song(s), {summary.RadioKept} radio station(s) carried over");
        return summary;
    }

    static void CopyDirMissing(string src, string dst)
    {
        if (!Directory.Exists(src)) return;
        Directory.CreateDirectory(dst);
        foreach (var file in Directory.GetFiles(src))
        {
            var target = Path.Combine(dst, Path.GetFileName(file));
            if (!File.Exists(target)) File.Copy(file, target, overwrite: false);
        }
        foreach (var dir in Directory.GetDirectories(src))
        {
            CopyDirMissing(dir, Path.Combine(dst, Path.GetFileName(dir)));
        }
    }
}
