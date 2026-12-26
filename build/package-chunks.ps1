<#
.SYNOPSIS  Copies the installer to <OutDir>/WavWiz-Setup-<ver>.exe and splits it into 8,000,000-byte chunks in <OutDir>/wavwiz-chunks-<ver>/ (WavWiz-Setup-<ver>.exe.chunkNN),
           writes SHA256SUMS + README-REJOIN.txt, then REJOINS the chunks and verifies the SHA-256 equals the original's. Pure .NET (works on Linux and Windows PowerShell 5.1).
#>
[CmdletBinding()]
param([string]$OutDir = '/workspace', [string]$ChunkDirName = 'wavwiz-chunks-012', [int]$ChunkSize = 8000000)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib.ps1')
$root = Get-RepoRoot; $ver = Get-WavWizVersion; $name = "WavWiz-Setup-$ver.exe"
$src = Join-Path $root "dist/release/$name"; if (-not (Test-Path $src)) { Stop-Build "$src not found - run build/make-installer.ps1 first." }
$full = Join-Path $OutDir $name; Copy-Item $src $full -Force
$cdir = Join-Path $OutDir $ChunkDirName; if (Test-Path $cdir) { Remove-Item -Recurse -Force $cdir }; New-Item -ItemType Directory -Force -Path $cdir | Out-Null
$sha = Get-Sha256 $full; $len = (Get-Item $full).Length
$in = [IO.File]::OpenRead($full); $buf = New-Object byte[] $ChunkSize; $i = 0; $lines = @()
try {
    while ($true) {
        $n = 0; while ($n -lt $ChunkSize) { $r = $in.Read($buf, $n, $ChunkSize - $n); if ($r -le 0) { break }; $n += $r }
        if ($n -le 0) { break }
        $cn = '{0}.chunk{1:D2}' -f $name, $i; $cp = Join-Path $cdir $cn
        $fs = [IO.File]::Create($cp); try { $fs.Write($buf, 0, $n) } finally { $fs.Dispose() }
        $lines += ('{0}  {1}' -f (Get-Sha256 $cp), $cn); $i++
        if ($n -lt $ChunkSize) { break }
    }
} finally { $in.Dispose() }
$lines += ('{0}  {1}' -f $sha, $name)
($lines -join "`n") + "`n" | Set-Content (Join-Path $cdir 'SHA256SUMS') -Encoding ascii -NoNewline
@"
WavWiz (BETA) $ver - installer in $i chunk(s) of $ChunkSize bytes (the last one is smaller).

Rejoin (any of these), then check the hash against SHA256SUMS (last line):

  Windows (Command Prompt, in this folder):
      copy /b $name.chunk00+$name.chunk01+... $name         (list every chunk in order; chunk00 first)
  Windows PowerShell:
      Get-ChildItem '$name.chunk*' | Sort-Object Name | ForEach-Object { [IO.File]::ReadAllBytes(`$_.FullName) } | Set-Content -Encoding Byte $name     (slow for big files; the copy /b way is better)
  Linux / macOS:
      cat $name.chunk* > $name
  Check:
      Windows:  certutil -hashfile $name SHA256       Linux: sha256sum $name
  Expected SHA-256 of the joined file: $sha   ($len bytes)

The installer is UNSIGNED (Windows SmartScreen may warn) and has not been run on Windows yet.
"@ | Set-Content (Join-Path $cdir 'README-REJOIN.txt') -Encoding ascii
# verify: rejoin in name order (chunk00, chunk01, ...) and compare
$tmp = Join-Path $OutDir 'rejoin-check.tmp'; if (Test-Path $tmp) { Remove-Item $tmp -Force }
$out = [IO.File]::Create($tmp)
try { foreach ($c in (Get-ChildItem -LiteralPath $cdir -Filter "$name.chunk*" | Sort-Object Name)) { $b = [IO.File]::ReadAllBytes($c.FullName); $out.Write($b, 0, $b.Length) } } finally { $out.Dispose() }
$rj = Get-Sha256 $tmp; $rl = (Get-Item $tmp).Length; Remove-Item $tmp -Force
if ($rj -ne $sha -or $rl -ne $len) { Stop-Build "REJOIN MISMATCH: $rj ($rl bytes) vs $sha ($len bytes)" }
Write-Host ("`nInstaller : {0}`n  size    : {1:N0} bytes`n  sha256  : {2}`nChunks    : {3} in {4}`nRejoin    : VERIFIED, sha256 identical ({5})" -f $full, $len, $sha, $i, $cdir, $rj) -ForegroundColor Green
