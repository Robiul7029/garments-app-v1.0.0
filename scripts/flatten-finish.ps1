# Step 3 - Clean up what is left of the nested folder, after flatten-merge.ps1.
#  - nested .git   -> moved to backup_before_flatten\inner-git-history (full history already in inner-repo.bundle)
#  - node_modules  -> deleted (regenerable with `npm install`)
#  - dist/.firebase-> deleted (regenerable build output / firebase cache)
#  - leftover 11 conflicting src files -> copied to backup_before_flatten\inner-only-conflicts-*/ if not already there
# Then the inner folder must be empty to be removed.
param([switch]$Force)
$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
$innerDir = Join-Path $root 'garments-full-app'
$backup = Join-Path $root 'backup_before_flatten'

if (-not (Test-Path -LiteralPath $innerDir)) { Write-Host "Nothing to do: $innerDir does not exist"; exit 0 }

# 1) keep the nested git folder
$gitKeep = Join-Path $backup 'inner-git-history'
if (Test-Path -LiteralPath (Join-Path $innerDir '.git')) {
    if (Test-Path -LiteralPath $gitKeep) { throw "Already exists: $gitKeep" }
    Move-Item -LiteralPath (Join-Path $innerDir '.git') -Destination $gitKeep
    Write-Host "nested .git      -> $gitKeep"
}

# 2) preserve the remaining (conflicting) source files that are not identical to root
$conflictRoot = Join-Path $backup 'inner-only-conflicts-after-flatten'
foreach ($f in @(Get-ChildItem -LiteralPath (Join-Path $innerDir 'src') -Recurse -File -Force -ErrorAction SilentlyContinue)) {
    $rel = $f.FullName.Substring($innerDir.Length).TrimStart('\')
    $rootFile = Join-Path $root $rel
    if ((Test-Path -LiteralPath $rootFile) -and ((Get-FileHash -LiteralPath $rootFile).Hash -eq (Get-FileHash -LiteralPath $f.FullName).Hash)) { continue }
    $dest = Join-Path $conflictRoot (Split-Path $rel -Parent)
    New-Item -ItemType Directory -Path $dest -Force | Out-Null
    Copy-Item -LiteralPath $f.FullName -Destination $dest -Force
    Write-Host "kept inner copy  -> $rel"
}

# 3) regenerable leftovers
foreach ($d in @('node_modules', 'dist', '.firebase')) {
    $p = Join-Path $innerDir $d
    if (Test-Path -LiteralPath $p) {
        if ($Force) {
            Remove-Item -LiteralPath $p -Recurse -Force
            Write-Host "deleted          -> $d\"
        } else {
            Write-Host "would delete     -> $d\ (use -Force)"
        }
    }
}

# 4) report what is left
$left = @(Get-ChildItem -LiteralPath $innerDir -Force -Recurse -File -ErrorAction SilentlyContinue)
Write-Host "files left in garments-full-app: $($left.Count)"
if ($left.Count -gt 0) { $left | Select-Object -First 20 | ForEach-Object { Write-Host ("  " + $_.FullName.Substring($innerDir.Length)) } }
