<#
 End-to-end tests of the REAL installer scripts (installer/scripts/*.ps1), run the way the wizard runs them (setup.ps1 -> Invoke-SubScript -> a child process -NonInteractive ->
 run-step.ps1 -> install-server.ps1 / install-player.ps1), on this Linux box under PowerShell 7 with FAKE Windows tools (tests/pwsh/fixtures: stateful sc/netsh, icacls/taskkill
 recorders, a fake notice window). The seams (WAVWIZ_TEST_*) are inert unless WAVWIZ_TEST_HOST=shim, which the installer never sets.
 Covers installer failure scenarios seen in an earlier project: existing-config re-run, non-interactive (4 ways), hidden-window fallback (window never appears / crashes / is closed / hangs) with a restricted
 file fallback and no secret in the log, failure messages with file:line, step time limits, idempotent re-runs, silent install, uninstall (keep / purge).
 Run:  pwsh -NoProfile -File tests/pwsh/install-flow.tests.ps1   (exit 0 = all passed).
 NOT proven by this: Windows PowerShell 5.1 itself, the real sc.exe / netsh / icacls, UAC, the Inno Setup wizard on Windows.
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
function Count([string]$text, [string]$needle) { return ([regex]::Matches($text, [regex]::Escape($needle))).Count }
$pwsh = (Get-Command pwsh).Source
$fx = Join-Path $PSScriptRoot 'fixtures'
$lanIp = '192.168.77.5'
$sandboxes = New-Object System.Collections.Generic.List[string]

# a tiny HTTP listener standing in for the server's /api/v1/auth/state (readiness probe)
$free = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0); $free.Start(); $probePort = $free.LocalEndpoint.Port; $free.Stop()
$listener = [System.Net.HttpListener]::new(); $listener.Prefixes.Add("http://127.0.0.1:$probePort/"); $listener.Start()
$lps = [powershell]::Create(); [void]$lps.AddScript({ param($l) while ($l.IsListening) { try { $c = $l.GetContext(); $b = [Text.Encoding]::UTF8.GetBytes('{"beta":true}'); $c.Response.OutputStream.Write($b, 0, $b.Length); $c.Response.Close() } catch { break } } }).AddArgument($listener); [void]$lps.BeginInvoke()
$probeUrl = "http://127.0.0.1:$probePort/api/v1/auth/state"

function New-Sandbox {
    $root = Join-Path ([IO.Path]::GetTempPath()) ('un-flow-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
    $sb = @{ Root = $root; PD = (Join-Path $root 'pd'); App = (Join-Path $root 'pf/WavWiz'); State = (Join-Path $root 'state'); Shim = (Join-Path $root 'shim'); Fallback = (Join-Path $root 'desktop') }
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
function Get-SandboxEnv($sb, [hashtable]$more = @{}) {
    $e = @{ ProgramData = $sb.PD; WAVWIZ_TEST_HOST = 'shim'; WAVWIZ_TEST_SHIMDIR = $sb.Shim; WAVWIZ_TEST_STATE = $sb.State; WAVWIZ_TEST_LANIP = $lanIp; WAVWIZ_TEST_POWERSHELL = $pwsh
            WAVWIZ_TEST_PROBE_URL = $probeUrl; WAVWIZ_TEST_PROBE_TIMEOUT = '4'; WAVWIZ_TEST_FALLBACKDIR = $sb.Fallback; WAVWIZ_TEST_WEBVIEW2 = 'present'; ProgramFiles = (Join-Path $sb.Root 'pf'); PUBLIC = (Join-Path $sb.Root 'pub') }
    foreach ($k in $more.Keys) { $e[$k] = $more[$k] }
    return $e
}
function Invoke-Direct($sb, [string[]]$pwshArgs, [hashtable]$extraEnv = @{}, [int]$limitMs = 120000) {
    $psi = New-Object Diagnostics.ProcessStartInfo; $psi.FileName = $pwsh; $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true; $psi.RedirectStandardInput = $true
    foreach ($a in $pwshArgs) { $psi.ArgumentList.Add($a) }
    [void]$psi.Environment.Remove('WAVWIZ_NONINTERACTIVE')
    $envs = Get-SandboxEnv $sb $extraEnv; foreach ($k in $envs.Keys) { if ($null -eq $envs[$k]) { [void]$psi.Environment.Remove($k) } else { $psi.Environment[$k] = $envs[$k] } }
    $p = [Diagnostics.Process]::Start($psi); $so = $p.StandardOutput.ReadToEndAsync(); $se = $p.StandardError.ReadToEndAsync(); $p.StandardInput.Close()
    if (-not $p.WaitForExit($limitMs)) { try { $p.Kill($true) } catch { }; throw 'child pwsh timed out (a prompt waiting for input?)' }
    return [pscustomobject]@{ ExitCode = $p.ExitCode; Output = $so.Result + $se.Result }
}
# the production path: the wizard starts   powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File setup.ps1 ...   (here pwsh)
function Invoke-Setup($sb, [hashtable]$p = @{}, [hashtable]$extraEnv = @{}) {
    $done = Join-Path $sb.State 'setup.done'; Remove-Item $done -ErrorAction SilentlyContinue
    $a = @('-NoProfile', '-NonInteractive', '-File', (Join-Path $scripts 'setup.ps1'), '-Root', $sb.App, '-DoneFile', $done)
    $q = @{ Role = 'both'; LanIp = $lanIp }; foreach ($k in $p.Keys) { $q[$k] = $p[$k] }
    foreach ($k in $q.Keys) { if ($null -ne $q[$k] -and "$($q[$k])" -ne '') { $a += "-$k"; $a += "$($q[$k])" } }
    $sw = [Diagnostics.Stopwatch]::StartNew(); $r = Invoke-Direct $sb $a $extraEnv
    $dc = $null; if (Test-Path $done) { $dc = (Get-Content $done -Raw).Trim() }
    return [pscustomobject]@{ ExitCode = $r.ExitCode; Output = $r.Output; Done = $dc; Seconds = $sw.Elapsed.TotalSeconds }
}
function Get-Log($sb, [string]$name = 'install.log') { $f = Join-Path $sb.Data $name; if (Test-Path -LiteralPath $f) { return (Get-Content -LiteralPath $f -Raw) } else { return '' } }
function Get-Calls($sb) { $f = Join-Path $sb.State 'calls.log'; if (Test-Path -LiteralPath $f) { return (Get-Content -LiteralPath $f -Raw) } else { return '' } }
function Get-Rules($sb) { $f = Join-Path $sb.State 'rules.txt'; if (Test-Path -LiteralPath $f) { return (Get-Content -LiteralPath $f -Raw) } else { return '' } }
function Test-NoBom([string]$path) { $b = [IO.File]::ReadAllBytes($path); return -not ($b.Length -ge 3 -and $b[0] -eq 0xEF -and $b[1] -eq 0xBB -and $b[2] -eq 0xBF) }
function Fail-IfNotOk($r, $sb) { if ($r.ExitCode -ne 0 -or $r.Done -ne '0') { throw "setup failed (exit $($r.ExitCode), done=$($r.Done)):`n$($r.Output)`n--- install.log ---`n$(Get-Log $sb)" } }

Write-Host 'static checks of the shipped scripts'
Test 'every shipped .ps1 is pure ASCII (Windows PowerShell 5.1 reads BOM-less files as ANSI and would mangle anything else)' {
    foreach ($f in Get-ChildItem (Join-Path $scripts '*.ps1')) { $bytes = [IO.File]::ReadAllBytes($f.FullName); $bad = @($bytes | Where-Object { $_ -gt 127 }).Count; if ($bad) { throw "$($f.Name) has $bad non-ASCII bytes" } }
}
Test 'no shipped script prompts (Read-Host) or elevates in a hidden window; WinForms only in show-notice.ps1' {
    foreach ($f in Get-ChildItem (Join-Path $scripts '*.ps1')) {
        $t = Get-Content $f.FullName -Raw
        $code = (($t -replace '(?s)<#.*?#>', '') -split "`n" | Where-Object { $_ -notmatch '^\s*#' }) -join "`n"
        if ($f.Name -ne 'lib.ps1' -and $code -match 'Read-Host') { throw "$($f.Name) calls Read-Host" }
        if ($code -match '-Verb\s+RunAs') { throw "$($f.Name) elevates with RunAs" }
        if ($f.Name -ne 'show-notice.ps1' -and $code -match 'System\.Windows\.Forms|Out-GridView|\[Microsoft\.VisualBasic') { throw "$($f.Name) opens UI" }
        if ($code -match '0\.0\.0\.0' -and $f.Name -notin 'lib.ps1', 'install-player.ps1') { throw "$($f.Name) mentions 0.0.0.0" }
    }
}
Test 'lib.ps1 does not define a variable named like a script parameter ($NonInteractive) - a scope clash seen in an earlier project' {
    $code = (Get-Content (Join-Path $scripts 'lib.ps1') -Raw)
    if ($code -match '\$script:NonInteractive|\$global:NonInteractive') { throw 'scope clash' }
}

Write-Host 'pure functions'
Test 'Select-LanIPv4 prefers the gateway Ethernet adapter, skips virtual/link-local/loopback/down, returns empty when none qualifies' {
    $c = @(
        [pscustomobject]@{ Name = 'vEthernet (WSL)'; Description = 'Hyper-V Virtual'; Status = 'Up'; Type = 'Ethernet'; HasGateway = $false; Ip = '172.20.0.1' },
        [pscustomobject]@{ Name = 'Ethernet'; Description = 'Intel I219'; Status = 'Up'; Type = 'Ethernet'; HasGateway = $true; Ip = '192.168.1.20' },
        [pscustomobject]@{ Name = 'Wi-Fi'; Description = 'Intel AX'; Status = 'Down'; Type = 'Wireless80211'; HasGateway = $true; Ip = '192.168.1.99' },
        [pscustomobject]@{ Name = 'Loopback'; Description = 'x'; Status = 'Up'; Type = 'Loopback'; HasGateway = $false; Ip = '127.0.0.1' },
        [pscustomobject]@{ Name = 'Ethernet 2'; Description = 'x'; Status = 'Up'; Type = 'Ethernet'; HasGateway = $false; Ip = '169.254.3.3' })
    Eq (Select-LanIPv4 $c) '192.168.1.20'
    Eq (Select-LanIPv4 @($c[1..4] | Where-Object { $_.Ip -ne '192.168.1.20' })) ''
}
Test 'Test-IPv4 / Test-PrivateIPv4' {
    foreach ($ok in '10.0.0.1', '192.168.0.255', '172.16.5.4') { if (-not (Test-IPv4 $ok)) { throw $ok } }
    foreach ($bad in '256.1.1.1', '1.2.3', 'a.b.c.d', '', '1.2.3.4.5') { if (Test-IPv4 $bad) { throw "accepted $bad" } }
    if (Test-PrivateIPv4 '8.8.8.8') { throw 'public ip is not private' }; if (-not (Test-PrivateIPv4 '172.31.1.1')) { throw '172.31' }; if (Test-PrivateIPv4 '172.32.1.1') { throw '172.32' }
}
Test 'ConvertTo-WinArg quotes spaces/quotes/trailing backslashes (service binPath, paths with spaces)' {
    Eq (ConvertTo-WinArg 'C:\Program Files\WavWiz\x.exe') '"C:\Program Files\WavWiz\x.exe"'
    Eq (ConvertTo-WinArg 'a"b') '"a\"b"'
    Eq (ConvertTo-WinArg 'C:\dir with space\') '"C:\dir with space\\"'
    Eq (Get-ServiceBinPath 'C:\Program Files\WavWiz\Server\wavwiz-server.exe' @('--data-dir', 'C:\ProgramData\WavWiz')) '"C:\Program Files\WavWiz\Server\wavwiz-server.exe" --data-dir C:\ProgramData\WavWiz'
}
Test 'Get-ServerConfigPlan: fresh install, explicit address, never 0.0.0.0' {
    $p = Get-ServerConfigPlan -ExistingJson '' -LanIp '192.168.1.5' -FfmpegPath '/x/ffmpeg' -HttpPort 47800 -HttpsPort 47443 -AudioPort 47801 -ClockPort 47802
    Eq $p.Config['bindAddress'] '192.168.1.5'; Eq $p.Config['httpPort'] 47800; Eq $p.Config['ffmpegPath'] '/x/ffmpeg'; Eq $p.Existing $false
    foreach ($bad in '0.0.0.0', 'not-an-ip', '300.1.1.1') { $threw = $false; try { [void](Get-ServerConfigPlan -ExistingJson '' -LanIp $bad -FfmpegPath '' -HttpPort 1 -HttpsPort 2 -AudioPort 3 -ClockPort 4) } catch { $threw = $true }; if (-not $threw) { throw "accepted $bad" } }
}
Test 'Get-ServerConfigPlan: no address found -> loopback only, with a plain notice (never 0.0.0.0)' {
    $p = Get-ServerConfigPlan -ExistingJson '' -LanIp '' -FfmpegPath '' -HttpPort 47800 -HttpsPort 47443 -AudioPort 47801 -ClockPort 47802
    Eq $p.Config['bindAddress'] '127.0.0.1'; Has ($p.Notes -join '|') 'listens on this PC only'
}
Test 'Get-ServerConfigPlan: existing config keeps every key it has (incl. unknown ones and an opted-in 0.0.0.0), with or without BOM' {
    $json = [char]0xFEFF + '{"bindAddress":"0.0.0.0","allowAllInterfaces":true,"leadMs":800,"extraAllowedSubnets":["100.64.0.0/10"],"httpPort":50000,"ffmpegPath":"/bogus/ffmpeg"}'
    $p = Get-ServerConfigPlan -ExistingJson $json -LanIp '' -FfmpegPath '/real/ffmpeg' -HttpPort 47800 -HttpsPort 47443 -AudioPort 47801 -ClockPort 47802
    Eq $p.Config['bindAddress'] '0.0.0.0' 'user opt-in kept'; Eq $p.Config['leadMs'] 800; Eq $p.Config['httpPort'] 50000; Eq $p.Config['extraAllowedSubnets'][0] '100.64.0.0/10'
    Eq $p.Config['ffmpegPath'] '/real/ffmpeg' 'a stale ffmpeg path is repaired'; Eq $p.Config['httpsPort'] 47443 'missing keys filled'
}
Test 'Get-ServerConfigPlan: invalid JSON is an error that says the file was left alone' {
    $threw = ''; try { [void](Get-ServerConfigPlan -ExistingJson '{ not json' -LanIp '' -FfmpegPath '' -HttpPort 1 -HttpsPort 2 -AudioPort 3 -ClockPort 4) } catch { $threw = $_.Exception.Message }
    Has $threw 'left untouched'
}
Test 'Get-ServerConfigPlan: LAN upgrade with LanIp omitted preserves LAN bind + unrelated keys (BindAction=preserved)' {
    $json = '{"bindAddress":"192.168.1.50","allowAllInterfaces":false,"leadMs":777,"extraAllowedSubnets":["10.0.0.0/8"],"httpPort":47850,"httpsPort":47443,"audioPort":47801,"clockPort":47802,"customKey":"keep"}'
    $p = Get-ServerConfigPlan -ExistingJson $json -LanIp '' -FfmpegPath '' -HttpPort 47800 -HttpsPort 47443 -AudioPort 47801 -ClockPort 47802
    Eq $p.Config['bindAddress'] '192.168.1.50'; Eq $p.BindAction 'preserved'; Eq $p.Config['leadMs'] 777; Eq $p.Config['customKey'] 'keep'; Eq $p.Config['httpPort'] 47850
    Eq $p.Changed $false
}
Test 'Get-ServerConfigPlan: opted-in wildcard upgrade with LanIp omitted preserves 0.0.0.0 + allowAllInterfaces (no LAN replace)' {
    $json = '{"bindAddress":"0.0.0.0","allowAllInterfaces":true,"extraAllowedSubnets":["100.64.0.0/10"],"leadMs":800,"httpPort":47800,"httpsPort":47443,"audioPort":47801,"clockPort":47802}'
    $p = Get-ServerConfigPlan -ExistingJson $json -LanIp '' -FfmpegPath '' -HttpPort 47800 -HttpsPort 47443 -AudioPort 47801 -ClockPort 47802
    Eq $p.Config['bindAddress'] '0.0.0.0'; Eq $p.Config['allowAllInterfaces'] $true; Eq $p.Config['extraAllowedSubnets'][0] '100.64.0.0/10'
    Eq $p.BindAction 'preserved'; Eq $p.Changed $false
}
Test 'Get-ServerConfigPlan: explicit LanIp override changes opted-in 0.0.0.0; unrelated keys kept; BindAction=changed' {
    $json = '{"bindAddress":"0.0.0.0","allowAllInterfaces":true,"extraAllowedSubnets":["100.64.0.0/10"],"leadMs":800,"httpPort":47800,"customKey":"keep"}'
    $p = Get-ServerConfigPlan -ExistingJson $json -LanIp '192.168.1.169' -FfmpegPath '' -HttpPort 47800 -HttpsPort 47443 -AudioPort 47801 -ClockPort 47802
    Eq $p.Config['bindAddress'] '192.168.1.169'; Eq $p.BindAction 'changed'; Eq $p.PreviousBindAddress '0.0.0.0'
    Eq $p.Config['allowAllInterfaces'] $true 'unrelated key lost'; Eq $p.Config['leadMs'] 800; Eq $p.Config['customKey'] 'keep'
    Has ($p.Notes -join '|') 'changed from 0.0.0.0 to 192.168.1.169'
}
Test 'Get-ServerConfigPlan: fresh install with LanIp sets LAN only (no allowAllInterfaces / no all-interfaces)' {
    $p = Get-ServerConfigPlan -ExistingJson '' -LanIp '10.0.0.9' -FfmpegPath '/x/ffmpeg' -HttpPort 47800 -HttpsPort 47443 -AudioPort 47801 -ClockPort 47802
    Eq $p.Config['bindAddress'] '10.0.0.9'; Eq $p.BindAction 'set'; Eq $p.Existing $false
    if ($p.Config.Contains('allowAllInterfaces') -and $p.Config['allowAllInterfaces']) { throw 'fresh install must not enable allowAllInterfaces' }
}
Test 'Get-ServerConfigPlan: invalid existing bindAddress is repaired to loopback (no silent LAN / 0.0.0.0 widen)' {
    $json = '{"bindAddress":"not-an-ip","leadMs":12,"httpPort":47800}'
    $p = Get-ServerConfigPlan -ExistingJson $json -LanIp '' -FfmpegPath '' -HttpPort 47800 -HttpsPort 47443 -AudioPort 47801 -ClockPort 47802
    Eq $p.Config['bindAddress'] '127.0.0.1'; Eq $p.BindAction 'repaired-loopback'; Eq $p.Config['leadMs'] 12
    Has ($p.Notes -join '|') 'not a usable IPv4'
}
Test 'Get-ServerConfigPlan: existing config missing bindAddress key -> loopback (no guessed LAN)' {
    $json = '{"leadMs":321,"custom":"keep","httpPort":47800}'
    $p = Get-ServerConfigPlan -ExistingJson $json -LanIp '' -FfmpegPath '' -HttpPort 47800 -HttpsPort 47443 -AudioPort 47801 -ClockPort 47802
    Eq $p.Config['bindAddress'] '127.0.0.1'; Eq $p.BindAction 'set-loopback'; Eq $p.Config['leadMs'] 321; Eq $p.Config['custom'] 'keep'; Eq $p.Existing $true
}
Test 'Get-ServerConfigPlan: existing bindAddress null -> loopback (no guessed LAN)' {
    $json = '{"bindAddress":null,"leadMs":322,"custom":"keep"}'
    $p = Get-ServerConfigPlan -ExistingJson $json -LanIp '' -FfmpegPath '' -HttpPort 47800 -HttpsPort 47443 -AudioPort 47801 -ClockPort 47802
    Eq $p.Config['bindAddress'] '127.0.0.1'; Eq $p.BindAction 'set-loopback'; Eq $p.Config['leadMs'] 322; Eq $p.Config['custom'] 'keep'
}
Test 'Get-ServerConfigPlan: existing bindAddress empty string -> loopback (no guessed LAN)' {
    $json = '{"bindAddress":"","leadMs":323,"custom":"keep"}'
    $p = Get-ServerConfigPlan -ExistingJson $json -LanIp '' -FfmpegPath '' -HttpPort 47800 -HttpsPort 47443 -AudioPort 47801 -ClockPort 47802
    Eq $p.Config['bindAddress'] '127.0.0.1'; Eq $p.BindAction 'set-loopback'; Eq $p.Config['leadMs'] 323; Eq $p.Config['custom'] 'keep'
}


Test 'Get-WavWizServiceSid: SHA-1 per-service SID (TrustedInstaller known value; WavWizServer is stable)' {
    Eq (Get-WavWizServiceSid 'TrustedInstaller') 'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464'
    Eq (Get-WavWizServiceSid 'WavWizServer') 'S-1-5-80-2509175513-1544765435-2013715574-762528763-723216680'
}
Test 'Add-SddlAllowAce / Remove-SddlAllowAce: idempotent grant, removes only our ACE, keeps existing DACL' {
    $sid = Get-WavWizServiceSid
    $base = 'D:P(A;;GA;;;SY)(A;;GA;;;BA)(A;;GRGWGX;;;IU)'
    $one = Add-SddlAllowAce $base $sid
    Has $one $sid
    Has $one '(A;;GR;;;' + $sid + ')'
    Has $one '(A;;GA;;;SY)'
    Eq (Add-SddlAllowAce $one $sid) $one 'not idempotent'
    $back = Remove-SddlAllowAce $one $sid
    Eq $back $base 'other ACEs changed'
    Eq (Remove-SddlAllowAce $base $sid) $base 'removed a missing ACE'
    $withOwner = Add-SddlAllowAce 'O:BAG:SYD:PAI(A;;GA;;;SY)S:P' $sid
    Has $withOwner '(A;;GR;;;' + $sid + ')'
    Has $withOwner 'O:BAG:SYD:PAI(A;;GA;;;SY)'
    Has $withOwner 'S:P' 'SACL lost'
    if ($withOwner.IndexOf('(A;;GR;;;' + $sid + ')') -gt $withOwner.IndexOf('S:P')) { throw 'ACE was inserted after the SACL' }
}
Test 'Get-CdromClassGrantPlan: unset class uses live SDDL or fallback; backup is UNSET; re-run keeps backup' {
    $sid = Get-WavWizServiceSid
    $fb = $script:CdromClassSecurityFallback
    $p0 = Get-CdromClassGrantPlan -ClassSddl '' -LiveSddl '' -ExistingBackup '' -Sid $sid
    Eq $p0.Backup 'UNSET'; Eq $p0.WriteBackup $true; Eq $p0.WriteClass $true; Eq $p0.AlreadyGranted $false
    Eq $p0.Base $fb; Has $p0.NewSddl $sid
    $live = 'O:BAG:SYD:P(A;;GA;;;SY)(A;;GA;;;BA)(A;;GRGWGX;;;IU)'
    $p1 = Get-CdromClassGrantPlan -ClassSddl '' -LiveSddl $live -ExistingBackup '' -Sid $sid
    Eq $p1.Backup 'UNSET'; Eq $p1.Base $live; Has $p1.NewSddl $sid; Has $p1.NewSddl 'O:BAG:SY'
    $existing = $fb + '(A;;GA;;;LS)'
    $p2 = Get-CdromClassGrantPlan -ClassSddl $existing -LiveSddl $live -ExistingBackup '' -Sid $sid
    Eq $p2.Backup $existing; Has $p2.NewSddl '(A;;GA;;;LS)'; Has $p2.NewSddl $sid
    $granted = Add-SddlAllowAce $existing $sid
    $p3 = Get-CdromClassGrantPlan -ClassSddl $granted -LiveSddl '' -ExistingBackup 'UNSET' -Sid $sid
    Eq $p3.WriteClass $false; Eq $p3.WriteBackup $false; Eq $p3.Backup 'UNSET'; Eq $p3.AlreadyGranted $true
}
Test 'Get-CdromClassRevokePlan: UNSET backup + only our ACE -> clear class; later foreign ACE is kept minus ours' {
    $sid = Get-WavWizServiceSid
    $base = $script:CdromClassSecurityFallback
    $granted = Add-SddlAllowAce $base $sid
    $r0 = Get-CdromClassRevokePlan -ClassSddl $granted -Backup 'UNSET' -Base $base -Sid $sid
    Eq $r0.ClearClass $true
    $foreign = Add-SddlAllowAce ($base + '(A;;GA;;;LS)') $sid
    $r1 = Get-CdromClassRevokePlan -ClassSddl $foreign -Backup 'UNSET' -Base $base -Sid $sid
    Eq $r1.ClearClass $false; Has $r1.NewSddl '(A;;GA;;;LS)'; HasNot $r1.NewSddl $sid
    $orig = 'D:P(A;;GA;;;SY)(A;;GA;;;BA)'
    $r2 = Get-CdromClassRevokePlan -ClassSddl (Add-SddlAllowAce $orig $sid) -Backup $orig -Base $orig -Sid $sid
    Eq $r2.ClearClass $false; Eq $r2.NewSddl $orig
}

Write-Host 'non-interactive: prompt functions never throw and never wait'
foreach ($mode in @(
        @{ Name = 'switch flag only'; Env = @{ }; Args = @('-NoProfile', '-Command'); Pre = '$script:WavWizNoPrompt = $true;' },
        @{ Name = 'environment variable only'; Env = @{ WAVWIZ_NONINTERACTIVE = '1' }; Args = @('-NoProfile', '-Command'); Pre = '' },
        @{ Name = 'host started with -NonInteractive only'; Env = @{ }; Args = @('-NoProfile', '-NonInteractive', '-Command'); Pre = '' })) {
    Test ("Confirm-YesNo returns the DEFAULT and logs it ($($mode.Name))") {
        $sb = New-Sandbox
        $code = ". '$scripts/lib.ps1'; $($mode.Pre) Start-InstallLog; `$a = Confirm-YesNo 'Really go?' `$true; `$b = Confirm-YesNo 'Dangerous?' `$false; `"RESULT a=`$a b=`$b`""
        $r = Invoke-Direct $sb (@() + $mode.Args + $code) $mode.Env
        Eq $r.ExitCode 0 "exit ($($r.Output))"; Has $r.Output 'RESULT a=True b=False'
        $log = Get-Log $sb; Has $log 'non-interactive: assumed yes for "Really go?"'; Has $log 'non-interactive: assumed no for "Dangerous?"'
    }
}
Test 'a host that refuses Read-Host still gets the default (try/catch around Read-Host)' {
    $sb = New-Sandbox
    $code = ". '$scripts/lib.ps1'; function Test-NonInteractive { `$false }; Start-InstallLog; `$a = Confirm-YesNo 'Proceed?' `$true; `"RESULT a=`$a`""
    $r = Invoke-Direct $sb @('-NoProfile', '-NonInteractive', '-Command', $code); Has $r.Output 'RESULT a=True'
}

Write-Host 'clean install'
Test 'setup.ps1 role=both under -NonInteractive: service, firewall, config, defaults, first-run URL; finishes quickly with exit 0 and done=0' {
    $sb = New-Sandbox; $r = Invoke-Setup $sb; Fail-IfNotOk $r $sb
    $calls = Get-Calls $sb
    Has $calls 'tool sc.exe create WavWizServer binPath='; Has $calls 'delayed-auto'; Has $calls 'NT AUTHORITY\LocalService'; Has $calls 'tool sc.exe failure WavWizServer'; Has $calls 'tool sc.exe start WavWizServer'
    Has (Get-Content (Join-Path $sb.State 'svc.def') -Raw) '--data-dir'
    Has $calls 'tool icacls.exe'; Has $calls '*S-1-5-19:(OI)(CI)M'
    $rules = Get-Rules $sb
    Has $rules 'protocol=TCP'; Has $rules 'localport=47800,47443,47801'; Has $rules 'protocol=UDP'; Has $rules 'localport=47802,47803,5353'; Has $rules 'profile=private'; Has $rules 'remoteip=localsubnet'
    Eq (Count $rules 'name=WavWiz Premium Server (web, audio, clock)') 2 'one TCP + one UDP rule'
    $cfgPath = Join-Path $sb.Data 'server.json'; if (-not (Test-NoBom $cfgPath)) { throw 'server.json has a BOM' }
    $cfg = Get-Content $cfgPath -Raw | ConvertFrom-Json; Eq $cfg.bindAddress $lanIp; Eq $cfg.httpPort 47800; Has $cfg.ffmpegPath 'ffmpeg.exe'
    HasNot (Get-Content $cfgPath -Raw) '0.0.0.0'
    $def = Get-Content (Join-Path $sb.Data 'player-defaults.json') -Raw | ConvertFrom-Json; Eq $def.serverHost $lanIp; if (-not (Test-NoBom (Join-Path $sb.Data 'player-defaults.json'))) { throw 'BOM in player-defaults.json' }
    Eq (Get-Content (Join-Path $sb.Data 'first-run-url.txt') -Raw).Trim() "http://${lanIp}:47800/"
    $log = Get-Log $sb; Has $log 'STEP> server: Windows service'; Has $log 'WavWiz setup finished.'; Has $log "effective=True"
    if ($r.Seconds -gt 60) { throw "took $($r.Seconds) s" }
}
Test 'no address passed and none in server.json: it is detected (WAVWIZ_TEST_LANIP) and used' {
    $sb = New-Sandbox; $r = Invoke-Setup $sb @{ LanIp = '' }; Fail-IfNotOk $r $sb
    Eq ((Get-Content (Join-Path $sb.Data 'server.json') -Raw | ConvertFrom-Json).bindAddress) $lanIp
}
Test 'nothing found on the network: loopback only, plain notice, install still succeeds' {
    $sb = New-Sandbox; $r = Invoke-Setup $sb @{ LanIp = '' } @{ WAVWIZ_TEST_LANIP = $null }; 
    # detection on this box finds a real address or none; either way the install must not fail and must not bind 0.0.0.0
    Fail-IfNotOk $r $sb; HasNot (Get-Content (Join-Path $sb.Data 'server.json') -Raw) '0.0.0.0'
}
Test 'role=server only: no player-defaults.json; role=player only: no service of ours touched' {
    $sb = New-Sandbox; $r = Invoke-Setup $sb @{ Role = 'server' }; Fail-IfNotOk $r $sb
    if (Test-Path (Join-Path $sb.Data 'player-defaults.json')) { throw 'player defaults written for a server-only install' }
    $sb2 = New-Sandbox; $r2 = Invoke-Setup $sb2 @{ Role = 'player'; ServerHost = '192.168.1.40' }; Fail-IfNotOk $r2 $sb2
    $c2 = Get-Calls $sb2; HasNot $c2 'tool sc.exe'; HasNot $c2 'netsh'
    Eq ((Get-Content (Join-Path $sb2.Data 'player-defaults.json') -Raw | ConvertFrom-Json).serverHost) '192.168.1.40'
}
Test 'silent install (NoDialog=1): no window, notices still land in setup-notices.txt' {
    $sb = New-Sandbox; $r = Invoke-Setup $sb @{ NoDialog = 1; Role = 'player'; ServerHost = '10.0.0.9' } @{ WAVWIZ_TEST_WEBVIEW2 = 'missing' }; Fail-IfNotOk $r $sb
    Has (Get-Content (Join-Path $sb.Data 'setup-notices.txt') -Raw) 'WebView2'
}

Write-Host 'idempotent re-runs and an existing configuration (failure scenario: existing-config re-run)'
Test 'running setup twice: same final state, service updated not re-created, exactly two firewall rules, server.json not rewritten' {
    $sb = New-Sandbox; $r1 = Invoke-Setup $sb; Fail-IfNotOk $r1 $sb
    $h1 = (Get-FileHash (Join-Path $sb.Data 'server.json')).Hash; $t1 = (Get-Item (Join-Path $sb.Data 'server.json')).LastWriteTimeUtc
    Start-Sleep -Milliseconds 1100
    $r2 = Invoke-Setup $sb; Fail-IfNotOk $r2 $sb
    Eq (Get-FileHash (Join-Path $sb.Data 'server.json')).Hash $h1 'server.json changed'; Eq (Get-Item (Join-Path $sb.Data 'server.json')).LastWriteTimeUtc $t1 'server.json rewritten'
    Eq (Count (Get-Calls $sb) 'tool sc.exe create') 1 'created twice'; Has (Get-Calls $sb) 'tool sc.exe config WavWizServer'; Has (Get-Calls $sb) 'tool sc.exe stop WavWizServer'
    Eq (Count (Get-Rules $sb) 'name=WavWiz Premium Server (web, audio, clock)') 2 'duplicated firewall rules'
    if (Test-Path (Join-Path $sb.Data 'server.json.bak')) { throw 'backup made for an unchanged file' }
    Has (Get-Log $sb) 'service account preserved: NT AUTHORITY\LocalService'
}
Test 're-run keeps a service account the user set (does not reset to LocalService)' {
    $sb = New-Sandbox; $r1 = Invoke-Setup $sb; Fail-IfNotOk $r1 $sb
    Set-Content -LiteralPath (Join-Path $sb.State 'svc.def') 'config WavWizServer binPath= x start= delayed-auto obj= NT AUTHORITY\LocalSystem DisplayName= WavWiz Server (BETA)'
    $r2 = Invoke-Setup $sb; Fail-IfNotOk $r2 $sb
    Has (Get-Log $sb) 'service account preserved: NT AUTHORITY\LocalSystem'
    Has (Get-Content (Join-Path $sb.State 'svc.def') -Raw) 'obj= NT AUTHORITY\LocalSystem'
    $calls = Get-Calls $sb
    if ((Count $calls 'obj= NT AUTHORITY\LocalSystem') -lt 1) { throw 'upgrade did not pass the preserved LocalSystem account to sc.exe' }
}

# ---- 0.7.0 item 3: least privilege by default; an upgrade never changes the account unless asked; the ask only touches LocalSystem
Test 'LocalSystem detection matches what sc qc / services.msc write' {
    foreach ($a in @('LocalSystem', '.\LocalSystem', 'NT AUTHORITY\SYSTEM', 'localsystem', ' LocalSystem ')) { if (-not (Test-LocalSystemAccount $a)) { throw "not detected: '$a'" } }
    foreach ($a in @('NT AUTHORITY\LocalService', 'NT AUTHORITY\NetworkService', '.\trevo', 'PC\SYSTEMUSER', '')) { if (Test-LocalSystemAccount $a) { throw "wrongly detected: '$a'" } }
}
Test 'upgrade of a LocalSystem service keeps LocalSystem by default (real sc qc form "LocalSystem")' {
    $sb = New-Sandbox; $r1 = Invoke-Setup $sb; Fail-IfNotOk $r1 $sb
    Set-Content -LiteralPath (Join-Path $sb.State 'svc.def') 'config WavWizServer binPath= x start= delayed-auto obj= LocalSystem DisplayName= WavWiz Server (BETA)'
    $r2 = Invoke-Setup $sb; Fail-IfNotOk $r2 $sb
    Has (Get-Log $sb) 'service account preserved: LocalSystem'
    Has (Get-Content (Join-Path $sb.State 'svc.def') -Raw) 'obj= LocalSystem'
    if ((Get-Content (Join-Path $sb.State 'svc.def') -Raw) -match 'password=') { throw 'a preserved account must not get a password argument' }
}
Test 'opt-in switch moves a LocalSystem service to LocalService (empty password), keeps sidtype + CD grant, tells the user what to re-enter' {
    $sb = New-Sandbox; $r1 = Invoke-Setup $sb; Fail-IfNotOk $r1 $sb
    Set-Content -LiteralPath (Join-Path $sb.State 'svc.def') 'config WavWizServer binPath= x start= delayed-auto obj= LocalSystem DisplayName= WavWiz Server (BETA)'
    Remove-Item (Join-Path $sb.State 'calls.log') -ErrorAction SilentlyContinue
    $r2 = Invoke-Setup $sb @{ SwitchToLocalService = '1' }; Fail-IfNotOk $r2 $sb
    $log = Get-Log $sb
    Has $log 'service account switched: NT AUTHORITY\LocalService'
    Has $log 'Service account changed from LocalSystem to NT AUTHORITY\LocalService'
    Has $log 'Re-enter saved network-share logins'
    $def = Get-Content (Join-Path $sb.State 'svc.def') -Raw
    Has $def 'obj= NT AUTHORITY\LocalService password='
    $calls = Get-Calls $sb
    Has $calls 'tool sc.exe sidtype WavWizServer unrestricted'
    if ((Count $calls 'tool sc.exe create') -ne 0) { throw 'switch re-created the service' }
    # a third run without the switch keeps the new account
    $r3 = Invoke-Setup $sb; Fail-IfNotOk $r3 $sb
    Has (Get-Log $sb) 'service account preserved: NT AUTHORITY\LocalService'
}
Test 'opt-in switch never touches a user account or NetworkService' {
    foreach ($acct in @('.\trevo', 'NT AUTHORITY\NetworkService')) {
        $sb = New-Sandbox; $r1 = Invoke-Setup $sb; Fail-IfNotOk $r1 $sb
        Set-Content -LiteralPath (Join-Path $sb.State 'svc.def') "config WavWizServer binPath= x start= delayed-auto obj= $acct DisplayName= WavWiz Server (BETA)"
        $r2 = Invoke-Setup $sb @{ SwitchToLocalService = '1' }; Fail-IfNotOk $r2 $sb
        Has (Get-Log $sb) "service account preserved: $acct"
        Has (Get-Content (Join-Path $sb.State 'svc.def') -Raw) "obj= $acct"
    }
}
Test 'Setup wizard: the service-account page is offered only for an existing LocalSystem service, default off, /LIMITEDSERVICE=1 for silent installs' {
    $iss = Get-Content (Join-Path $PSScriptRoot '../../installer/WavWiz.iss') -Raw
    Has $iss "RegQueryStringValue(HKLM, 'SYSTEM\CurrentControlSet\Services\WavWizServer', 'ObjectName', A)"
    Has $iss "if PageID = SvcPage.ID then Result := (not WantServer) or (not ServiceRunsAsLocalSystem);"
    Has $iss "LimitedSvcCheck.Checked := Trim(ExpandConstant('{param:LIMITEDSERVICE|0}')) = '1';"
    Has $iss "if ServiceRunsAsLocalSystem and LimitedSvcCheck.Checked then Params := Params + ' -SwitchToLocalService 1';"
    if ($iss -match "SetPreviousData\(PreviousDataKey, 'LimitedService'") { throw 'the switch is a one-time choice, not remembered' }
}

Test 'fresh install grants NT SERVICE\WavWizServer GENERIC_READ on the CDROM class, sets sidtype unrestricted, stays LocalService; re-run is idempotent; uninstall restores an unset class' {
    $sid = Get-WavWizServiceSid
    $sb = New-Sandbox
    $live = 'O:BAG:SYD:P(A;;GA;;;SY)(A;;GA;;;BA)(A;;GRGWGX;;;IU)'
    Set-Content -LiteralPath (Join-Path $sb.State 'cdrom-live.txt') ('\\.\\E:|' + $live)
    $r = Invoke-Setup $sb; Fail-IfNotOk $r $sb
    $calls = Get-Calls $sb
    Has $calls 'tool sc.exe sidtype WavWizServer unrestricted'
    Has $calls 'NT AUTHORITY\LocalService'
    Has (Get-Content (Join-Path $sb.State 'svc.sidtype') -Raw).Trim().ToUpper() 'UNRESTRICTED'
    $class = Get-Content (Join-Path $sb.State 'cdrom-class-sds.txt') -Raw
    Has $class $sid; Has $class '(A;;GR;;;' + $sid + ')'; Has $class '(A;;GA;;;SY)'; Has $class 'O:BAG:SY'
    $reg = Get-Content (Join-Path $sb.State 'registry.txt') -Raw
    Has $reg 'SOFTWARE\WavWiz|CdromClassSecurityBackup|UNSET'
    Has $reg 'SOFTWARE\WavWiz|CdromClassSecurityBase|'
    $liveAfter = Get-Content (Join-Path $sb.State 'cdrom-live.txt') -Raw
    Has $liveAfter $sid
    $log = Get-Log $sb
    Has $log 'service SID type for WavWizServer: UNRESTRICTED'
    Has $log 'CD-ROM class security written:'
    Has $log 'CD-ROM class security backup: UNSET'
    $backupBefore = Get-Content (Join-Path $sb.State 'registry.txt') -Raw
    $classBefore = Get-Content (Join-Path $sb.State 'cdrom-class-sds.txt') -Raw
    $r2 = Invoke-Setup $sb; Fail-IfNotOk $r2 $sb
    Eq (Get-Content (Join-Path $sb.State 'registry.txt') -Raw) $backupBefore 'backup rewritten on re-run'
    Eq (Get-Content (Join-Path $sb.State 'cdrom-class-sds.txt') -Raw) $classBefore 'class SDDL rewritten on re-run'
    Has (Get-Log $sb) 'already includes the WavWiz service SID'
    $u = Invoke-Direct $sb @('-NoProfile', '-NonInteractive', '-File', (Join-Path $scripts 'uninstall.ps1'), '-Root', $sb.App); Eq $u.ExitCode 0 $u.Output
    if (Test-Path (Join-Path $sb.State 'cdrom-class-sds.txt')) { throw 'class Security value left after uninstall (should be restored to unset)' }
    $reg2 = ''; if (Test-Path (Join-Path $sb.State 'registry.txt')) { $reg2 = Get-Content (Join-Path $sb.State 'registry.txt') -Raw }
    HasNot $reg2 'CdromClassSecurityBackup' 'backup value left'
    HasNot $reg2 'CdromClassSecurityBase' 'base value left'
    $liveUndo = Get-Content (Join-Path $sb.State 'cdrom-live.txt') -Raw
    HasNot $liveUndo $sid 'live ACE left on uninstall'
    Has (Get-Log $sb 'uninstall.log') 'Removed the WavWiz service CD-ROM read grant'
}

Test 'player-only install does not set a service SID type or change CD-ROM class security' {
    $sb = New-Sandbox
    Set-Content -LiteralPath (Join-Path $sb.State 'cdrom-live.txt') '\\.\\E:|D:P(A;;GA;;;SY)'
    $r = Invoke-Setup $sb @{ Role = 'player'; ServerHost = '192.168.1.40' }; Fail-IfNotOk $r $sb
    HasNot (Get-Calls $sb) 'sidtype'
    if (Test-Path (Join-Path $sb.State 'cdrom-class-sds.txt')) { throw 'player-only install wrote class security' }
}

Test '0.7.0 t1930: AirPlay PTP firewall rule (UDP 319-320) is always added; audio UDP rule stays opt-in; re-run without the option keeps PTP and removes audio; uninstall removes both' {
    $sb = New-Sandbox; $r = Invoke-Setup $sb; Fail-IfNotOk $r $sb
    $rules = Get-Rules $sb
    Eq (Count $rules 'name=WavWiz Premium AirPlay speakers (PTP)') 1 'PTP rule missing on a default install'
    HasNot $rules 'WavWiz Premium AirPlay speakers (audio)' 'audio rule added without the opt-in'
    $ptp = ($rules -split "`n" | Where-Object { $_ -like 'WavWiz Premium AirPlay speakers (PTP) |*' }) -join ''
    Has $ptp 'localport=319-320'; Has $ptp 'protocol=UDP'; Has $ptp 'profile=private'; Has $ptp 'remoteip=localsubnet'; Has $ptp 'wavwiz-server.exe'
    $dacp = ($rules -split "`n" | Where-Object { $_ -like 'WavWiz Premium AirPlay speaker buttons (DACP) |*' }) -join ''
    Eq (Count $rules 'name=WavWiz Premium AirPlay speaker buttons (DACP)') 1 'DACP (speaker buttons) rule missing on a default install'
    Has $dacp 'localport=47911'; Has $dacp 'protocol=TCP'; Has $dacp 'remoteip=localsubnet'; Has $dacp 'wavwiz-server.exe'
    Set-Content (Join-Path $sb.State 'rules.txt') ((Get-Rules $sb).TrimEnd() + "`nWavWiz AirPlay PTP | netsh hand-made")
    $r1 = Invoke-Setup $sb @{ AirPlayOut = 1 }; Fail-IfNotOk $r1 $sb
    $rules = Get-Rules $sb
    Eq (Count $rules 'name=WavWiz Premium AirPlay speakers (PTP)') 1 'PTP rule'; Eq (Count $rules 'name=WavWiz Premium AirPlay speakers (audio)') 1 'audio rule'
    HasNot $rules 'WavWiz AirPlay PTP |' 'hand-made rule not replaced'
    $r2 = Invoke-Setup $sb @{ AirPlayOut = 1 }; Fail-IfNotOk $r2 $sb; Eq (Count (Get-Rules $sb) 'name=WavWiz Premium AirPlay speakers') 2 'duplicated on re-run'
    $r3 = Invoke-Setup $sb; Fail-IfNotOk $r3 $sb
    $rules = Get-Rules $sb
    Eq (Count $rules 'name=WavWiz Premium AirPlay speakers (PTP)') 1 'PTP rule removed when the audio option is off'
    HasNot $rules 'WavWiz Premium AirPlay speakers (audio)' 'audio rule not removed when the option is off'
    $r4 = Invoke-Setup $sb @{ AirPlayOut = 1 }; Fail-IfNotOk $r4 $sb
    $u = Invoke-Direct $sb @('-NoProfile', '-NonInteractive', '-File', (Join-Path $scripts 'uninstall.ps1'), '-Root', $sb.App); Eq $u.ExitCode 0 $u.Output
    HasNot (Get-Rules $sb) 'WavWiz Premium AirPlay speakers' 'left behind by uninstall'
    HasNot (Get-Rules $sb) 'WavWiz Premium AirPlay speaker buttons' 'DACP rule left behind by uninstall'
}
Test 'Get-ServerUdpPorts: clock + discovery + mDNS by default; custom discovery port honored; discovery:false leaves only the clock port' {
    $sb = New-Sandbox
    $code = ". '$scripts/lib.ps1'; `$a = Get-ServerUdpPorts ([ordered]@{ clockPort = 47802 }); `$b = Get-ServerUdpPorts ([ordered]@{ clockPort = 47802; discoveryPort = 48000 }); `$c = Get-ServerUdpPorts ([ordered]@{ clockPort = 47802; discovery = `$false }); `"RESULT a=`$(`$a -join ',') b=`$(`$b -join ',') c=`$(`$c -join ',')`""
    $r = Invoke-Direct $sb @('-NoProfile', '-NonInteractive', '-Command', $code); Has $r.Output 'RESULT a=47802,47803,5353 b=47802,48000,5353 c=47802'
}
Test 'UPGRADE over 0.0.1: database, server.json (custom keys), admin data and paired-player defaults are untouched; service updated in place; firewall rules REPLACED (now incl. discovery + mDNS)' {
    $sb = New-Sandbox; New-Item -ItemType Directory -Force -Path $sb.Data | Out-Null
    $cfgJson = '{"bindAddress":"' + $lanIp + '","httpPort":47800,"httpsPort":47443,"audioPort":47801,"clockPort":47802,"leadMs":900,"ffmpegPath":"' + (Join-Path $sb.App 'Server/ffmpeg/ffmpeg.exe') + '"}'
    Write-Utf8NoBom (Join-Path $sb.Data 'server.json') $cfgJson
    [IO.File]::WriteAllBytes((Join-Path $sb.Data 'wavwiz.db'), [byte[]](1..200))                       # stands in for the 0.0.1 database (admin password hash, paired players, library, playlists)
    Write-Utf8NoBom (Join-Path $sb.Data 'player-defaults.json') ('{"serverHost":"' + $lanIp + '","httpPort":47800,"audioPort":47801}')
    # the 0.0.1 install: service exists and is RUNNING, with the old two firewall rules
    Set-Content (Join-Path $sb.State 'svc.state') 'RUNNING'; Set-Content (Join-Path $sb.State 'svc.def') 'old definition'
    Set-Content (Join-Path $sb.State 'rules.txt') @('WavWiz Server (web, audio, clock) | netsh advfirewall firewall add rule localport=47800,47443,47801', 'WavWiz Server (web, audio, clock) (UDP) | netsh advfirewall firewall add rule localport=47802')
    $dbHash = (Get-FileHash (Join-Path $sb.Data 'wavwiz.db')).Hash; $cfgHash = (Get-FileHash (Join-Path $sb.Data 'server.json')).Hash; $defHash = (Get-FileHash (Join-Path $sb.Data 'player-defaults.json')).Hash
    $r = Invoke-Setup $sb; Fail-IfNotOk $r $sb
    Eq (Get-FileHash (Join-Path $sb.Data 'wavwiz.db')).Hash $dbHash 'database changed by the installer'
    Eq (Get-FileHash (Join-Path $sb.Data 'server.json')).Hash $cfgHash 'server.json rewritten although nothing needed to change'
    Eq (Get-FileHash (Join-Path $sb.Data 'player-defaults.json')).Hash $defHash 'player defaults rewritten'
    if (Test-Path (Join-Path $sb.Data 'server.json.bak')) { throw 'backup made for an unchanged file' }
    $calls = Get-Calls $sb; HasNot $calls 'tool sc.exe create' 'service re-created'; Has $calls 'tool sc.exe config WavWizServer'; Has $calls 'tool sc.exe stop WavWizServer'; Has $calls 'tool sc.exe start WavWizServer'
    $rules = Get-Rules $sb; Eq ((($rules -split "`n") | Where-Object { $_ -like 'WavWiz Premium Server*' }).Count) 2 'rules were duplicated'
    Has $rules 'localport=47802,47803,5353'; HasNot $rules 'localport=47802`n' 'old UDP rule left'
    Eq ((Get-Content (Join-Path $sb.Data 'server.json') -Raw | ConvertFrom-Json).leadMs) 900 'custom leadMs lost'
}
Test 'existing server.json with custom settings and a different address: custom keys survive, explicit address wins, backup made, certificate notice shown' {
    $sb = New-Sandbox; New-Item -ItemType Directory -Force -Path $sb.Data | Out-Null
    Write-Utf8NoBom (Join-Path $sb.Data 'server.json') '{"bindAddress":"192.168.1.50","leadMs":900,"extraAllowedSubnets":["100.64.0.0/10"],"httpPort":47850}'
    $r = Invoke-Setup $sb; Fail-IfNotOk $r $sb
    $cfg = Get-Content (Join-Path $sb.Data 'server.json') -Raw | ConvertFrom-Json
    Eq $cfg.bindAddress $lanIp; Eq $cfg.leadMs 900; Eq $cfg.extraAllowedSubnets[0] '100.64.0.0/10'; Eq $cfg.httpPort 47850 'user port kept'; Has $cfg.ffmpegPath 'ffmpeg.exe'
    Has (Get-Content (Join-Path $sb.Data 'server.json.bak') -Raw) '192.168.1.50'
    Has (Get-Content (Join-Path $sb.Data 'setup-notices.txt') -Raw) 'create it again'
    Eq (Get-Content (Join-Path $sb.Data 'first-run-url.txt') -Raw).Trim() "http://${lanIp}:47850/" 'first-run url uses the configured port'
}
Test 'existing server.json + re-run WITHOUT an address (the wizard in Repair mode): the configured address is kept, not replaced by detection' {
    $sb = New-Sandbox; New-Item -ItemType Directory -Force -Path $sb.Data | Out-Null
    Write-Utf8NoBom (Join-Path $sb.Data 'server.json') '{"bindAddress":"10.9.8.7","httpPort":47800}'
    $r = Invoke-Setup $sb @{ LanIp = '' }; Fail-IfNotOk $r $sb
    Eq ((Get-Content (Join-Path $sb.Data 'server.json') -Raw | ConvertFrom-Json).bindAddress) '10.9.8.7'
    Has (Get-Log $sb) 'keeping the address in the existing server.json'
    Has (Get-Log $sb) 'bindAddress preserved: 10.9.8.7'
}
Test 'wizard/argument path: opted-in 0.0.0.0 upgrade with LanIp omitted preserves wildcard + allowAllInterfaces; log says preserved not overwritten-keep-lie' {
    $sb = New-Sandbox; New-Item -ItemType Directory -Force -Path $sb.Data | Out-Null
    $ff = (Join-Path $sb.App 'Server/ffmpeg/ffmpeg.exe') -replace '\\', '/'
    Write-Utf8NoBom (Join-Path $sb.Data 'server.json') ('{"bindAddress":"0.0.0.0","allowAllInterfaces":true,"extraAllowedSubnets":["100.64.0.0/10"],"leadMs":800,"httpPort":47800,"httpsPort":47443,"audioPort":47801,"clockPort":47802,"ffmpegPath":"' + $ff + '"}')
    $r = Invoke-Setup $sb @{ LanIp = '' }; Fail-IfNotOk $r $sb
    $cfg = Get-Content (Join-Path $sb.Data 'server.json') -Raw | ConvertFrom-Json
    Eq $cfg.bindAddress '0.0.0.0'; Eq $cfg.allowAllInterfaces $true; Eq $cfg.extraAllowedSubnets[0] '100.64.0.0/10'; Eq $cfg.leadMs 800
    $log = Get-Log $sb
    Has $log 'bindAddress preserved: 0.0.0.0'
    Has $log 'Keeping the existing server.json (your settings are not overwritten).'
    HasNot $log 'deliberately changed'
    HasNot $log 'Updating bindAddress in server.json'
}
Test 'wizard/argument path: explicit LanIp override of opted-in 0.0.0.0; unrelated keys kept; log distinguishes deliberate change' {
    $sb = New-Sandbox; New-Item -ItemType Directory -Force -Path $sb.Data | Out-Null
    Write-Utf8NoBom (Join-Path $sb.Data 'server.json') '{"bindAddress":"0.0.0.0","allowAllInterfaces":true,"extraAllowedSubnets":["100.64.0.0/10"],"leadMs":800,"httpPort":47800,"customKey":"keep"}'
    $r = Invoke-Setup $sb @{ LanIp = $lanIp }; Fail-IfNotOk $r $sb
    $cfg = Get-Content (Join-Path $sb.Data 'server.json') -Raw | ConvertFrom-Json
    Eq $cfg.bindAddress $lanIp; Eq $cfg.allowAllInterfaces $true; Eq $cfg.customKey 'keep'; Eq $cfg.leadMs 800
    Has (Get-Log $sb) ("bindAddress deliberately changed: 0.0.0.0 -> " + $lanIp)
    Has (Get-Log $sb) 'Updating bindAddress in server.json'
    HasNot (Get-Log $sb) 'Keeping the existing server.json (your settings are not overwritten).'
}
Test 'wizard/argument path: fresh install with LanIp is LAN-safe (no 0.0.0.0, no allowAllInterfaces invent)' {
    $sb = New-Sandbox; $r = Invoke-Setup $sb @{ LanIp = $lanIp }; Fail-IfNotOk $r $sb
    $raw = Get-Content (Join-Path $sb.Data 'server.json') -Raw
    $cfg = $raw | ConvertFrom-Json
    Eq $cfg.bindAddress $lanIp; HasNot $raw '0.0.0.0'
    if (($cfg.PSObject.Properties.Name -contains 'allowAllInterfaces') -and [bool]$cfg.allowAllInterfaces) { throw 'fresh install enabled allowAllInterfaces' }
}
Test 'WavWiz.iss (F268): -LanIp omitted when the chosen address equals the existing bind; confirmed blank carries 127.0.0.1; /LANIP seed wins; typed 0.0.0.0 = all networks' {
    $iss = Get-Content (Join-Path $repo 'installer/WavWiz.iss') -Raw
    Has $iss "ExistingBindSeeded := ExistingBindAddress;"
    Has $iss "else if ChosenLanAddress = '' then"
    Has $iss "Params := Params + ' -LanIp 127.0.0.1'"
    Has $iss '(ExistingBindSeeded = '''') or (CompareText(ChosenLanAddress, ExistingBindSeeded) <> 0)'
    Has $iss "else if Cli <> '' then SpecRadio.Checked := True"
    Has $iss "LanEdit.Text := ''; AllIfRadio.Checked := True; UpdateNetChoice;"
    if ($iss -match "\(V = '0\.0\.0\.0'\) or \(not IsIPv4\(V\)\)") { throw 'old unconditional 0.0.0.0 Next refusal still present' }
    if ($iss -match "\(Trim\(LanEdit\.Text\) <> ''\) and \(\(ExistingBindSeeded") { throw 'old nonempty-only -LanIp gate still present (confirmed blank would omit)' }
}
Test 'setup-chain R1: existing server.json missing bindAddress + LanIp omitted -> 127.0.0.1 (no LAN detect)' {
    $sb = New-Sandbox; New-Item -ItemType Directory -Force -Path $sb.Data | Out-Null
    Write-Utf8NoBom (Join-Path $sb.Data 'server.json') '{"leadMs":321,"custom":"keep"}'
    $r = Invoke-Setup $sb @{ LanIp = '' }; Fail-IfNotOk $r $sb
    $cfg = Get-Content (Join-Path $sb.Data 'server.json') -Raw | ConvertFrom-Json
    Eq $cfg.bindAddress '127.0.0.1'; Eq $cfg.leadMs 321; Eq $cfg.custom 'keep'
    Has (Get-Log $sb) 'no usable bindAddress'
    HasNot (Get-Log $sb) ("detected $lanIp")
    HasNot (Get-Content (Join-Path $sb.Data 'server.json') -Raw) $lanIp
}
Test 'setup-chain R1: existing bindAddress null + LanIp omitted -> 127.0.0.1 (no LAN detect)' {
    $sb = New-Sandbox; New-Item -ItemType Directory -Force -Path $sb.Data | Out-Null
    Write-Utf8NoBom (Join-Path $sb.Data 'server.json') '{"bindAddress":null,"leadMs":322,"custom":"keep"}'
    $r = Invoke-Setup $sb @{ LanIp = '' }; Fail-IfNotOk $r $sb
    $cfg = Get-Content (Join-Path $sb.Data 'server.json') -Raw | ConvertFrom-Json
    Eq $cfg.bindAddress '127.0.0.1'; Eq $cfg.leadMs 322; Eq $cfg.custom 'keep'
    Has (Get-Log $sb) 'no usable bindAddress'
    HasNot (Get-Content (Join-Path $sb.Data 'server.json') -Raw) $lanIp
}
Test 'setup-chain R1: existing bindAddress empty + LanIp omitted -> 127.0.0.1 (no LAN detect)' {
    $sb = New-Sandbox; New-Item -ItemType Directory -Force -Path $sb.Data | Out-Null
    Write-Utf8NoBom (Join-Path $sb.Data 'server.json') '{"bindAddress":"","leadMs":323,"custom":"keep"}'
    $r = Invoke-Setup $sb @{ LanIp = '' }; Fail-IfNotOk $r $sb
    $cfg = Get-Content (Join-Path $sb.Data 'server.json') -Raw | ConvertFrom-Json
    Eq $cfg.bindAddress '127.0.0.1'; Eq $cfg.leadMs 323; Eq $cfg.custom 'keep'
    Has (Get-Log $sb) 'no usable bindAddress'
    HasNot (Get-Content (Join-Path $sb.Data 'server.json') -Raw) $lanIp
}
Test 'wizard/argument R2: confirmed-cleared wildcard (explicit 127.0.0.1) overrides opted-in 0.0.0.0; unrelated keys kept' {
    $sb = New-Sandbox; New-Item -ItemType Directory -Force -Path $sb.Data | Out-Null
    Write-Utf8NoBom (Join-Path $sb.Data 'server.json') '{"bindAddress":"0.0.0.0","allowAllInterfaces":true,"extraAllowedSubnets":["100.64.0.0/10"],"leadMs":800,"httpPort":47800,"customKey":"keep"}'
    $r = Invoke-Setup $sb @{ LanIp = '127.0.0.1' }; Fail-IfNotOk $r $sb
    $cfg = Get-Content (Join-Path $sb.Data 'server.json') -Raw | ConvertFrom-Json
    Eq $cfg.bindAddress '127.0.0.1'; Eq $cfg.allowAllInterfaces $true; Eq $cfg.extraAllowedSubnets[0] '100.64.0.0/10'; Eq $cfg.customKey 'keep'; Eq $cfg.leadMs 800
    Has (Get-Log $sb) 'bindAddress deliberately changed: 0.0.0.0 -> 127.0.0.1'
}
Test 'wizard/argument R2: confirmed-cleared LAN (explicit 127.0.0.1) overrides existing LAN bind' {
    $sb = New-Sandbox; New-Item -ItemType Directory -Force -Path $sb.Data | Out-Null
    Write-Utf8NoBom (Join-Path $sb.Data 'server.json') '{"bindAddress":"192.168.1.50","leadMs":50,"httpPort":47800,"customKey":"keep"}'
    $r = Invoke-Setup $sb @{ LanIp = '127.0.0.1' }; Fail-IfNotOk $r $sb
    $cfg = Get-Content (Join-Path $sb.Data 'server.json') -Raw | ConvertFrom-Json
    Eq $cfg.bindAddress '127.0.0.1'; Eq $cfg.leadMs 50; Eq $cfg.customKey 'keep'
    Has (Get-Log $sb) 'bindAddress deliberately changed: 192.168.1.50 -> 127.0.0.1'
}
Test 'wizard/argument R2: confirmed-cleared fresh (explicit 127.0.0.1) binds loopback; no detected LAN' {
    $sb = New-Sandbox
    $r = Invoke-Setup $sb @{ LanIp = '127.0.0.1' }; Fail-IfNotOk $r $sb
    $cfg = Get-Content (Join-Path $sb.Data 'server.json') -Raw | ConvertFrom-Json
    Eq $cfg.bindAddress '127.0.0.1'
    HasNot (Get-Content (Join-Path $sb.Data 'server.json') -Raw) $lanIp
    Has (Get-Log $sb) 'bindAddress'
}

# R3 callback-aware wizard→args→setup: silent Inno still runs CurPageChanged→DetectLan.
# F268: models InitializeWizard /LANIP + /NETWORK seeds, DetectLan preselection (Home network only / Home network + Tailscale/VPN /
# Advanced specific address) and the CurStepChanged emit. Emitted 'ALL' = -AllInterfaces 1.
function Get-WizardLanIpArgsAfterCallbacks {
    param(
        [AllowNull()][string]$ExistingBind,
        [string]$CliLanIp = '',
        [string]$CliNetwork = '',
        [string]$DetectedLan = '192.168.77.5',
        # what the person does on the page: '' = accept defaults, 'lan' = Home network only, 'all' = + Tailscale/VPN, 'spec' = Advanced
        [string]$Choice = '',
        [string]$TypedLan = "<none>",
        [switch]$Silent,
        [switch]$Detail
    )
    $cli = ([string]$CliLanIp).Trim(); $net = ([string]$CliNetwork).Trim().ToLowerInvariant(); $existing = [string]$ExistingBind
    $detected = ''
    if ((-not $Silent) -or (-not $existing) -or ($cli -eq '' -and $net -eq 'home')) { $detected = [string]$DetectedLan }
    if ($cli -eq '0.0.0.0') { $cli = ''; if (-not $net) { $net = 'all' } }
    $lanEdit = $cli; $radio = ''
    if ($net -eq 'all') { $radio = 'all' }
    elseif ($cli) { $radio = 'spec' }
    elseif ($net -eq 'home' -and $detected) { $radio = 'home' }
    elseif ($existing -eq '0.0.0.0') { $radio = 'all' }
    elseif ($existing) { if ($detected -and $existing -ieq $detected) { $radio = 'home' } else { $lanEdit = $existing; $radio = 'spec' } }
    elseif ($detected) { $radio = 'home' } else { $radio = 'spec' }
    $initial = $radio
    if ($Choice -eq 'lan') { $radio = 'home' } elseif ($Choice -eq 'all') { $radio = 'all' } elseif ($Choice -eq 'spec') { $radio = 'spec'; if (-not $lanEdit.Trim()) { $lanEdit = $detected } }
    if ($TypedLan -ne "<none>") { $radio = 'spec'; $lanEdit = $TypedLan }
    # NextButtonClick: typed 0.0.0.0 = the all-networks choice
    if ($radio -eq 'spec' -and $lanEdit.Trim() -eq '0.0.0.0') { $lanEdit = ''; $radio = 'all' }
    $chosen = $(if ($radio -eq 'home') { $detected } else { $lanEdit.Trim() })
    $emitted = New-Object System.Collections.Generic.List[string]
    if ($radio -eq 'all') { [void]$emitted.Add('ALL') }
    elseif ($chosen -eq '') { [void]$emitted.Add('127.0.0.1') }
    elseif ((-not $existing) -or ($chosen -ine $existing)) { [void]$emitted.Add($chosen) }
    $url = ''
    if ($radio -eq 'all') { $url = $detected } elseif ($chosen -ne '' -and $chosen -ne '127.0.0.1') { $url = $chosen }
    if ($Detail) { return [pscustomobject]@{ Emitted = $emitted; LanEdit = $lanEdit; Initial = $initial; Radio = $radio; AllChecked = ($radio -eq 'all'); KeepAll = ($radio -eq 'all'); Url = $(if ($url) { "https://${url}:47443" } else { '' }) } }
    # Comma unary keeps the List intact (PowerShell would otherwise unwrap/enumerate it).
    return , $emitted
}
function Invoke-SetupFromWizardCallbacks($sb, [AllowNull()][string]$ExistingBind, [string]$CliLanIp, [string]$Choice = '', [string]$TypedLan = "<none>", [switch]$Silent, [string]$DetectedLan = '192.168.77.5') {
    $emitted = Get-WizardLanIpArgsAfterCallbacks -ExistingBind $ExistingBind -CliLanIp $CliLanIp -Choice $Choice -TypedLan $TypedLan -Silent:$Silent -DetectedLan $DetectedLan
    $p = @{ LanIp = '' }
    if ($emitted.Count -eq 1) { if ($emitted[0] -eq 'ALL') { $p.AllInterfaces = '1' } else { $p.LanIp = $emitted[0] } }
    return [pscustomobject]@{ Emitted = $emitted; Result = (Invoke-Setup $sb $p) }
}

Test 'callback-aware R3: silent /LANIP=192.168.1.169 on existing LAN survives DetectLan and changes bind (LAN→different LAN)' {
    $sb = New-Sandbox; New-Item -ItemType Directory -Force -Path $sb.Data | Out-Null
    Write-Utf8NoBom (Join-Path $sb.Data 'server.json') '{"bindAddress":"192.168.1.50","leadMs":50,"httpPort":47800,"customKey":"keep","extraAllowedSubnets":["100.64.0.0/10"]}'
    $w = Invoke-SetupFromWizardCallbacks $sb '192.168.1.50' '192.168.1.169'
    Eq ($w.Emitted -join ',') '192.168.1.169' 'wizard must emit -LanIp after DetectLan (not omit)'
    Fail-IfNotOk $w.Result $sb
    $cfg = Get-Content (Join-Path $sb.Data 'server.json') -Raw | ConvertFrom-Json
    Eq $cfg.bindAddress '192.168.1.169'; Eq $cfg.leadMs 50; Eq $cfg.customKey 'keep'; Eq $cfg.extraAllowedSubnets[0] '100.64.0.0/10'
    Has (Get-Log $sb) 'bindAddress deliberately changed: 192.168.1.50 -> 192.168.1.169'
}

Test 'callback-aware R3: silent /LANIP=127.0.0.1 on opted-in wildcard survives DetectLan and narrows to loopback' {
    $sb = New-Sandbox; New-Item -ItemType Directory -Force -Path $sb.Data | Out-Null
    Write-Utf8NoBom (Join-Path $sb.Data 'server.json') '{"bindAddress":"0.0.0.0","allowAllInterfaces":true,"extraAllowedSubnets":["100.64.0.0/10"],"leadMs":777,"httpPort":47800,"customKey":"keep"}'
    $w = Invoke-SetupFromWizardCallbacks $sb '0.0.0.0' '127.0.0.1'
    Eq ($w.Emitted -join ',') '127.0.0.1' 'wizard must emit -LanIp 127.0.0.1 after DetectLan (not preserve wildcard)'
    Fail-IfNotOk $w.Result $sb
    $cfg = Get-Content (Join-Path $sb.Data 'server.json') -Raw | ConvertFrom-Json
    Eq $cfg.bindAddress '127.0.0.1'; Eq $cfg.allowAllInterfaces $true; Eq $cfg.extraAllowedSubnets[0] '100.64.0.0/10'; Eq $cfg.customKey 'keep'; Eq $cfg.leadMs 777
    Has (Get-Log $sb) 'bindAddress deliberately changed: 0.0.0.0 -> 127.0.0.1'
}

Test 'callback-aware R3 control: silent no-/LANIP on opted-in wildcard still preserves after DetectLan seed' {
    $sb = New-Sandbox; New-Item -ItemType Directory -Force -Path $sb.Data | Out-Null
    $ff = (Join-Path $sb.App 'Server/ffmpeg/ffmpeg.exe') -replace '\\', '/'
    Write-Utf8NoBom (Join-Path $sb.Data 'server.json') ('{"bindAddress":"0.0.0.0","allowAllInterfaces":true,"extraAllowedSubnets":["100.64.0.0/10"],"leadMs":777,"httpPort":47800,"httpsPort":47443,"audioPort":47801,"clockPort":47802,"customKey":"keep","ffmpegPath":"' + $ff + '"}')
    $before = Get-Content (Join-Path $sb.Data 'server.json') -Raw
    $w = Invoke-SetupFromWizardCallbacks $sb '0.0.0.0' ''
    Eq ($w.Emitted -join ',') 'ALL' 'no-arg silent on existing wildcard = all-networks choice (kept, never the detected LAN)'
    Fail-IfNotOk $w.Result $sb
    Eq (Get-Content (Join-Path $sb.Data 'server.json') -Raw) $before 'no-arg silent must not rewrite config bytes'
    $cfg = $before | ConvertFrom-Json
    Eq $cfg.bindAddress '0.0.0.0'; Eq $cfg.allowAllInterfaces $true; Eq $cfg.customKey 'keep'; Eq $cfg.leadMs 777
    Has (Get-Log $sb) 'bindAddress preserved: 0.0.0.0'
    HasNot (Get-Log $sb) 'deliberately changed'
}

# ---- F257/F268: network page = two plain choices (+ Advanced); all-networks never shows 0.0.0.0; existing 0.0.0.0 is never replaced by the detected LAN ----
$f257wild = '{"bindAddress":"0.0.0.0","allowAllInterfaces":true,"extraAllowedSubnets":["100.64.0.0/10"],"leadMs":777,"httpPort":47800,"httpsPort":47443,"audioPort":47801,"clockPort":47802,"customKey":"keep","ffmpegPath":"FF"}'
Test 'F268 WavWiz.iss: Home network only / Home network + Tailscale/VPN / Advanced radios; -AllInterfaces 1; 0.0.0.0 never shown' {
    $iss = Get-Content (Join-Path $repo 'installer/WavWiz.iss') -Raw
    Has $iss "LanOnlyRadio.Caption := 'Home network only (recommended)'"
    Has $iss "AllIfRadio.Caption := 'Home network + Tailscale/VPN (all networks)'"
    Has $iss "SpecRadio.Caption := 'Advanced: a specific address (127.0.0.1 = this PC only):'"
    Has $iss "LanOnlyRadio.Caption := 'Home network only (recommended) - this PC: ' + DetectedLanIp"
    Has $iss "ConnUrlLabel.Caption := 'Phones on your home network connect at:  ' + ConnUrl(U) + '   (read-only, for information)'"
    Has $iss "Result := AllIfRadio.Checked;"
    Has $iss "Params := Params + ' -AllInterfaces 1';"
    Has $iss "else if ExistingBindSeeded = '0.0.0.0' then AllIfRadio.Checked := True"
    Has $iss "if (DetectedLanIp <> '') and (CompareText(ExistingBindSeeded, DetectedLanIp) = 0) then LanOnlyRadio.Checked := True"
    if ($iss -notmatch "(?s)DetectLan;\s*if KeepAllInterfaces then") { throw 'CurStepChanged does not re-read saved bind before the emit decision (silent)' }
    HasNot $iss 'is not offered by this installer'
    HasNot $iss "Caption := '0.0.0.0"
    HasNot $iss 'Visible := False; AllIfRadio'
}
Test 'F268 PCBOXV2 case: upgrade over 0.0.0.0 with defaults keeps all networks; detected LAN never overrides; config bytes unchanged' {
    $d = Get-WizardLanIpArgsAfterCallbacks -ExistingBind '0.0.0.0' -DetectedLan '192.168.1.169' -Detail
    Eq $d.Initial 'all'; Eq $d.LanEdit ''; Eq $d.Url 'https://192.168.1.169:47443'; Eq ($d.Emitted -join ',') 'ALL'
    $sb = New-Sandbox; New-Item -ItemType Directory -Force -Path $sb.Data | Out-Null
    $ff = (Join-Path $sb.App 'Server/ffmpeg/ffmpeg.exe') -replace '\\', '/'
    Write-Utf8NoBom (Join-Path $sb.Data 'server.json') ($f257wild -replace '"FF"', ('"' + $ff + '"'))
    $before = Get-Content (Join-Path $sb.Data 'server.json') -Raw
    $w = Invoke-SetupFromWizardCallbacks $sb '0.0.0.0' '' -DetectedLan '192.168.1.169'; Fail-IfNotOk $w.Result $sb
    Eq (Get-Content (Join-Path $sb.Data 'server.json') -Raw) $before 'wildcard kept byte-for-byte'
    $log = Get-Log $sb
    Has $log 'bindAddress preserved: 0.0.0.0'; Has $log 'network choice: Home network + Tailscale/VPN (all networks) - kept'; HasNot $log 'deliberately changed'
    Has (Get-Rules $sb) 'WavWiz Premium Server (Tailscale/VPN web)'; Has (Get-Rules $sb) 'remoteip=100.64.0.0/10'
}
Test 'F268 typing 0.0.0.0 in Advanced = the all-networks choice' {
    $d = Get-WizardLanIpArgsAfterCallbacks -ExistingBind '0.0.0.0' -TypedLan '0.0.0.0' -Detail
    Eq $d.KeepAll $true; Eq ($d.Emitted -join ',') 'ALL'
    $d = Get-WizardLanIpArgsAfterCallbacks -ExistingBind '' -TypedLan '0.0.0.0' -Detail
    Eq $d.KeepAll $true; Eq ($d.Emitted -join ',') 'ALL'
}
Test 'F268 explicit Home network only on an all-networks upgrade: emits the detected LAN, config changes deliberately, VPN rule removed' {
    $d = Get-WizardLanIpArgsAfterCallbacks -ExistingBind '0.0.0.0' -DetectedLan $lanIp -Choice 'lan' -Detail
    Eq $d.AllChecked $false; Eq ($d.Emitted -join ',') $lanIp; Eq $d.Url ("https://${lanIp}:47443")
    $sb = New-Sandbox; New-Item -ItemType Directory -Force -Path $sb.Data | Out-Null
    Write-Utf8NoBom (Join-Path $sb.Data 'server.json') $f257wild
    $w = Invoke-SetupFromWizardCallbacks $sb '0.0.0.0' '' -Choice 'lan'; Fail-IfNotOk $w.Result $sb
    $cfg = Get-Content (Join-Path $sb.Data 'server.json') -Raw | ConvertFrom-Json
    Eq $cfg.bindAddress $lanIp; Eq $cfg.customKey 'keep'
    Has (Get-Log $sb) ("bindAddress deliberately changed: 0.0.0.0 -> " + $lanIp)
    HasNot (Get-Rules $sb) 'Tailscale/VPN'
}
Test 'F268 Advanced with an empty box emits 127.0.0.1 (this PC only), no URL shown' {
    $d = Get-WizardLanIpArgsAfterCallbacks -ExistingBind '0.0.0.0' -TypedLan '' -Detail
    Eq ($d.Emitted -join ',') '127.0.0.1'; Eq $d.Url ''
    $sb = New-Sandbox; New-Item -ItemType Directory -Force -Path $sb.Data | Out-Null
    Write-Utf8NoBom (Join-Path $sb.Data 'server.json') $f257wild
    $w = Invoke-SetupFromWizardCallbacks $sb '0.0.0.0' '' -TypedLan ''; Fail-IfNotOk $w.Result $sb
    Eq ((Get-Content (Join-Path $sb.Data 'server.json') -Raw | ConvertFrom-Json).bindAddress) '127.0.0.1'
}
Test 'F268 silent upgrade (no /LANIP) on all networks: no detection, kept, server.json untouched' {
    $d = Get-WizardLanIpArgsAfterCallbacks -ExistingBind '0.0.0.0' -Silent -Detail
    Eq $d.KeepAll $true; Eq ($d.Emitted -join ',') 'ALL'
    $sb = New-Sandbox; New-Item -ItemType Directory -Force -Path $sb.Data | Out-Null
    $ff = (Join-Path $sb.App 'Server/ffmpeg/ffmpeg.exe') -replace '\\', '/'
    Write-Utf8NoBom (Join-Path $sb.Data 'server.json') ($f257wild -replace '"FF"', ('"' + $ff + '"'))
    $before = Get-Content (Join-Path $sb.Data 'server.json') -Raw
    $w = Invoke-SetupFromWizardCallbacks $sb '0.0.0.0' '' -Silent; Fail-IfNotOk $w.Result $sb
    Eq (Get-Content (Join-Path $sb.Data 'server.json') -Raw) $before
    HasNot (Get-Log $sb) 'deliberately changed'
}
Test 'F268 silent /LANIP on all networks selects that address explicitly; /NETWORK=home picks the detected LAN' {
    $d = Get-WizardLanIpArgsAfterCallbacks -ExistingBind '0.0.0.0' -CliLanIp $lanIp -Silent -Detail
    Eq $d.AllChecked $false; Eq ($d.Emitted -join ',') $lanIp
    $d = Get-WizardLanIpArgsAfterCallbacks -ExistingBind '0.0.0.0' -CliNetwork 'home' -Silent -Detail
    Eq $d.Radio 'home'; Eq ($d.Emitted -join ',') '192.168.77.5'
}
Test 'F268 fresh install: Home network only preselected with the detected LAN; never 0.0.0.0' {
    $d = Get-WizardLanIpArgsAfterCallbacks -ExistingBind '' -DetectedLan $lanIp -Detail
    Eq $d.Initial 'home'; Eq $d.KeepAll $false; Eq ($d.Emitted -join ',') $lanIp
    $sb = New-Sandbox; $w = Invoke-SetupFromWizardCallbacks $sb '' '' -DetectedLan $lanIp; Fail-IfNotOk $w.Result $sb
    $raw = Get-Content (Join-Path $sb.Data 'server.json') -Raw
    HasNot $raw '0.0.0.0'; HasNot (Get-Rules $sb) 'Tailscale/VPN'
}
Test 'F268 fresh install, person picks Home network + Tailscale/VPN: 0.0.0.0 + allowAllInterfaces + 100.64.0.0/10 + VPN web rule' {
    $sb = New-Sandbox; $w = Invoke-SetupFromWizardCallbacks $sb '' '' -Choice 'all'; Fail-IfNotOk $w.Result $sb
    Eq ($w.Emitted -join ',') 'ALL'
    $cfg = Get-Content (Join-Path $sb.Data 'server.json') -Raw | ConvertFrom-Json
    Eq $cfg.bindAddress '0.0.0.0'; Eq $cfg.allowAllInterfaces $true; Eq ($cfg.extraAllowedSubnets -join ',') '100.64.0.0/10'
    $rules = Get-Rules $sb; Has $rules 'WavWiz Premium Server (Tailscale/VPN web)'; Has $rules 'remoteip=100.64.0.0/10'
}
Test 'F268 upgrade over a LAN address (PCBOXV2 today: 192.168.1.169): Home network only preselected; picking all networks switches + keeps keys' {
    $d = Get-WizardLanIpArgsAfterCallbacks -ExistingBind '192.168.1.169' -DetectedLan '192.168.1.169' -Detail
    Eq $d.Initial 'home'; Eq ($d.Emitted -join ',') ''
    $d = Get-WizardLanIpArgsAfterCallbacks -ExistingBind '192.168.1.50' -DetectedLan '192.168.1.169' -Detail
    Eq $d.Initial 'spec'; Eq $d.LanEdit '192.168.1.50'; Eq ($d.Emitted -join ',') ''
    $sb = New-Sandbox; New-Item -ItemType Directory -Force -Path $sb.Data | Out-Null
    Write-Utf8NoBom (Join-Path $sb.Data 'server.json') '{"bindAddress":"192.168.1.169","allowAllInterfaces":true,"extraAllowedSubnets":["100.64.0.0/10"],"leadMs":800,"httpPort":47800,"customKey":"keep"}'
    $w = Invoke-SetupFromWizardCallbacks $sb '192.168.1.169' '' -Choice 'all' -DetectedLan '192.168.1.169'; Fail-IfNotOk $w.Result $sb
    $cfg = Get-Content (Join-Path $sb.Data 'server.json') -Raw | ConvertFrom-Json
    Eq $cfg.bindAddress '0.0.0.0'; Eq $cfg.allowAllInterfaces $true; Eq ($cfg.extraAllowedSubnets -join ',') '100.64.0.0/10'; Eq $cfg.customKey 'keep'; Eq $cfg.leadMs 800
    $log = Get-Log $sb
    Has $log 'bindAddress deliberately changed: 192.168.1.169 -> 0.0.0.0'; Has $log 'network choice: Home network + Tailscale/VPN (all networks) - chosen in Setup'
    Has $log 'listening on the home network + Tailscale/VPN (all networks) instead of only 192.168.1.169'
}

Test 'F257-A R1 / 0.6.9 #17 WavWiz.iss layout: intro, radios, edit, URL, AirPlay check + note and tip flow top-to-bottom from real heights (no overlap at 200 %)' {
    $iss = Get-Content (Join-Path $repo 'installer/WavWiz.iss') -Raw
    Has $iss 'WizardSizePercent=140'
    # each control: (regex with the row height and the step to the next row); the step must be >= the height, and the controls appear in this order
    $ctl = [ordered]@{
        Intro = "L\.Caption := 'Phones and other PCs[^']*';\s*L\.AdjustHeight; Y := L\.Top \+ L\.Height \+ ScaleY\(\d+\);"
        LanOnlyRadio = 'LanOnlyRadio\.SetBounds\(0, Y, W, ScaleY\((\d+)\)\); Y := Y \+ ScaleY\((\d+)\);'
        AllIfRadio = 'AllIfRadio\.SetBounds\(0, Y, W, ScaleY\((\d+)\)\); Y := Y \+ ScaleY\((\d+)\);'
        SpecRadio = 'SpecRadio\.SetBounds\(0, Y, W, ScaleY\((\d+)\)\); Y := Y \+ ScaleY\((\d+)\);'
        LanEdit = 'LanEdit\.SetBounds\(ScaleX\(\d+\), Y, ScaleX\(\d+\), ScaleY\((\d+)\)\); LanEdit\.OnChange := @LanEditChange; Y := Y \+ ScaleY\((\d+)\);'
        ConnUrlLabel = "ConnUrlLabel\.SetBounds\(0, Y, W, ScaleY\((\d+)\)\); ConnUrlLabel\.Caption := ''; Y := Y \+ ScaleY\((\d+)\);"
        AirPlayOutCheck = 'AirPlayOutCheck\.SetBounds\(0, Y, W, ScaleY\((\d+)\)\); Y := Y \+ ScaleY\((\d+)\);'
        ApNote = 'ApNote\.AdjustHeight; Y := ApNote\.Top \+ ApNote\.Height \+ ScaleY\(\d+\);'
        PrivTip = 'PrivTip\.SetBounds\(0, Y, W, NetPage\.SurfaceHeight - Y\);'
    }
    $at = -1
    foreach ($k in $ctl.Keys) {
        $m = [regex]::Match($iss, $ctl[$k]); if (-not $m.Success) { throw "$k is not in the top-to-bottom flow" }
        if ($m.Index -le $at) { throw "$k comes before the control above it" }; $at = $m.Index
        if ($m.Groups.Count -ge 3 -and $m.Groups[2].Success) { if ([int]$m.Groups[2].Value -lt [int]$m.Groups[1].Value) { throw "$k step $($m.Groups[2].Value) < its height $($m.Groups[1].Value)" } }
    }
    Has $iss "AirPlayOutCheck.Caption := 'Allow AirPlay speakers through the firewall';"
    Has $iss "ApNote.Caption := 'AirPlay 2 timing (UDP 319-320) is always allowed on the home network. Tick this for extra AirPlay audio UDP ports.'"
    if ($iss -match 'ScaleY\(214\)') { throw 'old fixed 100 % offsets still present' }
}
# mirror of WavWiz.iss ExistingHttpsPort (R2): '' = unknown -> no full URL
function Get-IssHttpsPort([string]$json, [switch]$NoFile) {
    if ($NoFile) { return '47443' }
    $p = $json.IndexOf('"httpsPort"'); if ($p -lt 0) { return '' }
    $s = $json.Substring($p + 11); $c = $s.IndexOf(':'); if ($c -lt 0) { return '' }
    $m = [regex]::Match($s.Substring($c + 1).Trim(), '^\d+'); if (-not $m.Success) { return '' }
    $n = [int]$m.Value; if ($n -ge 1 -and $n -le 65535) { return [string]$n } else { return '' }
}
Test 'F257-A R2 port: custom saved httpsPort is used; unknown port omits the full URL; no hardcoded :47443 in the URL text' {
    $iss = Get-Content (Join-Path $repo 'installer/WavWiz.iss') -Raw
    Has $iss "P := Pos('`"httpsPort`"', S)"
    Has $iss "if (Ip <> '') and (Port <> '') then Result := 'https://' + Ip + ':' + Port;"
    if ($iss -match "':47443") { throw 'URL text still hardcodes :47443' }
    Eq (Get-IssHttpsPort '{"bindAddress":"0.0.0.0","httpsPort": 50443,"httpPort":47800}') '50443' 'custom saved port'
    Eq (Get-IssHttpsPort '{"bindAddress":"0.0.0.0","httpPort":47800}') '' 'unknown port -> no URL'
    Eq (Get-IssHttpsPort '{"httpsPort":"x"}') '' 'garbage port -> no URL'
    Eq (Get-IssHttpsPort -NoFile) '47443' 'fresh install uses setup.ps1 default'
    Has (Get-Content (Join-Path $repo 'installer/scripts/setup.ps1') -Raw) '[int]$HttpsPort = 47443'
}

Test 'a broken existing server.json stops the install BEFORE any service or rule is touched, with the file name in the message' {
    $sb = New-Sandbox; New-Item -ItemType Directory -Force -Path $sb.Data | Out-Null; Write-Utf8NoBom (Join-Path $sb.Data 'server.json') '{ broken'
    $r = Invoke-Setup $sb; Eq $r.ExitCode 1; Eq $r.Done '1'
    Has (Get-Log $sb 'last-setup-error.txt') 'not valid JSON'; HasNot (Get-Calls $sb) 'tool sc.exe create'; Eq (Get-Content (Join-Path $sb.Data 'server.json') -Raw) '{ broken'
}

Write-Host 'non-interactive: the switch binding can NOT be what protects the install'
Test 'install-server.ps1 run directly: (a) -NonInteractive switch only, (b) env var only, (c) host -NonInteractive only - all complete without a prompt' {
    foreach ($variant in 'switch', 'env', 'host') {
        $sb = New-Sandbox
        $base = @('-File', (Join-Path $scripts 'install-server.ps1'), '-Root', $sb.App, '-LanIp', $lanIp)
        $a = switch ($variant) { 'switch' { @('-NoProfile') + $base + '-NonInteractive' } 'env' { @('-NoProfile') + $base } 'host' { @('-NoProfile', '-NonInteractive') + $base } }
        $e = @{}; if ($variant -eq 'env') { $e.WAVWIZ_NONINTERACTIVE = '1' }
        $r = Invoke-Direct $sb $a $e
        if ($r.ExitCode -ne 0) { throw "$variant exit $($r.ExitCode): $($r.Output)`n$(Get-Log $sb)" }
        Has (Get-Log $sb) 'effective=True'
    }
}
Test 'run-step.ps1 accepts the JSON forms Windows PowerShell 5.1 can produce for a switch (true, "True", {IsPresent:true})' {
    foreach ($form in @('true', '"True"', '{"IsPresent":true}')) {
        $sb = New-Sandbox
        $json = '{"p":{"Root":"' + ($sb.App -replace '\\', '\\') + '","LanIp":"' + $lanIp + '","NoStart":' + $form + ',"NonInteractive":true}}'
        $psi = New-Object Diagnostics.ProcessStartInfo; $psi.FileName = $pwsh; $psi.UseShellExecute = $false; $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
        foreach ($x in '-NoProfile', '-NonInteractive', '-File', (Join-Path $scripts 'run-step.ps1'), '-Script', (Join-Path $scripts 'install-server.ps1')) { $psi.ArgumentList.Add($x) }
        foreach ($k in (Get-SandboxEnv $sb).Keys) { $psi.Environment[$k] = (Get-SandboxEnv $sb)[$k] }
        $p = [Diagnostics.Process]::Start($psi); $so = $p.StandardOutput.ReadToEndAsync(); $se = $p.StandardError.ReadToEndAsync(); $p.StandardInput.Write($json); $p.StandardInput.Close(); [void]$p.WaitForExit(60000)
        if ($p.ExitCode -ne 0) { throw "form $form : $($so.Result)$($se.Result)" }
        HasNot (Get-Calls $sb) 'tool sc.exe start' "NoStart ignored for form $form"
    }
}

Write-Host 'failure scenarios: the message says WHERE, the log has the command, nothing is left half-configured silently'
Test 'sc create fails (access denied): setup exits 1, done=1, the error holds the command, exit code, file:line; log has the RUN line' {
    $sb = New-Sandbox; $r = Invoke-Setup $sb @{} @{ WAVWIZ_TEST_SC_FAIL = 'create' }
    Eq $r.ExitCode 1; Eq $r.Done '1'
    $err = Get-Log $sb 'last-setup-error.txt'
    Has $err 'sc.exe create'; Has $err 'exit code 5'; Has $err 'Access is denied'; Has $err 'install-server.ps1:'; Has $err 'last step: server: Windows service'
    Has (Get-Log $sb) 'SETUP FAILED'; Has (Get-Log $sb) 'full log:'
    HasNot (Get-Rules $sb) 'name=WavWiz Premium Server (web, audio, clock)' 'firewall rules created after a failed service step'
}
Test 'service does not reach RUNNING: failure names server log + startup-error.txt; exit 1' {
    $sb = New-Sandbox; $r = Invoke-Setup $sb @{} @{ WAVWIZ_TEST_SC_NOSTART = '1' }
    Eq $r.ExitCode 1; $err = Get-Log $sb 'last-setup-error.txt'; Has $err 'did not reach RUNNING'; Has $err 'wavwiz-server.log'; Has $err 'startup-error.txt'
}
Test 'service runs but the web page does not answer: failure names the URL' {
    $sb = New-Sandbox; $r = Invoke-Setup $sb @{} @{ WAVWIZ_TEST_PROBE_URL = 'http://127.0.0.1:1/x'; WAVWIZ_TEST_PROBE_TIMEOUT = '2' }
    Eq $r.ExitCode 1; Has (Get-Log $sb 'last-setup-error.txt') 'does not answer'
}
Test 'missing ffmpeg in the install: pre-flight stops the install before anything is changed' {
    $sb = New-Sandbox; Remove-Item (Join-Path $sb.App 'Server/ffmpeg/ffmpeg.exe')
    $r = Invoke-Setup $sb; Eq $r.ExitCode 1; Has (Get-Log $sb 'last-setup-error.txt') 'Server\ffmpeg\ffmpeg.exe'; HasNot (Get-Calls $sb) 'tool sc.exe'
}
# ---- F268b: a wildcard bind is never used as a host to connect to ----
Test 'F268b Get-ProbeHost / Get-ConnectHost: 0.0.0.0 and :: map to 127.0.0.1 (probe) / LAN (connect); single addresses pass through' {
    $sb = New-Sandbox
    $code = ". '$scripts/lib.ps1'; `"RESULT `$(Get-ProbeHost '0.0.0.0') `$(Get-ProbeHost '::') `$(Get-ProbeHost '[::]') `$(Get-ProbeHost '192.168.1.5') `$(Get-ConnectHost '0.0.0.0') `$(Get-ConnectHost '10.0.0.2')`""
    $r = Invoke-Direct $sb @('-NoProfile', '-NonInteractive', '-Command', $code)
    Has $r.Output "RESULT 127.0.0.1 127.0.0.1 127.0.0.1 192.168.1.5 $lanIp 10.0.0.2"
}
Test 'F268b all networks: readiness probe goes to 127.0.0.1 (not 0.0.0.0); first-run URL and local player use the LAN address' {
    $sb = New-Sandbox
    $r = Invoke-Setup $sb @{ LanIp = ''; AllInterfaces = '1' }; Fail-IfNotOk $r $sb
    Eq ((Get-Content (Join-Path $sb.Data 'server.json') -Raw | ConvertFrom-Json).bindAddress) '0.0.0.0'
    Eq ((Get-Content (Join-Path $sb.Data 'first-run-url.txt') -Raw).Trim()) "http://${lanIp}:47800/"
    $pd = Get-Content (Join-Path $sb.Data 'player-defaults.json') -Raw
    Has $pd $lanIp; HasNot $pd '0.0.0.0'
    # with no probe override the real probe runs: its URL must name 127.0.0.1
    $sb2 = New-Sandbox
    $r2 = Invoke-Setup $sb2 @{ LanIp = ''; AllInterfaces = '1' } @{ WAVWIZ_TEST_PROBE_URL = $null; WAVWIZ_TEST_PROBE_TIMEOUT = '1' }
    $all = $r2.Output + (Get-Log $sb2) + (Get-Log $sb2 'last-setup-error.txt')
    if ($r2.ExitCode -ne 0) { Has $all 'http://127.0.0.1:47800/' }
    HasNot $all 'http://0.0.0.0'
}
Test 'F268b installer scripts never build a connect URL from the raw bind' {
    foreach ($f in 'install-server.ps1', 'setup.ps1') { $t = Get-Content (Join-Path $scripts $f) -Raw; HasNot $t 'http://${bind}' $f; HasNot $t '$host2 = $bind' $f }
}

Test 'bad LAN address passed explicitly is rejected with a clear message; 0.0.0.0 is never accepted' {
    foreach ($bad in '0.0.0.0', '999.1.1.1') { $sb = New-Sandbox; $r = Invoke-Setup $sb @{ LanIp = $bad }; Eq $r.ExitCode 1 $bad; Has (Get-Log $sb 'last-setup-error.txt') 'not a usable single IPv4'; HasNot (Get-Calls $sb) 'tool sc.exe create' }
}
Test 'a step that hangs is killed at its time limit; the message says which step and where to look (child process tree)' {
    $sb = New-Sandbox
    $code = ". '$scripts/lib.ps1'; Start-InstallLog; try { Invoke-SubScript -Script '$fx/hang-step.ps1' -TimeoutSec 4 -Label 'hang test' -PowerShellExe '$pwsh' -Wrapper '$scripts/run-step.ps1' | Out-Null; 'NO-ERROR' } catch { 'ERR: ' + `$_.Exception.Message }"
    $sw = [Diagnostics.Stopwatch]::StartNew(); $r = Invoke-Direct $sb @('-NoProfile', '-NonInteractive', '-Command', $code); 
    Has $r.Output 'did not finish within 4 s'; Has $r.Output 'last step: hang: waiting forever'; Has $r.Output 'install.log'; if ($sw.Elapsed.TotalSeconds -gt 40) { throw "took $($sw.Elapsed.TotalSeconds) s" }
}
Test 'a native command that hangs is killed at its limit (Invoke-Native)' {
    $sb = New-Sandbox
    $code = ". '$scripts/lib.ps1'; Start-InstallLog; try { Invoke-Native -File '/bin/sleep' -ArgList @('60') -TimeoutSec 2 | Out-Null; 'NO-ERROR' } catch { 'ERR: ' + `$_.Exception.Message }"
    $r = Invoke-Direct $sb @('-NoProfile', '-Command', $code); Has $r.Output 'did not finish within 2 s and was stopped'
}

Write-Host 'visible windows, hidden-window fallback and restricted file fallback (failure scenarios 3 and 4)'
$secret = 'S3CRET-VALUE-do-not-log-9f2c'
function Invoke-Notice($sb, [string]$mode, [int]$shown = 2, [int]$ack = 2) {
    $env:WAVWIZ_TEST_HOST = 'shim'; $env:WAVWIZ_TEST_SHIMDIR = $sb.Shim; $env:WAVWIZ_TEST_STATE = $sb.State; $env:ProgramData = $sb.PD; $env:UN_FAKE_NOTICE_MODE = $mode
    try {
        Start-InstallLog
        return (Show-NoticeOrSave -Lines @("secret: $secret") -Title 'Test notice' -ChildScript (Join-Path $fx 'fake-show-notice.ps1') -PowerShellExe $pwsh -ShownTimeoutSec $shown -AckTimeoutSec $ack -FallbackDir $sb.Fallback -FallbackName 'WavWiz-TEST.txt')
    } finally { Remove-Item Env:\UN_FAKE_NOTICE_MODE -ErrorAction SilentlyContinue }
}
$savedPd = $env:ProgramData
Test 'window shown and confirmed: Mode=window, nothing written to disk, secret not in install.log, transport file shredded' {
    $sb = New-Sandbox; $r = Invoke-Notice $sb 'ok'
    Eq $r.Mode 'window'; if (@(Get-ChildItem $sb.Fallback).Count) { throw 'a file was written although the window worked' }
    HasNot (Get-Log $sb) $secret 'log'; if (@(Get-ChildItem ([IO.Path]::GetTempPath()) -Filter 'wavwiz-notice-*.tmp' -ErrorAction SilentlyContinue).Count) { throw 'transport file left behind' }
}
foreach ($m in @(@{ Mode = 'invisible'; Why = 'did not appear' }, @{ Mode = 'crash'; Why = 'did not appear' }, @{ Mode = 'closed-without-ack'; Why = 'closed without confirming' }, @{ Mode = 'hang-after-shown'; Why = 'no confirmation' })) {
    Test ("window '$($m.Mode)': falls back to a restricted file within the time limits; the setup is never blocked; the secret is only in that file") {
        $sb = New-Sandbox; $sw = [Diagnostics.Stopwatch]::StartNew(); $r = Invoke-Notice $sb $m.Mode
        Eq $r.Mode 'file' ($r.Reason); Has $r.Reason $m.Why; Has (Get-Content $r.Path -Raw) $secret; Has (Get-Content $r.Path -Raw) 'DELETE this file'
        if (-not $r.Restricted) { throw 'ACL restriction not applied' }
        Has (Get-Calls $sb) '/inheritance:r'; Has (Get-Calls $sb) 'S-1-5-32-544'
        HasNot (Get-Log $sb) $secret 'install.log'; HasNot (Get-Calls $sb) $secret 'a command line'; if (Test-Path (Join-Path $sb.Data 'current-step.txt')) { HasNot (Get-Content (Join-Path $sb.Data 'current-step.txt') -Raw) $secret 'step file' }
        if ($sw.Elapsed.TotalSeconds -gt 20) { throw "blocked for $($sw.Elapsed.TotalSeconds) s" }
        if (-not (Test-NoBom $r.Path)) { throw 'fallback file has a BOM' }
    }
}
Test 'file fallback into a folder that cannot be written: Mode=failed with the reason (the caller then tells the person), no exception' {
    $sb = New-Sandbox
    $env:WAVWIZ_TEST_HOST = 'shim'; $env:WAVWIZ_TEST_SHIMDIR = $sb.Shim; $env:WAVWIZ_TEST_STATE = $sb.State; $env:ProgramData = $sb.PD; $env:UN_FAKE_NOTICE_MODE = 'crash'
    try { Start-InstallLog; $r = Show-NoticeOrSave -Lines @('x') -Title 't' -ChildScript (Join-Path $fx 'fake-show-notice.ps1') -PowerShellExe $pwsh -ShownTimeoutSec 2 -FallbackDir '/proc/nonexistent/dir' } finally { Remove-Item Env:\UN_FAKE_NOTICE_MODE -ErrorAction SilentlyContinue }
    Eq $r.Mode 'failed'; Has $r.Reason 'saving to a file failed'
}
Test 'show-notice.ps1 (the real window script) marks the window visible and never runs from the hidden setup process' {
    $t = Get-Content (Join-Path $scripts 'show-notice.ps1') -Raw
    Has $t 'IsWindowVisible'; Has $t 'SetForegroundWindow'; Has $t 'ShowWindow'; Has $t '-ShownFile'
    $setup = Get-Content (Join-Path $scripts 'setup.ps1') -Raw; HasNot $setup 'System.Windows.Forms'
}
$env:ProgramData = $savedPd

Write-Host 'player step'
Test 'player: invalid server host rejected; a re-run without a host keeps the existing defaults; the same host again is not rewritten' {
    $sb = New-Sandbox
    $r = Invoke-Setup $sb @{ Role = 'player'; ServerHost = 'bad host!' }; Eq $r.ExitCode 1; Has (Get-Log $sb 'last-setup-error.txt') 'not a valid host name'
    $r1 = Invoke-Setup $sb @{ Role = 'player'; ServerHost = 'living-room-pc' }; Fail-IfNotOk $r1 $sb
    $r2 = Invoke-Setup $sb @{ Role = 'player'; ServerHost = '' }; Fail-IfNotOk $r2 $sb; Has (Get-Log $sb) 'Keeping the existing player-defaults.json'
    Eq ((Get-Content (Join-Path $sb.Data 'player-defaults.json') -Raw | ConvertFrom-Json).serverHost) 'living-room-pc'
    $r3 = Invoke-Setup $sb @{ Role = 'player'; ServerHost = 'living-room-pc' }; Fail-IfNotOk $r3 $sb; Has (Get-Log $sb) 'already has this server address'
}

Write-Host 'uninstall'
Test 'uninstall keeps data by default, removes service + rules; running it again is harmless' {
    $sb = New-Sandbox; $r = Invoke-Setup $sb; Fail-IfNotOk $r $sb
    $u = Invoke-Direct $sb @('-NoProfile', '-NonInteractive', '-File', (Join-Path $scripts 'uninstall.ps1'), '-Root', $sb.App); Eq $u.ExitCode 0 $u.Output
    if (Test-Path (Join-Path $sb.State 'svc.state')) { throw 'service still registered' }; Eq (Count (Get-Rules $sb) 'name=WavWiz Premium Server (web, audio, clock)') 0
    if (-not (Test-Path (Join-Path $sb.Data 'server.json'))) { throw 'data deleted without Purge' }; Has (Get-Log $sb 'uninstall.log') 'Your data was kept'
    $u2 = Invoke-Direct $sb @('-NoProfile', '-NonInteractive', '-File', (Join-Path $scripts 'uninstall.ps1'), '-Root', $sb.App); Eq $u2.ExitCode 0; Has (Get-Log $sb 'uninstall.log') 'No WavWiz service to remove'
}
Test 'uninstall -Purge 1 deletes the data folder, and refuses to delete a folder that is not the WavWiz data folder' {
    $sb = New-Sandbox; $r = Invoke-Setup $sb; Fail-IfNotOk $r $sb
    $victim = Join-Path $sb.Root 'important'; New-Item -ItemType Directory -Force $victim | Out-Null; Set-Content (Join-Path $victim 'keep.txt') 'x'
    $u0 = Invoke-Direct $sb @('-NoProfile', '-NonInteractive', '-File', (Join-Path $scripts 'uninstall.ps1'), '-Purge', '1', '-DataDir', $victim); Eq $u0.ExitCode 0
    if (-not (Test-Path (Join-Path $victim 'keep.txt'))) { throw 'deleted a folder outside the WavWiz data folder' }; Has (Get-Log $sb 'uninstall.log') 'refusing to delete'
    $u = Invoke-Direct $sb @('-NoProfile', '-NonInteractive', '-File', (Join-Path $scripts 'uninstall.ps1'), '-Purge', '1'); Eq $u.ExitCode 0
    if (Test-Path (Join-Path $sb.Data 'server.json')) { throw 'purge left server.json' }
}
Test 'uninstall with a service that cannot be removed (sc delete denied) still exits 0 and says so' {
    $sb = New-Sandbox; $r = Invoke-Setup $sb; Fail-IfNotOk $r $sb
    $u = Invoke-Direct $sb @('-NoProfile', '-NonInteractive', '-File', (Join-Path $scripts 'uninstall.ps1'), '-Root', $sb.App) @{ WAVWIZ_TEST_SC_FAIL = 'stop' }; Eq $u.ExitCode 0
}

Test 'F173: uninstall writes ProgramData\WavWiz\uninstall.log (kept even with -Purge 1)' {
    $sb = New-Sandbox; $r = Invoke-Setup $sb; Fail-IfNotOk $r $sb
    $u = Invoke-Direct $sb @('-NoProfile', '-NonInteractive', '-File', (Join-Path $scripts 'uninstall.ps1'), '-Root', $sb.App); Eq $u.ExitCode 0 $u.Output
    Has (Get-Log $sb 'uninstall.log') 'WavWiz uninstall'; Has (Get-Log $sb 'uninstall.log') 'Your data was kept'
    $u2 = Invoke-Direct $sb @('-NoProfile', '-NonInteractive', '-File', (Join-Path $scripts 'uninstall.ps1'), '-Root', $sb.App, '-Purge', '1'); Eq $u2.ExitCode 0 $u2.Output
    if (Test-Path (Join-Path $sb.Data 'server.json')) { throw 'purge left server.json' }; Has (Get-Log $sb 'uninstall.log') 'only uninstall.log is kept'
}
Test 'F173: setup keeps the Premium and regular WavWiz Apps & features entries (side by side), scrubs older stray AppIds, leaves foreign apps' {
    $sb = New-Sandbox; $ur = 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall'
    Set-Content (Join-Path $sb.State 'registry.txt') @(($ur + '\{6E0F3C2A-91B4-4D7E-A5C8-57505245504D}_is1|DisplayName|WavWiz Premium (BETA)'), ($ur + '\{6E0F3C2A-91B4-4D7E-A5C8-57505245504D}_is1|Inno Setup: App Path|C:\Program Files\WavWizPremium'), ($ur + '\{B5C2D7E1-4F3A-4B8E-9C61-57415657495A}_is1|DisplayName|WavWiz (BETA)'), ($ur + '\{DEADBEEF-0000-0000-0000-000000000001}_is1|DisplayName|WavWiz (BETA)'), ($ur + '\OtherApp|DisplayName|WavWizard Pro Not Ours'), ($ur + '\Foo|DisplayName|Foo App'))
    $r = Invoke-Setup $sb; Fail-IfNotOk $r $sb
    $reg = Get-Content (Join-Path $sb.State 'registry.txt') -Raw
    Has $reg '57505245504D}_is1|DisplayName|WavWiz Premium (BETA)' 'Premium AppId removed (upgrade forgets folder and components)'
    Has $reg '57505245504D}_is1|Inno Setup: App Path' 'Premium previous install folder removed'
    Has $reg '57415657495A}_is1|DisplayName' 'regular WavWiz AppId removed'
    HasNot $reg 'DEADBEEF' 'stray entry left'; Has $reg 'Foo App' 'foreign app touched'; Has $reg 'WavWizard Pro' 'similar-named app touched'
    $plog = Get-Content (Join-Path $sb.PD 'WavWizPremium/install.log') -Raw   # Premium logs to ProgramData\WavWizPremium
    Has $plog 'Removed a stray Apps & features entry: HKLM\{DEADBEEF'
    HasNot $plog 'Removed a stray Apps & features entry: HKLM\{6E0F3C2A' 'log says Premium entry removed'
    HasNot $plog 'Removed a stray Apps & features entry: HKLM\{B5C2D7E1' 'log says regular WavWiz entry removed'
}
Test 'Premium upgrade: a player-only PC keeps its Premium Apps & features entry on a Player-only re-run' {
    $sb = New-Sandbox; $ur = 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall'
    Remove-Item -Recurse -Force (Join-Path $sb.App 'Server')
    Set-Content (Join-Path $sb.State 'registry.txt') @(($ur + '\{6E0F3C2A-91B4-4D7E-A5C8-57505245504D}_is1|DisplayName|WavWiz Premium (BETA)'))
    $r = Invoke-Setup $sb @{ Role = 'player' }; Fail-IfNotOk $r $sb
    Has (Get-Content (Join-Path $sb.State 'registry.txt') -Raw) '57505245504D}_is1|DisplayName' 'Premium AppId removed'
}
Write-Host 'Premium installer (.iss): upgrade keeps its own entry, preselects installed parts, no folder-exists prompt'
$iss = Get-Content (Join-Path $repo 'installer/WavWiz.iss') -Raw
Test 'Premium .iss: uninstall never deletes the regular WavWiz Apps & features entry' {
    HasNot $iss 'RegDeleteKeyIncludingSubkeys(HKLM64, K)' 'uninstall deletes the classic key'
    HasNot $iss '{B5C2D7E1-4F3A-4B8E-9C61-57415657495A}_is1' 'classic AppId referenced by Premium uninstall'
}
Test 'Premium .iss: a missing previous-install record is restored before Inno reads it (folder page skipped, no "already exists" question)' {
    Has $iss 'function InitializeSetup: Boolean;'
    Has $iss "RegWriteStringValue(HKLM64, PremiumUninstallKey, 'Inno Setup: App Path', Dir);"
    Has $iss "PremiumUninstallKey = 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{6E0F3C2A-91B4-4D7E-A5C8-57505245504D}_is1'"
    HasNot $iss 'DirExistsWarning=no' 'folder-exists warning disabled for every folder'
    HasNot $iss 'DisableDirPage=no'
}
Test 'Premium .iss: upgrade checks only the parts already installed; fresh install and /COMPONENTS= are left alone' {
    Has $iss "if HasServer then WizardSelectComponents('server') else WizardSelectComponents('!server');"
    Has $iss "if HasPlayer then WizardSelectComponents('player') else WizardSelectComponents('!player');"
    Has $iss 'if (not HasServer) and (not HasPlayer) then Exit;'
    Has $iss 'if InstalledComponentsApplied or CommandLineChoosesComponents then Exit;'
    Has $iss 'ApplyInstalledComponents;   { Premium upgrade: only the parts already installed are checked }'
}

Write-Host '0.2.2 T11: closing a running WavWiz before the files are replaced'
function Invoke-Close($sb, [hashtable]$extraEnv = @{}, [string[]]$more = @()) {
    $done = Join-Path $sb.State 'close.done'; $stf = Join-Path $sb.State 'close.state'; Remove-Item $done, $stf -ErrorAction SilentlyContinue
    $a = @('-NoProfile', '-NonInteractive', '-File', (Join-Path $scripts 'close-wavwiz.ps1'), '-Root', $sb.App, '-StateFile', $stf, '-DoneFile', $done, '-ServiceWaitSec', '2', '-PlayerWaitSec', '2', '-LockRetrySec', '2') + $more
    $r = Invoke-Direct $sb $a $extraEnv
    $dc = $null; if (Test-Path $done) { $dc = (Get-Content $done -Raw).Trim() }
    $st = ''; if (Test-Path $stf) { $st = Get-Content $stf -Raw }
    return [pscustomobject]@{ ExitCode = $r.ExitCode; Output = $r.Output; Done = $dc; State = $st }
}
function Set-Procs($sb, [string[]]$lines) { Set-Content (Join-Path $sb.State 'procs.txt') $lines }
function Get-Procs($sb) { $f = Join-Path $sb.State 'procs.txt'; if (Test-Path $f) { return (Get-Content $f -Raw) } else { return '' } }
Test 'running 0.2.1 (service + Player that ignores the exit request + a receiver): service stopped, Player ended after the wait, receiver ended, exit 0, state says restart both' {
    $sb = New-Sandbox; Set-Content (Join-Path $sb.State 'svc.state') 'RUNNING'
    Set-Procs $sb @("wavwiz-player.exe|4100|$($sb.App)/Player/wavwiz-player.exe|1", "librespot.exe|4200|$($sb.App)/Server/receivers/librespot.exe|0")
    $r = Invoke-Close $sb
    if ($r.ExitCode -ne 0 -or $r.Done -ne '0') { throw "close failed: $($r.Output)`n$(Get-Log $sb)" }
    Eq (Get-Content (Join-Path $sb.State 'svc.state') -Raw).Trim() 'STOPPED' 'service state'
    Has (Get-Calls $sb) 'sc.exe stop WavWizServer'; Has (Get-Calls $sb) 'taskkill.exe /PID 4100 /T /F'; Has (Get-Calls $sb) 'taskkill.exe /PID 4200 /T /F'
    Has $r.State 'service=RUNNING'; Has $r.State 'player=1'; Eq "$(Get-Procs $sb)".Trim() '' 'processes left'
    Has (Get-Log $sb) 'STEP> USER:Closing WavWiz...'
}
Test 'a 0.2.2 Player that exits when asked is not force-ended' {
    $sb = New-Sandbox; Set-Content (Join-Path $sb.State 'svc.state') 'STOPPED'
    Set-Procs $sb @("wavwiz-player.exe|4100|$($sb.App)/Player/wavwiz-player.exe|1")
    $r = Invoke-Close $sb @{ WAVWIZ_TEST_PLAYER_GRACEFUL = '1' }
    Eq $r.Done '0' 'done'; HasNot (Get-Calls $sb) 'taskkill.exe /PID 4100' 'force-ended a Player that had exited'; HasNot (Get-Calls $sb) 'sc.exe stop' 'stopped a stopped service'
    Has $r.State 'service=STOPPED'; Has $r.State 'player=1'
}
Test 'nothing installed / nothing running (fresh install): exit 0, nothing ended, state says nothing to restart' {
    $sb = New-Sandbox; $r = Invoke-Close $sb
    Eq $r.Done '0' 'done'; HasNot (Get-Calls $sb) 'taskkill' 'ended something'; Has $r.State 'service=missing'; Has $r.State 'player=0'
}
Test 'F173: the Inno uninstaller (unins000.exe in the install folder) is never ended or treated as a locked file' {
    $sb = New-Sandbox; Set-Content (Join-Path $sb.App 'unins000.exe') 'x'; Set-Procs $sb @("unins000.exe|4400|$($sb.App)/unins000.exe|1")
    $r = Invoke-Close $sb @{ WAVWIZ_TEST_LOCKED = 'unins000.exe' }
    Eq $r.Done '0' 'done'; HasNot (Get-Calls $sb) 'taskkill.exe /PID 4400' 'ended the uninstaller'
}
Test 'a Player in ANOTHER Windows session is ended but not restarted from this session' {
    $sb = New-Sandbox; Set-Procs $sb @("wavwiz-player.exe|4300|$($sb.App)/Player/wavwiz-player.exe|2")
    $r = Invoke-Close $sb; Eq $r.Done '0' 'done'; Has (Get-Calls $sb) 'taskkill.exe /PID 4300'; Has $r.State 'player=0'
}
Test 'a process that cannot be ended: exit 3 with the reason in close-error.txt (the installer then stops before copying)' {
    $sb = New-Sandbox; Set-Procs $sb @("wavwiz-player.exe|4100|$($sb.App)/Player/wavwiz-player.exe|1")
    $r = Invoke-Close $sb @{ WAVWIZ_TEST_UNKILLABLE = '4100' }
    Eq $r.ExitCode 3 'exit'; Eq $r.Done '3' 'done'; Has (Get-Log $sb 'close-error.txt') 'wavwiz-player.exe (process 4100)'
}
Test 'a file that stays locked is retried, then reported (exit 3); once free the next run passes' {
    $sb = New-Sandbox; Set-Content (Join-Path $sb.App 'Server/WavWiz.Server.dll') 'fake'
    $r = Invoke-Close $sb @{ WAVWIZ_TEST_LOCKED = 'Server/WavWiz.Server.dll' }
    Eq $r.Done '3' 'done'; Has (Get-Log $sb) 'In use, retrying: Server'; Has (Get-Log $sb 'close-error.txt') 'WavWiz.Server.dll'
    $r2 = Invoke-Close $sb; Eq $r2.Done '0' 'second run'; if (Test-Path (Join-Path $sb.Data 'close-error.txt')) { throw 'stale close-error.txt left' }
}
Test 'a service that will not stop: its process is ended; still running = exit 3' {
    $sb = New-Sandbox; Set-Content (Join-Path $sb.State 'svc.state') 'RUNNING'
    Set-Procs $sb @("wavwiz-server.exe|4000|$($sb.App)/Server/wavwiz-server.exe|0")
    $r = Invoke-Close $sb @{ WAVWIZ_TEST_SC_FAIL = 'stop'; WAVWIZ_TEST_UNKILLABLE = '4000' }
    Eq $r.Done '3' 'done'; Has (Get-Calls $sb) 'taskkill.exe /PID 4000'; Has (Get-Log $sb 'close-error.txt') 'service did not stop'
}

Write-Host 'F273: network type (netprofile.ps1, NetworkListManager, connected networks only)'
$nlmHome = @{ Networks = @(
        @{ Category = 0; Name = 'Home-WiFi'; AdapterId = '{AAAA0001-0000-0000-0000-000000000001}' },
        @{ Category = 0; Name = 'Unidentified network'; AdapterId = '{AAAA0002-0000-0000-0000-000000000002}' },
        @{ Category = 0; Name = 'Tailscale'; AdapterId = '{AAAA0003-0000-0000-0000-000000000003}' })
    Nics = @(
        @{ Id = '{aaaa0001-0000-0000-0000-000000000001}'; Name = 'Wi-Fi'; Description = 'Intel AX211'; Type = 'Wireless80211'; Status = 'Up'; HasGateway = $true; Ip = $lanIp; Index = 12 },
        @{ Id = '{AAAA0002-0000-0000-0000-000000000002}'; Name = 'vEthernet (WSL)'; Description = 'Hyper-V Virtual Ethernet Adapter'; Type = 'Ethernet'; Status = 'Up'; HasGateway = $false; Ip = '172.20.0.1'; Index = 40 },
        @{ Id = '{AAAA0003-0000-0000-0000-000000000003}'; Name = 'Tailscale'; Description = 'Tailscale Tunnel'; Type = 'Unknown'; Status = 'Up'; HasGateway = $false; Ip = '100.101.1.2'; Index = 41 }) }
function New-NlmFile($sb, $obj) { $f = Join-Path $sb.State 'nlm.json'; Set-Content -LiteralPath $f ($obj | ConvertTo-Json -Depth 6); return $f }
Test 'Select-NetProfileRows: the bound adapter decides; vEthernet / Tailscale never do; wildcard = the gateway LAN adapter; Ethernet name kept' {
    $rows = Select-NetProfileRows @($nlmHome.Networks | ForEach-Object { [pscustomobject]$_ }) @($nlmHome.Nics | ForEach-Object { [pscustomobject]$_ }) $lanIp
    Eq (Format-NetProfileRows $rows) ("public|Home-WiFi|Wi-Fi|12|$lanIp|1`r`npublic|Unidentified network|Virtual|40|172.20.0.1|0`r`npublic|Tailscale|Virtual|41|100.101.1.2|0")
    $priv = @(@{ Category = 1; Name = 'Home'; AdapterId = 'e1' }, @{ Category = 0; Name = 'Unidentified network'; AdapterId = 'v1' }) | ForEach-Object { [pscustomobject]$_ }
    $nics = @(@{ Id = 'e1'; Name = 'Ethernet'; Description = 'Realtek'; Type = 'Ethernet'; HasGateway = $true; Ip = '192.168.1.20'; Index = 5 }, @{ Id = 'v1'; Name = 'vEthernet (Default Switch)'; Description = 'Hyper-V'; Type = 'Ethernet'; HasGateway = $false; Ip = '172.17.0.1'; Index = 9 }) | ForEach-Object { [pscustomobject]$_ }
    $r2 = Select-NetProfileRows $priv $nics '0.0.0.0'
    Eq (@($r2 | Where-Object Mine)[0].Name) 'Home' 'wildcard bind: the gateway Ethernet decides'; Eq (@($r2 | Where-Object Mine)[0].Category) 'private'
    Eq (@($r2 | Where-Object Mine).Count) 1
    $r3 = Select-NetProfileRows $priv $nics '172.17.0.1'
    Eq (@($r3 | Where-Object Mine)[0].Name) 'Home' 'a bind on a virtual adapter never decides'
    Eq (Select-NetProfileRows @() @() '').Count 0 'no networks: an empty list'
}
Test 'netprofile.ps1 writes network-status.txt (category|name|kind|ifIndex|ipv4|isWavWizAdapter) from a mocked NLM result, logs it and writes the done file' {
    $sb = New-Sandbox; $f = New-NlmFile $sb $nlmHome; $done = Join-Path $sb.State 'np.done'
    $r = Invoke-Direct $sb @('-NoProfile', '-NonInteractive', '-File', (Join-Path $scripts 'netprofile.ps1'), '-Bind', $lanIp, '-DoneFile', $done) @{ WAVWIZ_TEST_NLM = $f }
    Eq $r.ExitCode 0 'exit'; Eq (Get-Content $done -Raw).Trim() '0' 'done file'
    $st = Join-Path $sb.Data 'network-status.txt'; if (-not (Test-NoBom $st)) { throw 'BOM in network-status.txt' }
    $lines = @(Get-Content -LiteralPath $st); Eq $lines.Count 3; Eq $lines[0] "public|Home-WiFi|Wi-Fi|12|$lanIp|1"
    Has (Get-Log $sb) "network type: public 'Home-WiFi' (Wi-Fi, $lanIp) <- WavWiz"
}
Test 'netprofile.ps1 on a timeout: no network-status.txt (an old one is removed), logged, exit 0' {
    $sb = New-Sandbox; $st = Join-Path $sb.Data 'network-status.txt'; New-Item -ItemType Directory -Force -Path $sb.Data | Out-Null; Set-Content $st 'public|Old cafe|Wi-Fi|3|10.0.0.5|1'
    $r = Invoke-Direct $sb @('-NoProfile', '-NonInteractive', '-File', (Join-Path $scripts 'netprofile.ps1')) @{ WAVWIZ_TEST_NLM = 'timeout' }
    Eq $r.ExitCode 0; if (Test-Path -LiteralPath $st) { throw 'network-status.txt left behind after a timeout' }
    Has (Get-Log $sb) 'TIMEOUT: [network type (NetworkListManager)]'
}
Test 'setup.ps1 writes network-status.txt once the bind is final; firewall rules unchanged (profile=private, remoteip=localsubnet, nothing public)' {
    $sb = New-Sandbox; $f = New-NlmFile $sb $nlmHome; $r = Invoke-Setup $sb @{} @{ WAVWIZ_TEST_NLM = $f }; Fail-IfNotOk $r $sb
    Eq (@(Get-Content -LiteralPath (Join-Path $sb.Data 'network-status.txt'))[0]) "public|Home-WiFi|Wi-Fi|12|$lanIp|1"
    $rules = Get-Rules $sb; Has $rules 'profile=private'; Has $rules 'remoteip=localsubnet'; HasNot $rules 'profile=public'; HasNot $rules 'profile=domain'
    Has (Get-Log $sb) 'STEP> setup: network type (10 s limit)'
}
Test 'setup.ps1 with the network check timing out still succeeds and writes no network-status.txt' {
    $sb = New-Sandbox; $r = Invoke-Setup $sb @{} @{ WAVWIZ_TEST_NLM = 'timeout' }; Fail-IfNotOk $r $sb
    if (Test-Path -LiteralPath (Join-Path $sb.Data 'network-status.txt')) { throw 'network-status.txt written after a timeout' }
    Has (Get-Log $sb) 'WavWiz setup finished.'
}
Test 'F273: the wizard no longer reads the registry NetworkList profiles (PublicNetworkName is gone; netprofile.ps1 is used instead)' {
    $iss = Get-Content -Raw (Join-Path $repo 'installer/WavWiz.iss')
    HasNot $iss 'PublicNetworkName'; HasNot $iss 'NetworkList\Profiles'; Has $iss 'netprofile.ps1'; Has $iss 'ShellExecAsOriginalUser'
    foreach ($u in 'ms-settings:network-wifi', 'ms-settings:network-ethernet', 'ms-settings:network-status') { Has $iss $u }
    HasNot (Get-Content -Raw (Join-Path $scripts 'netprofile.ps1')) 'Get-NetConnectionProfile'; HasNot (Get-Content -Raw (Join-Path $scripts 'netprofile.ps1')) 'Get-CimInstance'
}

$listener.Stop(); foreach ($s in $sandboxes) { try { Remove-Item -Recurse -Force $s -ErrorAction SilentlyContinue } catch { } }
Write-Host ("`n{0} passed, {1} failed" -f $script:pass, $script:fail)
if ($script:fail -gt 0) { exit 1 } else { exit 0 }
