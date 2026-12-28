using Microsoft.Data.Sqlite;
namespace WavWiz.Server;

/// <summary>SQLite access with numbered migrations (PRAGMA user_version) and an automatic backup before an upgrade (spec 14).</summary>
public sealed class Db
{
    private readonly string _path;
    public Db(string path) { _path = path; }
    public string Path => _path;

    public static readonly string[] Migrations =
    {
        // v1
        """
        CREATE TABLE library_root(id INTEGER PRIMARY KEY, path TEXT UNIQUE NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, last_scan_at TEXT, last_error TEXT);
        CREATE TABLE track(id INTEGER PRIMARY KEY, path TEXT UNIQUE NOT NULL, root_id INTEGER NOT NULL, size INTEGER NOT NULL, mtime INTEGER NOT NULL,
            title TEXT NOT NULL, artist TEXT NOT NULL, album_artist TEXT NOT NULL, album TEXT NOT NULL, track_no INTEGER, disc_no INTEGER,
            duration_ms INTEGER NOT NULL DEFAULT 0, codec TEXT, sample_rate INTEGER, channels INTEGER, bitrate INTEGER, genre TEXT, year INTEGER,
            added_at TEXT NOT NULL, missing INTEGER NOT NULL DEFAULT 0, search TEXT NOT NULL);
        CREATE INDEX ix_track_artist ON track(artist, album, disc_no, track_no);
        CREATE INDEX ix_track_album ON track(album, disc_no, track_no);
        CREATE INDEX ix_track_added ON track(added_at);
        CREATE TABLE playlist(id INTEGER PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE TABLE playlist_item(playlist_id INTEGER NOT NULL, position INTEGER NOT NULL, track_id INTEGER, radio_id INTEGER, PRIMARY KEY(playlist_id, position));
        CREATE TABLE radio_station(id INTEGER PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL, logo_url TEXT, genre TEXT, favorite INTEGER NOT NULL DEFAULT 0, last_ok_at TEXT);
        CREATE TABLE player(id TEXT PRIMARY KEY, name TEXT NOT NULL, machine_name TEXT, app_version TEXT, last_seen_at TEXT, token_hash TEXT, revoked INTEGER NOT NULL DEFAULT 0,
            is_server_host INTEGER NOT NULL DEFAULT 0, link_type TEXT);
        CREATE TABLE output_device(id TEXT PRIMARY KEY, kind TEXT NOT NULL, bt_address TEXT, friendly_name TEXT NOT NULL, sink_tag TEXT, is_reference INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE output_endpoint(id INTEGER PRIMARY KEY, output_device_id TEXT NOT NULL, player_id TEXT NOT NULL, win_endpoint_id TEXT NOT NULL, last_seen_at TEXT,
            connected INTEGER NOT NULL DEFAULT 0, UNIQUE(player_id, win_endpoint_id));
        CREATE TABLE zone(id INTEGER PRIMARY KEY, name TEXT NOT NULL, icon TEXT, player_id TEXT UNIQUE NOT NULL, active_output_device_id TEXT, enabled INTEGER NOT NULL DEFAULT 1,
            volume REAL NOT NULL DEFAULT 60, muted INTEGER NOT NULL DEFAULT 0, buffer_ms INTEGER, sort INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE calibration(id INTEGER PRIMARY KEY, output_device_id TEXT NOT NULL, player_id TEXT, latency_ms REAL NOT NULL, raw_latency_ms REAL, reference_device_id TEXT,
            method TEXT NOT NULL, mic_source TEXT, mic_processing TEXT, same_recording INTEGER NOT NULL DEFAULT 0, confidence REAL, win_reported_latency_ms REAL, codec TEXT,
            dsp_latency_ms REAL NOT NULL DEFAULT 0, measured_at TEXT NOT NULL, is_current INTEGER NOT NULL DEFAULT 1, notes TEXT);
        CREATE INDEX ix_cal_dev ON calibration(output_device_id, is_current);
        CREATE TABLE dsp_preset(id INTEGER PRIMARY KEY, name TEXT NOT NULL, schema_version INTEGER NOT NULL DEFAULT 1, revision INTEGER NOT NULL DEFAULT 1, source TEXT NOT NULL DEFAULT 'user',
            json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE TABLE output_device_dsp(output_device_id TEXT PRIMARY KEY, dsp_preset_id INTEGER, enabled INTEGER NOT NULL DEFAULT 1, bypass INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL);
        CREATE TABLE api_token(id INTEGER PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, token_hash TEXT UNIQUE NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT,
            revoked INTEGER NOT NULL DEFAULT 0, player_id TEXT);
        CREATE TABLE setting(key TEXT PRIMARY KEY, value_json TEXT NOT NULL);
        """,
        // v2 (0.0.2): tag-based browsing, art, cleanup. raw_* keep the file's own tags so a cleanup "alias" is reversible and never touches the files.
        """
        ALTER TABLE track ADD COLUMN raw_artist TEXT;
        ALTER TABLE track ADD COLUMN raw_album_artist TEXT;
        ALTER TABLE track ADD COLUMN folder TEXT NOT NULL DEFAULT '';
        ALTER TABLE track ADD COLUMN has_art INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE track ADD COLUMN tag_flags INTEGER NOT NULL DEFAULT 0;
        UPDATE track SET raw_artist=artist, raw_album_artist=album_artist;
        CREATE INDEX ix_track_year ON track(year);
        CREATE INDEX ix_track_genre ON track(genre);
        CREATE INDEX ix_track_folder ON track(folder);
        CREATE INDEX ix_track_albumkey ON track(album_artist, album);
        CREATE TABLE artist_alias(name TEXT PRIMARY KEY, canonical TEXT NOT NULL);
        """,
        // v3 (0.0.3): ZONES are optional named groups of devices. A device (one player = one `zone` row, kept as is) can sit in any number of zones or in none (= Unassigned).
        """
        CREATE TABLE zone_group(id INTEGER PRIMARY KEY, name TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
        CREATE TABLE zone_group_member(group_id INTEGER NOT NULL, device_id INTEGER NOT NULL, PRIMARY KEY(group_id, device_id));
        CREATE INDEX ix_zgm_device ON zone_group_member(device_id);
        """,
        // v4 (0.0.4): follow-speaker, speaker profiles, scenes, schedules, radio finder favs, tag fix jobs, CD rip jobs, remote/Tailscale notes.
        """
        CREATE TABLE speaker_profile(id INTEGER PRIMARY KEY, name TEXT NOT NULL, bt_address TEXT, output_device_id TEXT,
            volume REAL NOT NULL DEFAULT 60, delay_ms REAL, dsp_preset_id INTEGER, follow INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE INDEX ix_sp_bt ON speaker_profile(bt_address);
        CREATE INDEX ix_sp_dev ON speaker_profile(output_device_id);
        CREATE TABLE scene(id INTEGER PRIMARY KEY, name TEXT NOT NULL, icon TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE TABLE scene_member(scene_id INTEGER NOT NULL, device_id INTEGER NOT NULL, volume REAL NOT NULL DEFAULT 60, enabled INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(scene_id, device_id));
        CREATE TABLE schedule(id INTEGER PRIMARY KEY, name TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
            days TEXT NOT NULL DEFAULT '0123456', time_hm TEXT NOT NULL, action TEXT NOT NULL, payload_json TEXT NOT NULL DEFAULT '{}',
            last_run_at TEXT, created_at TEXT NOT NULL);
        CREATE TABLE radio_finder_fav(stationuuid TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL, favicon TEXT, tags TEXT, country TEXT, added_at TEXT NOT NULL);
        CREATE TABLE podcast_feed(id INTEGER PRIMARY KEY, title TEXT NOT NULL, url TEXT NOT NULL, added_at TEXT NOT NULL);
        CREATE TABLE tag_fix_job(id INTEGER PRIMARY KEY, status TEXT NOT NULL DEFAULT 'pending', write_files INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL, applied_at TEXT, undone_at TEXT, summary TEXT);
        CREATE TABLE tag_fix_item(id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL, track_id INTEGER NOT NULL,
            field TEXT NOT NULL, old_value TEXT, new_value TEXT, art_url TEXT, approved INTEGER NOT NULL DEFAULT 0, applied INTEGER NOT NULL DEFAULT 0);
        CREATE INDEX ix_tfi_job ON tag_fix_item(job_id);
        CREATE TABLE rip_job(id INTEGER PRIMARY KEY, drive TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', format TEXT NOT NULL DEFAULT 'flac',
            dest_folder TEXT, album TEXT, artist TEXT, progress REAL NOT NULL DEFAULT 0, error TEXT, created_at TEXT NOT NULL, finished_at TEXT);
        """,
        // v5 (0.2.0): "Sign in as admin" on the same token (no re-pair), which browser session owns which web speaker, and server-stored favorites.
        """
        ALTER TABLE api_token ADD COLUMN elevated INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE player ADD COLUMN owner_token_id INTEGER;
        CREATE TABLE favorite(kind TEXT NOT NULL, ref TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(kind, ref));
        """,
        // v6 (0.3.0): alarms - once-only date, "skip next", last result.
        """
        ALTER TABLE schedule ADD COLUMN once_date TEXT;
        ALTER TABLE schedule ADD COLUMN skip_until TEXT;
        ALTER TABLE schedule ADD COLUMN last_result TEXT;
        """,
        // v7 (0.3.6 K6 / K7): speaker settings profiles (named, loadable on any speaker) and a profile reference per scene device.
        """
        CREATE TABLE device_profile(id INTEGER PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE, json TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE UNIQUE INDEX ux_device_profile_name ON device_profile(name COLLATE NOCASE);
        ALTER TABLE scene_member ADD COLUMN profile_id INTEGER;
        """,
        // v8 (0.4.2): a scene also remembers the zone layout (which speakers are in which zone) and the links between zones. NULL = an older scene: applying it leaves the layout alone.
        """
        ALTER TABLE scene ADD COLUMN layout TEXT;
        """,
        // v9 (after 0.6.1): local play history (what played where; feeds "Recently played", "not played lately" smart rules and optional Last.fm).
        """
        CREATE TABLE play_history(id INTEGER PRIMARY KEY, group_id TEXT NOT NULL, kind TEXT NOT NULL, track_id INTEGER, location TEXT, title TEXT NOT NULL, artist TEXT NOT NULL, album TEXT NOT NULL,
            duration_ms INTEGER NOT NULL DEFAULT 0, started_at TEXT NOT NULL, finished_at TEXT, lastfm INTEGER NOT NULL DEFAULT 0);
        CREATE INDEX ix_play_history_started ON play_history(started_at);
        CREATE INDEX ix_play_history_track ON play_history(track_id, started_at);
        """,
        // v10 (0.6.8): CD ripper live progress, MP3 quality, year.
        """
        ALTER TABLE rip_job ADD COLUMN quality TEXT;
        ALTER TABLE rip_job ADD COLUMN detail TEXT;
        ALTER TABLE rip_job ADD COLUMN track_no INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE rip_job ADD COLUMN track_total INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE rip_job ADD COLUMN speed REAL;
        ALTER TABLE rip_job ADD COLUMN year TEXT;
        """,
        // v11 (0.8.2 library batch, phase 1): ISRC per track (playlist import matching; NULL = not read yet, '' = the file has none) and stored import reports
        // (matched / needs a look / not in your library) so a report can be re-opened from its playlist.
        """
        ALTER TABLE track ADD COLUMN isrc TEXT;
        CREATE INDEX ix_track_isrc ON track(isrc);
        CREATE TABLE playlist_import(id INTEGER PRIMARY KEY, playlist_id INTEGER NOT NULL, name TEXT NOT NULL, format TEXT NOT NULL, file_name TEXT,
            created_at TEXT NOT NULL, updated_at TEXT NOT NULL, items_json TEXT NOT NULL);
        CREATE INDEX ix_playlist_import_pl ON playlist_import(playlist_id);
        """,
        // v12 (0.8.2 library batch, phase 2): lifetime play stats per local track (play_history stays the 500-row recent list) and 0-5 star ratings.
        // Stats start from what play_history already holds. Keyed by track id (a rescan keeps a file's id, the upsert is by path).
        """
        CREATE TABLE track_stats(track_id INTEGER PRIMARY KEY, play_count INTEGER NOT NULL DEFAULT 0, skip_count INTEGER NOT NULL DEFAULT 0, last_played_at TEXT, last_skipped_at TEXT);
        INSERT INTO track_stats(track_id, play_count, last_played_at) SELECT track_id, COUNT(*), MAX(started_at) FROM play_history WHERE track_id IS NOT NULL AND kind='track' GROUP BY track_id;
        CREATE INDEX ix_track_stats_played ON track_stats(last_played_at);
        CREATE TABLE track_rating(track_id INTEGER PRIMARY KEY, stars INTEGER NOT NULL, updated_at TEXT NOT NULL);
        """,
        // v13 (0.8.2 library look): bit depth per track for the album quality badge (FLAC 24-bit / 96 kHz). NULL = not read yet or a lossy file;
        // lossless rows from before this column are re-read once by the next scan (the same pass as the ISRC re-read, so no extra pass on upgrade).
        """
        ALTER TABLE track ADD COLUMN bits INTEGER;
        """,
        // v14 (0.8.2 search / Library health / tag editor): BPM (only when the file has the tag; NULL otherwise), songs hidden from the library
        // (by path, so a rescan keeps them hidden; the file is never touched), files the scan could not read, edits kept in the database for
        // files WavWiz cannot write (a read-only share; a rescan re-applies them), and the editor's job kind + backup folder for Undo.
        """
        ALTER TABLE track ADD COLUMN bpm INTEGER;
        CREATE TABLE track_hidden(path TEXT PRIMARY KEY, title TEXT, artist TEXT, reason TEXT, hidden_at TEXT NOT NULL);
        CREATE TABLE scan_error(path TEXT PRIMARY KEY, root_id INTEGER, error TEXT NOT NULL, seen_at TEXT NOT NULL);
        CREATE TABLE tag_override(path TEXT NOT NULL, field TEXT NOT NULL, value TEXT, job_id INTEGER, PRIMARY KEY(path, field));
        ALTER TABLE tag_fix_job ADD COLUMN kind TEXT NOT NULL DEFAULT 'scan';
        ALTER TABLE tag_fix_job ADD COLUMN backup_dir TEXT;
        ALTER TABLE tag_fix_item ADD COLUMN target TEXT;
        """,
        // v15 (0.8.3): saved playlists can hold remote (Subsonic / Navidrome) songs next to local ones. remote_json = the remote song's
        // location "subsonic:{server}:{song}" plus its tags (no secret), the same shape the saved queue uses. NULL for local tracks and radio.
        """
        ALTER TABLE playlist_item ADD COLUMN remote_json TEXT;
        """,
        // v16 (Premium 0.1.0 r5): user accounts (Admin / User). Additive only: regular WavWiz (v15) opening this file ignores the new table and column.
        // secret_hash = PBKDF2 of a password or a 4-8 digit PIN (secret_kind). zones_json = zone ids a User may control ([] = every zone).
        // owner = the first admin, created from admin.password, kept in step with it. api_token.user_id = the account a session or token belongs to.
        """
        CREATE TABLE IF NOT EXISTS app_user(id INTEGER PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, secret_hash TEXT, secret_kind TEXT,
            zones_json TEXT, owner INTEGER NOT NULL DEFAULT 0, removed INTEGER NOT NULL DEFAULT 0, created_at TEXT);
        ALTER TABLE api_token ADD COLUMN user_id INTEGER;
        """,
        // v17 (Premium, HWMP-164): the last IP address each paired device / token was used from, shown to admins in
        // Settings > This server > Users > Paired devices & tokens. NULL until the device next connects after the update.
        """
        ALTER TABLE api_token ADD COLUMN last_ip TEXT;
        """,
        // v18 (Premium, HWMP-180): radio play stats for saved stations only, for the Home "Recent radio stations" row. play_count = how many times the
        // station started playing; last_played_at = when it last started (UTC). Existing stations start at 0 / NULL (never played since the update).
        // Columns on radio_station itself: removing a station removes its stats, and a station saved again later starts fresh.
        """
        ALTER TABLE radio_station ADD COLUMN play_count INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE radio_station ADD COLUMN last_played_at TEXT;
        """,
        // v19 (Jellyfin remote library): cache & pending sync state for two-way remote favorites (Audio, MusicAlbum, MusicArtist).
        """
        CREATE TABLE IF NOT EXISTS remote_favorite (
          server_id TEXT NOT NULL,
          item_id   TEXT NOT NULL,
          item_kind TEXT NOT NULL,
          meta      TEXT NOT NULL,
          is_fav    INTEGER NOT NULL,
          local_updated_at TEXT,
          remote_seen_at   TEXT,
          pending   TEXT,
          PRIMARY KEY (server_id, item_id)
        );
        CREATE INDEX IF NOT EXISTS ix_remote_favorite_pending ON remote_favorite(server_id, pending);
        """,
    };

    public SqliteConnection Open()
    {
        var c = new SqliteConnection($"Data Source={_path};Cache=Shared;Pooling=True");
        c.Open();
        using var cmd = c.CreateCommand();
        cmd.CommandText = "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=OFF; PRAGMA busy_timeout=5000;";
        cmd.ExecuteNonQuery();
        return c;
    }

    public int Version()
    {
        using var c = Open();
        return Convert.ToInt32(Scalar(c, "PRAGMA user_version"));
    }

    /// <summary>Applies pending migrations; copies the DB file to wavwiz.db.bak-vN first when upgrading an existing one.</summary>
    public void Migrate()
    {
        Directory.CreateDirectory(System.IO.Path.GetDirectoryName(System.IO.Path.GetFullPath(_path))!);
        int cur = File.Exists(_path) ? Version() : 0;
        if (cur >= Migrations.Length) return;
        if (cur > 0 && File.Exists(_path))
        {
            using (var c0 = Open()) Exec(c0, "PRAGMA wal_checkpoint(TRUNCATE)");
            File.Copy(_path, _path + $".bak-v{cur}", overwrite: true);
        }
        using var c = Open();
        for (int v = cur; v < Migrations.Length; v++)
        {
            using var tx = c.BeginTransaction();
            Exec(c, Migrations[v], tx);
            Exec(c, $"PRAGMA user_version={v + 1}", tx);
            tx.Commit();
        }
    }

    public static void Exec(SqliteConnection c, string sql, SqliteTransaction? tx = null, params (string, object?)[] p)
    {
        using var cmd = c.CreateCommand(); cmd.Transaction = tx; cmd.CommandText = sql;
        foreach (var (n, v) in p) cmd.Parameters.AddWithValue(n, v ?? DBNull.Value);
        cmd.ExecuteNonQuery();
    }

    public static object? Scalar(SqliteConnection c, string sql, params (string, object?)[] p)
    {
        using var cmd = c.CreateCommand(); cmd.CommandText = sql;
        foreach (var (n, v) in p) cmd.Parameters.AddWithValue(n, v ?? DBNull.Value);
        var r = cmd.ExecuteScalar();
        return r is DBNull ? null : r;
    }

    public static List<T> Query<T>(SqliteConnection c, string sql, Func<SqliteDataReader, T> map, params (string, object?)[] p)
    {
        using var cmd = c.CreateCommand(); cmd.CommandText = sql;
        foreach (var (n, v) in p) cmd.Parameters.AddWithValue(n, v ?? DBNull.Value);
        using var r = cmd.ExecuteReader();
        var list = new List<T>();
        while (r.Read()) list.Add(map(r));
        return list;
    }

    public List<T> Query<T>(string sql, Func<SqliteDataReader, T> map, params (string, object?)[] p) { using var c = Open(); return Query(c, sql, map, p); }
    public void Exec(string sql, params (string, object?)[] p) { using var c = Open(); Exec(c, sql, null, p); }
    public object? Scalar(string sql, params (string, object?)[] p) { using var c = Open(); return Scalar(c, sql, p); }
    public long Insert(string sql, params (string, object?)[] p) { using var c = Open(); Exec(c, sql, null, p); return Convert.ToInt64(Scalar(c, "SELECT last_insert_rowid()")); }

    public string? Setting(string key) => Scalar("SELECT value_json FROM setting WHERE key=$k", ("$k", key)) as string;
    public void DeleteSetting(string key) => Exec("DELETE FROM setting WHERE key=$k", ("$k", key));
    public void SetSetting(string key, string json) => Exec("INSERT INTO setting(key,value_json) VALUES($k,$v) ON CONFLICT(key) DO UPDATE SET value_json=$v", ("$k", key), ("$v", json));
}
