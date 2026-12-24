$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$mirror = Join-Path $repoRoot '.cache\models.dev.git'
$portableExport = Join-Path $repoRoot '.cache\models.dev-portable'
$portableProviders = Join-Path $portableExport 'providers'
$exportScript = Join-Path $PSScriptRoot 'export-models-dev-portable.mjs'
$refreshScript = Join-Path $PSScriptRoot 'refresh-model-catalog-source.mjs'
$upstream = 'https://github.com/anomalyco/models.dev.git'

# Windows PowerShell does not stop on a native command's exit code.
function Assert-NativeSuccess([string]$step) {
  if ($LASTEXITCODE -ne 0) {
    throw "$step failed with exit code $LASTEXITCODE"
  }
}

foreach ($script in @($exportScript, $refreshScript)) {
  if (!(Test-Path $script)) {
    throw "Missing script at $script"
  }
}

if (!(Test-Path $mirror)) {
  $mirrorParent = Split-Path -Parent $mirror
  if (!(Test-Path $mirrorParent)) {
    New-Item -ItemType Directory -Path $mirrorParent -Force | Out-Null
  }

  Write-Output "Bootstrapping models.dev bare mirror at $mirror..."
  git clone --bare $upstream $mirror
  Assert-NativeSuccess 'git clone'
}

# A bare clone has no remote-tracking refs, so read the upstream default branch
# from the remote and fetch it with an explicit refspec.
$symref = git --git-dir=$mirror ls-remote --symref origin HEAD
Assert-NativeSuccess 'git ls-remote'
$headLine = @($symref) | Where-Object { $_ -match '^ref: refs/heads/(\S+)\s+HEAD$' } | Select-Object -First 1
if (!$headLine -or $headLine -notmatch '^ref: refs/heads/(\S+)\s+HEAD$') {
  throw "Unable to resolve the default branch of $upstream"
}
$defaultBranch = $Matches[1]

Write-Output "Fetching models.dev $defaultBranch..."
git --git-dir=$mirror fetch --prune origin ("+refs/heads/{0}:refs/heads/{0}" -f $defaultBranch)
Assert-NativeSuccess 'git fetch'
git --git-dir=$mirror symbolic-ref HEAD ("refs/heads/{0}" -f $defaultBranch)
Assert-NativeSuccess 'git symbolic-ref'
$commit = (git --git-dir=$mirror rev-parse HEAD).Trim()
Assert-NativeSuccess 'git rev-parse'
Write-Output "Mirror HEAD: $defaultBranch $commit"

Write-Output "Exporting Windows-portable models.dev copy..."
node $exportScript --mirror $mirror --output $portableExport
Assert-NativeSuccess 'Portable export'

Write-Output "Creating a reviewable ADDOM model catalog candidate..."
node $refreshScript --input $portableProviders --mirror $mirror
Assert-NativeSuccess 'Catalog refresh'

Write-Output "models.dev sync complete. Review .cache\model-catalog-review\refresh-report.md before running npm run catalog:accept:refresh."
