# From a checkout with a local package: .\install.ps1 -Local
# From GitHub Releases: irm https://raw.githubusercontent.com/during-morning/Salvia/main/install.ps1 | iex
# SALVIA_VERSION pins a release. -NoPath leaves the user's environment unchanged.
param(
  [switch]$Local,
  [string]$InstallDir = (Join-Path $env:LOCALAPPDATA 'Programs\Salvia'),
  [switch]$NoPath
)

& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  if (-not [Environment]::Is64BitOperatingSystem) { throw 'Salvia requires 64-bit Windows.' }
  $repo = 'during-morning/Salvia'
  $version = $env:SALVIA_VERSION -replace '^v', ''
  if ($Local) {
    $version = (Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $PSScriptRoot 'package.json') | ConvertFrom-Json).version
  } elseif (-not $version) {
    $res = Invoke-WebRequest "https://github.com/$repo/releases/latest" -UseBasicParsing -Method Head
    $uri = if ($res.BaseResponse.ResponseUri) { $res.BaseResponse.ResponseUri } else { $res.BaseResponse.RequestMessage.RequestUri }
    $version = ($uri.AbsoluteUri -split '/')[-1] -replace '^v', ''
  }
  if ($version -notmatch '^\d+\.\d+\.\d+(-[0-9a-z.-]+)?$') { throw 'Salvia: invalid or missing release version.' }

  $name = "salvia-$version-windows-x64"
  $dir = [IO.Path]::GetFullPath($InstallDir)
  $id = [Guid]::NewGuid().ToString('N')
  $tmp = Join-Path ([IO.Path]::GetTempPath()) "salvia-$id"
  $stage = Join-Path $dir "salvia-$id.exe"
  $exe = Join-Path $dir 'salvia.exe'
  $backup = Join-Path $dir "salvia-$id.bak"
  New-Item -ItemType Directory -Path $tmp | Out-Null
  try {
    if ($Local) {
      $source = Join-Path $PSScriptRoot 'dist-local\release'
      if (-not (Test-Path -LiteralPath (Join-Path $source "$name.zip"))) { $source = Join-Path $PSScriptRoot 'dist\release' }
      if (-not (Test-Path -LiteralPath (Join-Path $source "$name.zip"))) {
        throw 'Build the local ZIP first: npm run build && node scripts/package.mjs'
      }
    } else {
      $source = $tmp
      $url = "https://github.com/$repo/releases/download/v$version"
      Write-Host "Downloading Salvia $version..."
      foreach ($asset in @('SHA256SUMS.txt', "$name.zip")) {
        Invoke-WebRequest "$url/$asset" -OutFile (Join-Path $tmp $asset) -UseBasicParsing
      }
    }

    $zip = Join-Path $source "$name.zip"
    $manifest = Get-Content -LiteralPath (Join-Path $source 'SHA256SUMS.txt')
    $pattern = '^([0-9a-fA-F]{64})\s+\*?' + [Regex]::Escape("$name.zip") + '$'
    $expected = @($manifest | ForEach-Object { if ($_ -match $pattern) { $Matches[1] } })
    if ($expected.Count -ne 1 -or (Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash -ne $expected[0]) {
      throw 'Salvia: ZIP checksum failed. Installation stopped.'
    }

    Expand-Archive -LiteralPath $zip -DestinationPath $tmp -Force
    $package = Join-Path $tmp $name
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    Move-Item -LiteralPath (Join-Path $package 'salvia.exe') -Destination $stage
    # Smoke test the new binary before replacing an existing install.
    $oldHome = $env:SALVIA_HOME
    try {
      $env:SALVIA_HOME = Join-Path $tmp 'check'
      $help = & $stage --help
      if ($LASTEXITCODE -ne 0 -or -not $help) { throw 'Salvia failed its startup check.' }
    } finally {
      $env:SALVIA_HOME = $oldHome
    }

    if (Test-Path -LiteralPath $exe) {
      [IO.File]::Replace($stage, $exe, $backup)
      Remove-Item -LiteralPath $backup -ErrorAction SilentlyContinue
    } else {
      Move-Item -LiteralPath $stage -Destination $exe
    }
    foreach ($file in @('README.md', 'LEGAL.txt')) {
      $doc = Join-Path $package $file
      if (Test-Path -LiteralPath $doc) { Copy-Item -LiteralPath $doc -Destination $dir -Force }
    }
    $docs = Join-Path $package 'docs'
    if (Test-Path -LiteralPath $docs) {
      $docDir = Join-Path $dir 'docs'
      New-Item -ItemType Directory -Path $docDir -Force | Out-Null
      Get-ChildItem -LiteralPath $docs -Filter '*.md' -File | Copy-Item -Destination $docDir -Force
    }
  } finally {
    if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -ErrorAction SilentlyContinue }
    if ((Split-Path -Leaf $tmp) -eq "salvia-$id" -and (Split-Path -Parent $tmp) -eq [IO.Path]::GetTempPath().TrimEnd('\')) {
      Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
    }
  }

  if (-not $NoPath) {
    $userPath = [string][Environment]::GetEnvironmentVariable('Path', 'User')
    if (($userPath -split ';') -notcontains $dir) {
      [Environment]::SetEnvironmentVariable('Path', (($userPath.TrimEnd(';'), $dir) -join ';').TrimStart(';'), 'User')
    }
    if (($env:Path -split ';') -notcontains $dir) { $env:Path = "$dir;$env:Path" }
  }
  Write-Host "Installed Salvia $version at $exe"
  Write-Host 'Run salvia --help for usage.'
}
