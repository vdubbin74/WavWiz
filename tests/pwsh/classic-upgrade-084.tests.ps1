<#
 Targeted PowerShell tests for the in-place upgrade over WavWiz 0.8.4 (all names = WavWiz, classic ports, pre-write safety backup).
 Runs the real installer/scripts/*.ps1 on Linux under pwsh with the fake Windows tool shims (tests/pwsh/fixtures).
#>
$ErrorActionPreference = 'Stop'
$repo = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$scripts = Join-Path $repo 'installer/scripts'
. (Join-Path $scripts 'lib.ps1')
$script:pass = 0; $script:fail = 0
function Test([string]$name, [scriptblock]$body) {
    try { & $body; $script:pass++; Write-Host "  ok   $name" } catch { $script:fail++; Write-Host "  FAIL $name :: $($_.Exception.Message)" -ForegroundColor Red }
}
function Eq($actual, $expected, [string]$what = '') { if ("$actual" -cne "$expected") { throw "$what`n    expected: $expected`n    actual  : $actual" } }
function Has([string]$text, [string]$needle, [string]$what = '') { if ($text.IndexOf($needle, [StringComparison]::Ordinal) -lt 0) { throw "$what missing '$needle' in:`n$text" } }
function HasNot([string]$text, [string]$needle, [string]$what = '') { if ($text.IndexOf($needle, [StringComparison]::Ordinal) -ge 0) { throw "$what unexpected '$needle' in:`n$text" } }

$pwsh = (Get-Command pwsh).Source
$fx = Join-Path $PSScriptRoot 'fixtures'
$lanIp = '192.168.77.5'
$sandboxes = New-Object System.Collections.Generic.List[string]

$free = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0); $free.Start(); $probePort = $free.LocalEndpoint.Port; $free.Stop()
$listener = [System.Net.HttpListener]::new(); $listener.Prefixes.Add("http://127.0.0.1:$probePort/"); $listener.Start()
$lps = [powershell]::Create(); [void]$lps.AddScript({ param($l) while ($l.IsListening) { try { $c = $l.GetContext(); $b = [Text.Encoding]::UTF8.GetBytes('{"beta":true}'); $c.Response.OutputStream.Write($b, 0, $b.Length); $c.Response.Close() } catch { break } } }).AddArgument($listener); [void]$lps.BeginInvoke()
$probeUrl = "http://127.0.0.1:$probePort/api/v1/auth/state"

function New-UpgradeSandbox {
    $root = Join-Path ([IO.Path]::GetTempPath()) ('ww-up084-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
    $sb = @{
        Root = $root; PD = (Join-Path $root 'pd')
        App = (Join-Path $root 'pf/WavWiz')
        State = (Join-Path $root 'state'); Shim = (Join-Path $root 'shim'); Fallback = (Join-Path $root 'desktop')
    }
    foreach ($d in $sb.PD, $sb.App, $sb.State, $sb.Shim, $sb.Fallback, (Join-Path $sb.Root 'pf'), (Join-Path $sb.Root 'pub/Desktop')) { New-Item -ItemType Directory -Force -Path $d | Out-Null }
    Copy-Item (Join-Path $fx 'fake-sc.sh') (Join-Path $sb.Shim 'sc.exe'); Copy-Item (Join-Path $fx 'fake-netsh.sh') (Join-Path $sb.Shim 'netsh.exe')
    foreach ($t in 'icacls.exe', 'taskkill.exe') { Copy-Item (Join-Path $fx 'fake-tool.sh') (Join-Path $sb.Shim $t) }
    & chmod +x (Join-Path $sb.Shim 'sc.exe') (Join-Path $sb.Shim 'netsh.exe') (Join-Path $sb.Shim 'icacls.exe') (Join-Path $sb.Shim 'taskkill.exe')
    $sb.Data = Join-Path $sb.PD 'WavWiz'
    New-Item -ItemType Directory -Force -Path (Join-Path $sb.App 'Server/ffmpeg'), (Join-Path $sb.App 'Server/wwwroot'), (Join-Path $sb.App 'Player'), (Join-Path $sb.App 'scripts') | Out-Null
    foreach ($f in 'Server/wavwiz-server.exe', 'Server/ffmpeg/ffmpeg.exe', 'Server/wwwroot/index.html', 'Player/wavwiz-player.exe') { Set-Content (Join-Path $sb.App $f) 'fake' }
    $sandboxes.Add($root)
    return $sb
}

function Invoke-SetupInSandbox($sb, [hashtable]$p = @{}) {
    $done = Join-Path $sb.State 'setup.done'; Remove-Item $done -ErrorAction SilentlyContinue
    $a = @('-NoProfile', '-NonInteractive', '-File', (Join-Path $scripts 'setup.ps1'), '-Root', $sb.App, '-DoneFile', $done)
    foreach ($k in $p.Keys) { if ($null -ne $p[$k] -and "$($p[$k])" -ne '') { $a += "-$k"; $a += "$($p[$k])" } }
    $psi = New-Object Diagnostics.ProcessStartInfo; $psi.FileName = $pwsh; $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true; $psi.RedirectStandardInput = $true
    foreach ($x in $a) { $psi.ArgumentList.Add($x) }
    $envs = @{
        ProgramData = $sb.PD; WAVWIZ_TEST_HOST = 'shim'; WAVWIZ_TEST_SHIMDIR = $sb.Shim; WAVWIZ_TEST_STATE = $sb.State
        WAVWIZ_TEST_LANIP = $lanIp; WAVWIZ_TEST_POWERSHELL = $pwsh; WAVWIZ_TEST_PROBE_URL = $probeUrl
        WAVWIZ_TEST_PROBE_TIMEOUT = '4'; WAVWIZ_TEST_FALLBACKDIR = $sb.Fallback; WAVWIZ_TEST_WEBVIEW2 = 'present'
        ProgramFiles = (Join-Path $sb.Root 'pf'); PUBLIC = (Join-Path $sb.Root 'pub')
    }
    foreach ($k in $envs.Keys) { $psi.Environment[$k] = $envs[$k] }
    $proc = [Diagnostics.Process]::Start($psi); $so = $proc.StandardOutput.ReadToEndAsync(); $se = $proc.StandardError.ReadToEndAsync(); $proc.StandardInput.Close()
    if (-not $proc.WaitForExit(120000)) { try { $proc.Kill($true) } catch { }; throw 'timed out' }
    $dc = $null; if (Test-Path $done) { $dc = (Get-Content $done -Raw).Trim() }
    return [pscustomobject]@{ ExitCode = $proc.ExitCode; Output = $so.Result + $se.Result; Done = $dc }
}

try {
    Test 'every shipped .ps1 is pure ASCII' {
        foreach ($f in Get-ChildItem (Join-Path $scripts '*.ps1')) {
            $bad = @([IO.File]::ReadAllBytes($f.FullName) | Where-Object { $_ -gt 127 }).Count
            if ($bad) { throw "$($f.Name) has $bad non-ASCII bytes" }
        }
    }

    Test 'in-place upgrade over 0.8.4 copies ProgramData\WavWiz aside BEFORE writing install.log, keeps WavWizServer, cleans legacy Premium ARP/service, uses classic ports' {
        $sb = New-UpgradeSandbox
        New-Item -ItemType Directory -Force -Path $sb.Data | Out-Null
        Set-Content (Join-Path $sb.Data 'wavwiz.db') 'CLASSIC-084-DB-BYTES'
        Set-Content (Join-Path $sb.Data 'server.json') '{"bindAddress":"192.168.77.5","httpPort":47800,"httpsPort":47443,"audioPort":47801,"clockPort":47802,"serverName":"House Music"}'
        # Seed existing service state in fake-sc.sh ($WAVWIZ_TEST_STATE/svc.state)
        Set-Content (Join-Path $sb.State 'svc.state') 'STOPPED'
        $regFile = Join-Path $sb.State 'registry.txt'
        Set-Content $regFile @(
            "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{B5C2D7E1-4F3A-4B8E-9C61-57415657495A}_is1|DisplayName|WavWiz (BETA)"
            "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{6E0F3C2A-91B4-4D7E-A5C8-57505245504D}_is1|DisplayName|WavWiz Premium (BETA)"
        )

        $r = Invoke-SetupInSandbox $sb @{ Role = 'both' }
        Eq $r.ExitCode 0 "setup exit code: $($r.Output)"
        Eq $r.Done '0' 'setup done file'

        # 1) Safety backup created BEFORE install.log was written into ProgramData\WavWiz!
        $backups = @(Get-ChildItem -LiteralPath $sb.PD -Directory -Filter 'WavWiz-backup-0.8.4-*')
        Eq $backups.Count 1 'expected exactly one safety backup folder'
        Eq (Get-Content (Join-Path $backups[0].FullName 'wavwiz.db') -Raw).Trim() 'CLASSIC-084-DB-BYTES' 'backup has exact 0.8.4 wavwiz.db'
        Eq (Test-Path (Join-Path $backups[0].FullName 'install.log')) $false 'backup was taken BEFORE install.log was written'

        # 2) WavWizServer is running and legacy WavWizPremiumServer was cleaned up
        Eq (Get-Content (Join-Path $sb.State 'svc.state') -Raw).Trim() 'RUNNING' 'WavWizServer running'
        $calls = Get-Content (Join-Path $sb.State 'calls.log') -Raw
        Has $calls 'sc.exe delete WavWizPremiumServer' 'legacy WavWizPremiumServer deleted'
        Has $calls 'sc.exe start WavWizServer' 'WavWizServer started'

        # 3) Classic AppId kept; legacy Premium ARP entry removed
        $regAfter = Get-Content $regFile -Raw
        Has $regAfter '{B5C2D7E1-4F3A-4B8E-9C61-57415657495A}_is1' 'classic WavWiz ARP kept'
        HasNot $regAfter '{6E0F3C2A-91B4-4D7E-A5C8-57505245504D}_is1' 'legacy Premium ARP removed'

        # 4) server.json preserved with classic ports
        $cfg = (Get-Content (Join-Path $sb.Data 'server.json') -Raw) | ConvertFrom-Json
        Eq $cfg.bindAddress '192.168.77.5' 'bindAddress preserved'
        Eq $cfg.serverName 'House Music' 'serverName preserved'
        Eq $cfg.httpPort 47800 'httpPort'
        Eq $cfg.httpsPort 47443 'httpsPort'
        Eq $cfg.audioPort 47801 'audioPort'
        Eq $cfg.clockPort 47802 'clockPort'

        # 5) Firewall rules use plain WavWiz names & classic ports including 47811 DACP
        $rules = Get-Content (Join-Path $sb.State 'rules.txt') -Raw
        Has $rules 'name=WavWiz Server (web, audio, clock)' 'plain WavWiz firewall rule'
        Has $rules 'localport=47800,47443,47801' 'classic TCP ports'
        Has $rules 'localport=47802,47803,5353' 'classic UDP ports'
        Has $rules 'name=WavWiz AirPlay speaker buttons (DACP)' 'plain DACP rule'
        Has $rules 'localport=47811' 'DACP port 47811'
        HasNot $rules 'WavWiz Premium' 'no Premium firewall rules added'
    }

    Test 'fresh install with no existing data installs cleanly in ProgramData\WavWiz on classic ports' {
        $sb = New-UpgradeSandbox
        $r = Invoke-SetupInSandbox $sb @{ Role = 'both'; LanIp = $lanIp }
        Eq $r.ExitCode 0 "fresh setup exit code: $($r.Output)"
        Eq $r.Done '0' 'fresh setup done file'
        $cfg = (Get-Content (Join-Path $sb.Data 'server.json') -Raw) | ConvertFrom-Json
        Eq $cfg.httpPort 47800 'fresh httpPort'
        Eq $cfg.httpsPort 47443 'fresh httpsPort'
        Eq $cfg.audioPort 47801 'fresh audioPort'
        Eq $cfg.clockPort 47802 'fresh clockPort'
        $pdef = (Get-Content (Join-Path $sb.Data 'player-defaults.json') -Raw) | ConvertFrom-Json
        Eq $pdef.httpPort 47800 'player httpPort'
        Eq $pdef.audioPort 47801 'player audioPort'
        $backups = @(Get-ChildItem -LiteralPath $sb.PD -Directory -Filter 'WavWiz-backup-0.8.4-*')
        Eq $backups.Count 0 'no backup created on fresh install'
    }
}
finally {
    try { $listener.Stop(); $lps.Dispose() } catch { }
    foreach ($d in $sandboxes) { try { Remove-Item -LiteralPath $d -Recurse -Force -ErrorAction SilentlyContinue } catch { } }
}

Write-Host "RESULT: $($script:pass) passed, $($script:fail) failed"
if ($script:fail -gt 0) { exit 1 }
exit 0
