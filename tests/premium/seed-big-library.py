#!/usr/bin/env python3
"""Seeds a BIG test library (about 114,000 songs) for search-big.py: copies a test server's wavwiz.db into a new data dir and adds fake songs (no audio files).
Usage: seed-big-library.py <src-data-dir> <dest-data-dir>. Then start a second test server on :47920 with that data dir (server.json ports 47920..47926, discovery/airplay off)."""
import sqlite3, random, os, shutil, sys
src, dst = sys.argv[1], sys.argv[2]; os.makedirs(dst, exist_ok=True)
s = sqlite3.connect(src + '/wavwiz.db'); p = dst + '/wavwiz.db'
if os.path.exists(p): os.remove(p)
d = sqlite3.connect(p); s.backup(d); s.close()
random.seed(7)
W = "love night black blue heart fire dream road time light rain world star home man girl sun moon sky wild young dark gold river city angel soul rock song summer winter blood ghost king queen day way life dance baby easy storm crazy lonely sweet paper glass iron silver stone shadow mirror garden ocean mountain highway electric midnight morning forever remember change running falling burning".split()
def name(n): return ' '.join(random.choice(W) for _ in range(n)).title()
artists = [name(random.choice([1, 2, 2, 3])) for _ in range(2500)]; rows = []; tid = 1000
for ai, a in enumerate(artists):
    for al in range(random.choice([2, 3, 4, 5])):
        alb = name(random.choice([1, 2, 3])); yr = random.randint(1970, 2024)
        for t in range(1, random.choice([10, 12, 14, 16]) + 1):
            title = name(random.choice([1, 2, 3, 4])); tid += 1; folder = '/seed/%d/%s/%s' % (ai, a, alb)
            rows.append((tid, '%s/%02d-%d.flac' % (folder, t, tid), 1, 1000, 1, title, a, a, alb, t, None, random.randint(120000, 400000), 'FLAC', 44100, 2, 900, 'Rock', yr, '2026-11-%02dT10:00:00+00:00' % random.randint(1, 28), 0, (title + ' ' + a + ' ' + a + ' ' + alb + ' ').lower(), a, a, folder, 0, 24, '', 16, None))
d.executemany('insert into track(id,path,root_id,size,mtime,title,artist,album_artist,album,track_no,disc_no,duration_ms,codec,sample_rate,channels,bitrate,genre,year,added_at,missing,search,raw_artist,raw_album_artist,folder,has_art,tag_flags,isrc,bits,bpm) values (%s)' % ','.join('?' * 29), rows)
d.commit(); print(len(rows), 'songs added;', d.execute('select count(*) from track').fetchone()[0], 'in total')
