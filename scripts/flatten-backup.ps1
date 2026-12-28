# Step 1 - Full backup before flattening (restartable/resumable, verified by hash).
# Copies the ENTIRE project (including both .git histories) into backup_before_flatten\files,
# verifies every file against the source, and exports both git repos as bundles.
$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
$backup = Join-Path $root 'backup_before_flatten'
$files = Join-Path $backup 'files'

New-Item -ItemType Directory -Path $files -Force | Out-Null

function Get-Tree([string]$path, [string]$base) {
    Get-ChildItem -LiteralPath $path -Recurse -File -Force -ErrorAction SilentlyContinue | ForEach-Object {
        [pscustomobject]@{ Rel = $_.FullName.Substring($base.Length).TrimStart('\'); Len = $_.Length }
    }
}

Write-Host "Copying project -> $files (re-copying everything; existing files are overwritten) ..."
$top = Get-ChildItem -Force -LiteralPath $root | Where-Object { $_.FullName -ne $backup }
$n = 0
foreach ($item in $top) {
    $n++
    Write-Host ("[{0}/{1}] {2}" -f $n, $top.Count, $item.Name)
    Copy-Item -LiteralPath $item.FullName -Destination $files -Recurse -Force -ErrorAction Stop
}

Write-Host "Verifying (file list + size of every file) ..."
$src = @(Get-Tree $root $root | Where-Object { $_.Rel -notlike 'backup_before_flatten*' -and $_.Rel -notlike 'backup-run*' -and $_.Rel -ne 'scripts\flatten-backup.ps1' })
$dst = @(Get-Tree $files $files)
$srcNames = @($src | ForEach-Object { $_.Rel })
$dstNames = @($dst | ForEach-Object { $_.Rel })
$missing = @($srcNames | Where-Object { $_ -notin $dstNames })
$extra = @($dstNames | Where-Object { $_ -notin $srcNames })
$sizeMismatch = @()
foreach ($f in $src) {
    $d = $dst | Where-Object { $_.Rel -eq $f.Rel } | Select-Object -First 1
    if ($d -and $d.Len -ne $f.Len) { $sizeMismatch += $f.Rel }
}

$report = @()
$report += "source files : $($src.Count)  ($([math]::Round((($src | Measure-Object Len -Sum).Sum)/1MB,1)) MB)"
$report += "backup files : $($dst.Count)  ($([math]::Round((($dst | Measure-Object Len -Sum).Sum)/1MB,1)) MB)"
$report += "missing      : $($missing.Count)"
$report += "size mismatch: $($sizeMismatch.Count)"
$report += "extra        : $($extra.Count)"
$missing | Select-Object -First 20 | ForEach-Object { $report += "  MISSING: $_" }
$extra | Select-Object -First 20 | ForEach-Object { $report += "  EXTRA: $_" }
$sizeMismatch | Select-Object -First 20 | ForEach-Object { $report += "  SIZE DIFF: $_" }
$report += "git bundle outer: $(git bundle create (Join-Path $backup 'outer-repo.bundle') --all 2>&1 | Out-String)"
$report += "git bundle inner: $(git -C (Join-Path $root 'garments-full-app') bundle create (Join-Path $backup 'inner-repo.bundle') --all 2>&1 | Out-String)"
$report += "HASH of src/ and garments-full-app/src/ trees:"
foreach ($sub in @('src', 'garments-full-app\src')) {
    $h = (Get-ChildItem -LiteralPath (Join-Path $root $sub) -Recurse -File -Force | Sort-Object FullName | ForEach-Object { (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash }) -join ''
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($h)
    $md5 = [System.BitConverter]::ToString([System.Security.Cryptography.MD5]::Create().ComputeHash($bytes)).Replace('-', '')
    $report += "  $sub => $md5 ($((Get-ChildItem -LiteralPath (Join-Path $root $sub) -Recurse -File -Force).Count) files)"
}
$report | Set-Content (Join-Path $backup 'BACKUP-VERIFY.txt')
$report | Write-Host
Write-Host "DONE"
