# Step 2 - Flatten garments-full-app\ into the project root, safely.
#  - never overwrites a root file that already exists (conflicts are listed instead)
#  - skips regenerable/heavy leftovers (node_modules, dist, .firebase, the nested .git)
#  - -DryRun lists every action without touching anything
param([switch]$DryRun)
$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
$innerDir = Join-Path $root 'garments-full-app'   # NOT $inner: that is a read-only automatic variable
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$conflictsDir = Join-Path $root "backup_before_flatten\inner-only-conflicts-$stamp"
$skipTop = @('node_modules', 'dist', '.firebase', '.git')

$moved = New-Object System.Collections.ArrayList
$conflicts = New-Object System.Collections.ArrayList
$skipped = New-Object System.Collections.ArrayList

function Merge-NestedFolder([string]$rel) {
    $srcDir = Join-Path $innerDir $rel
    $dstDir = if ($rel) { Join-Path $root $rel } else { $root }
    if (-not (Test-Path -LiteralPath $dstDir)) { New-Item -ItemType Directory -Path $dstDir -Force | Out-Null }
    # IMPORTANT: $item is also an automatic variable in PowerShell 5.1 scripts - use a normal name.
    foreach ($entry in @(Get-ChildItem -LiteralPath $srcDir -Force -ErrorAction Stop)) {
        if ($entry.PSIsContainer) {
            if (-not $rel -and ($skipTop -contains $entry.Name)) { [void]$skipped.Add("$($entry.Name)\ (regenerable / nested repo)"); continue }
            Merge-NestedFolder $(if ($rel) { Join-Path $rel $entry.Name } else { $entry.Name })
            continue
        }
        $childRel = if ($rel) { Join-Path $rel $entry.Name } else { $entry.Name }
        $dst = Join-Path $dstDir $entry.Name
        if (-not (Test-Path -LiteralPath $dst)) {
            if (-not $DryRun) { Move-Item -LiteralPath $entry.FullName -Destination $dst }
            [void]$moved.Add($childRel)
            continue
        }
        $same = (Get-FileHash -LiteralPath $entry.FullName -Algorithm SHA256).Hash -eq (Get-FileHash -LiteralPath $dst -Algorithm SHA256).Hash
        if ($same) {
            if (-not $DryRun) { Remove-Item -LiteralPath $entry.FullName -Force }
            [void]$moved.Add("$childRel (identical duplicate, removed)")
        } else {
            if (-not $DryRun) {
                $cDir = Join-Path $conflictsDir $rel
                New-Item -ItemType Directory -Path $cDir -Force | Out-Null
                Copy-Item -LiteralPath $entry.FullName -Destination $cDir
            }
            $r = Get-Item -LiteralPath $dst
            [void]$conflicts.Add("$childRel  [root $($r.Length) B / $($r.LastWriteTime.ToString('yyyy-MM-dd')) vs inner $($entry.Length) B / $($entry.LastWriteTime.ToString('yyyy-MM-dd'))]")
        }
    }
}

Merge-NestedFolder ''

$out = @()
$out += "MODE: $(if ($DryRun) { 'DRY RUN (nothing changed)' } else { 'APPLIED' })"
$out += "moved/merged files : $($moved.Count)"
$out += "kept root version  : $($conflicts.Count)  (inner copies saved to $conflictsDir)"
$out += "skipped            : $($skipped.Count)"
$out += ''
$out += '--- SKIPPED ---'; $out += $skipped
$out += '--- CONFLICTS (root version kept) ---'; $out += $conflicts
$out += '--- MOVED ---'; $out += $moved
$out | Write-Host
if (-not $DryRun) { $out | Set-Content (Join-Path $root 'backup_before_flatten\MERGE-REPORT.txt') }
