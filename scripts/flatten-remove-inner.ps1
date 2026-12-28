# Step 4 - Remove the now-empty nested folder.
# Safety: any file still inside is checked first. Identical-to-root or already-merged files may go;
# anything else is copied to backup_before_flatten\inner-leftover before the folder is removed.
$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
$innerDir = Join-Path $root 'garments-full-app'
$backup = Join-Path $root 'backup_before_flatten'

if (-not (Test-Path -LiteralPath $innerDir)) { Write-Host "Already gone: $innerDir"; exit 0 }

$preserve = New-Object System.Collections.ArrayList
foreach ($f in @(Get-ChildItem -LiteralPath $innerDir -Recurse -File -Force)) {
    $rel = $f.FullName.Substring($innerDir.Length).TrimStart('\')
    $rootFile = Join-Path $root $rel
    $sameAsRoot = (Test-Path -LiteralPath $rootFile) -and ((Get-FileHash -LiteralPath $rootFile).Hash -eq (Get-FileHash -LiteralPath $f.FullName).Hash)
    $inBackup = Test-Path -LiteralPath (Join-Path $backup "files\garments-full-app\$rel")
    if (-not $sameAsRoot -and -not $inBackup) { [void]$preserve.Add($f) }
}

if ($preserve.Count -gt 0) {
    $dest = Join-Path $backup 'inner-leftover'
    foreach ($f in $preserve) {
        $rel = $f.FullName.Substring($innerDir.Length).TrimStart('\')
        $dir = Join-Path $dest (Split-Path $rel -Parent)
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
        Copy-Item -LiteralPath $f.FullName -Destination $dir -Force
        Write-Host "preserved -> $rel"
    }
} else {
    Write-Host "Every remaining file is either identical to the root or already in the backup."
}

Remove-Item -LiteralPath $innerDir -Recurse -Force
Write-Host "removed $innerDir"
Write-Host "exists now: $(Test-Path -LiteralPath $innerDir)"
