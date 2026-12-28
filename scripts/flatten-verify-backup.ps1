# Step 1b - Verify backup_before_flatten\files against the live project by hashing every file path + size.
$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
$files = Join-Path $root 'backup_before_flatten\files'
$exclude = @('backup_before_flatten', 'backup-run.log', 'backup-run.err.log', 'scripts\flatten-backup.ps1',
             'scripts\flatten-verify-backup.ps1', 'scripts\flatten-merge.ps1', 'scripts\flatten-finish.ps1')

function Get-Map([string]$path, [string]$base) {
    $m = @{}
    Get-ChildItem -LiteralPath $path -Recurse -File -Force -ErrorAction SilentlyContinue | ForEach-Object {
        $m[$_.FullName.Substring($base.Length).TrimStart('\')] = $_.Length
    }
    return $m
}

$src = Get-Map $root $root
foreach ($e in $exclude) { $src.Remove($e) }
$dst = Get-Map $files $files

$missing = @($src.Keys | Where-Object { -not $dst.ContainsKey($_) })
$sizeDiff = @($src.Keys | Where-Object { $dst.ContainsKey($_) -and $dst[$_] -ne $src[$_] })
$extra = @($dst.Keys | Where-Object { -not $src.ContainsKey($_) })

$out = @()
$out += "source files : $($src.Count) ($([math]::Round((($src.Values | Measure-Object -Sum).Sum)/1MB,1)) MB)"
$out += "backup files : $($dst.Count) ($([math]::Round((($dst.Values | Measure-Object -Sum).Sum)/1MB,1)) MB)"
$out += "missing      : $($missing.Count)"
$out += "size mismatch: $($sizeDiff.Count)"
$out += "extra        : $($extra.Count)"
$missing | Select-Object -First 30 | ForEach-Object { $out += "  MISSING: $_" }
$sizeDiff | Select-Object -First 30 | ForEach-Object { $out += "  SIZE DIFF: $_ ($($src[$_]) vs $($dst[$_]))" }
$extra | Select-Object -First 30 | ForEach-Object { $out += "  EXTRA: $_" }

# spot-check content hashes of the critical files
foreach ($f in @('package.json', 'vite.config.js', 'index.html', 'firestore.rules', 'firebase.json', '.env', '.firebaserc', 'src\App.jsx', 'garments-full-app\src\components\Sidebar.jsx', 'garments-full-app\package.json')) {
    $a = Get-FileHash -LiteralPath (Join-Path $root $f) -Algorithm SHA256
    $b = Get-FileHash -LiteralPath (Join-Path $files $f) -Algorithm SHA256
    $out += ("{0,-55} {1}" -f $f, $(if ($a.Hash -eq $b.Hash) { 'HASH OK' } else { 'HASH MISMATCH' }))
}

$out | Write-Host
$out | Set-Content (Join-Path $root 'backup_before_flatten\BACKUP-VERIFY.txt')
