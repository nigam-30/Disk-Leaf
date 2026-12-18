# DiskLeaf Post-Install LaTeX Compilers & Overleaf/Prism Core Libraries Setup
# Installs Tectonic and portable TinyTeX (pdfLaTeX, XeLaTeX, LuaLaTeX + tlmgr)
# directly inside DiskLeaf's install directory ($InstallDir) so the app is
# self-contained even if external MiKTeX/TeX Live is removed.
# Runs during NSIS installation (non-fatal if offline).

param(
    [string]$InstallDir = ""
)

$ErrorActionPreference = "Continue"
$ProgressPreference = "SilentlyContinue"

if ([string]::IsNullOrWhiteSpace($InstallDir)) {
    if ($PSScriptRoot) {
        $InstallDir = Split-Path -Parent $PSScriptRoot
    } else {
        $InstallDir = Join-Path $env:LOCALAPPDATA "com.diskleaf.app"
    }
}

$BinDir = Join-Path $InstallDir "bin"
$TexDir = Join-Path $InstallDir "tex"
$LogFile = Join-Path $InstallDir "latex-setup.log"

try {
    New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
    $ProbeFile = Join-Path $BinDir ".write-probe"
    Set-Content -Path $ProbeFile -Value "ok" -ErrorAction Stop
    Remove-Item -Path $ProbeFile -Force -ErrorAction SilentlyContinue
} catch {
    # Fallback if $InstallDir is read-only (e.g. non-elevated run under Program Files)
    $FallbackRoot = Join-Path $env:LOCALAPPDATA "com.diskleaf.app"
    $BinDir = Join-Path $FallbackRoot "bin"
    $TexDir = Join-Path $FallbackRoot "tex"
    $LogFile = Join-Path $FallbackRoot "latex-setup.log"
    New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
}

function Write-Log {
    param([string]$Message)
    $ts = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    $line = "[$ts] $Message"
    Add-Content -Path $LogFile -Value $line -ErrorAction SilentlyContinue
    Write-Output $line
}

Write-Log "Starting DiskLeaf self-contained LaTeX setup in $InstallDir (BinDir=$BinDir, TexDir=$TexDir)..."

# 1. Ensure Tectonic is installed in $BinDir (zero-config, auto-fetches CTAN packages on demand)
$TectonicExe = Join-Path $BinDir "tectonic.exe"
if (-not (Test-Path $TectonicExe)) {
    try {
        Write-Log "Downloading Tectonic 0.15.0 into $BinDir..."
        $TectonicUrl = "https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%400.15.0/tectonic-0.15.0-x86_64-pc-windows-msvc.zip"
        $ZipPath = Join-Path $BinDir "tectonic.zip"
        Invoke-WebRequest -Uri $TectonicUrl -OutFile $ZipPath -TimeoutSec 120
        Expand-Archive -Path $ZipPath -DestinationPath $BinDir -Force
        Remove-Item $ZipPath -Force -ErrorAction SilentlyContinue
        if (Test-Path $TectonicExe) {
            Write-Log "Tectonic installed to $TectonicExe"
        }
    } catch {
        Write-Log "Warning: Could not download Tectonic (offline or blocked): $($_.Exception.Message)"
    }
} else {
    Write-Log "Tectonic already available at $TectonicExe."
}

# 2. Ensure portable TinyTeX (pdfLaTeX, XeLaTeX, LuaLaTeX, tlmgr) is installed in $TexDir
$PdflatexWin = Join-Path $TexDir "bin\windows\pdflatex.exe"
$PdflatexWin32 = Join-Path $TexDir "bin\win32\pdflatex.exe"
if (-not (Test-Path $PdflatexWin) -and -not (Test-Path $PdflatexWin32)) {
    try {
        Write-Log "Resolving latest TinyTeX Windows release..."
        $TinyTexUrl = "https://github.com/rstudio/tinytex-releases/releases/download/v2026.12.04/TinyTeX-v2026.12.04.zip"
        try {
            $rel = Invoke-RestMethod -Uri "https://api.github.com/repos/rstudio/tinytex-releases/releases/latest" -TimeoutSec 20
            $asset = $rel.assets | Where-Object { $_.name -match "^TinyTeX-v.*\.zip$" } | Select-Object -First 1
            if ($asset -and $asset.browser_download_url) {
                $TinyTexUrl = $asset.browser_download_url
            }
        } catch {
            Write-Log "Using fallback TinyTeX URL: $TinyTexUrl"
        }

        $TempExtract = Join-Path $env:TEMP ("diskleaf-tinytex-" + [guid]::NewGuid().ToString("N"))
        New-Item -ItemType Directory -Force -Path $TempExtract | Out-Null
        $TinyZip = Join-Path $TempExtract "tinytex.zip"

        Write-Log "Downloading portable TinyTeX from $TinyTexUrl..."
        Invoke-WebRequest -Uri $TinyTexUrl -OutFile $TinyZip -TimeoutSec 300

        Write-Log "Extracting TinyTeX into $TexDir..."
        Expand-Archive -Path $TinyZip -DestinationPath $TempExtract -Force
        Remove-Item $TinyZip -Force -ErrorAction SilentlyContinue

        $ExtractedRoot = Join-Path $TempExtract "TinyTeX"
        if (-not (Test-Path $ExtractedRoot)) {
            $FirstDir = Get-ChildItem -Path $TempExtract -Directory | Select-Object -First 1
            if ($FirstDir) { $ExtractedRoot = $FirstDir.FullName } else { $ExtractedRoot = $TempExtract }
        }

        if (Test-Path $TexDir) {
            Remove-Item -Path $TexDir -Recurse -Force -ErrorAction SilentlyContinue
        }
        New-Item -ItemType Directory -Force -Path $TexDir | Out-Null
        Get-ChildItem -Path $ExtractedRoot -Force | ForEach-Object {
            Move-Item -Path $_.FullName -Destination $TexDir -Force
        }
        Remove-Item -Path $TempExtract -Recurse -Force -ErrorAction SilentlyContinue

        if ((Test-Path $PdflatexWin) -or (Test-Path $PdflatexWin32)) {
            Write-Log "Portable TinyTeX installed to $TexDir"
        } else {
            Write-Log "Warning: TinyTeX extracted but pdflatex.exe was not found in $TexDir\bin"
        }
    } catch {
        Write-Log "Warning: Could not download/install portable TinyTeX: $($_.Exception.Message)"
    }
} else {
    Write-Log "Portable TinyTeX already available in $TexDir."
}

# Curated Overleaf & Prism standard CTAN packages
$CorePackages = @(
    "amsmath", "amsfonts", "amssymb", "mathtools", "amsthm", "thmtools",
    "geometry", "graphicx", "xcolor", "hyperref", "cleveref", "url", "xurl",
    "booktabs", "tabularx", "multirow", "longtable", "array", "colortbl",
    "enumitem", "fancyhdr", "titlesec", "microtype", "lmodern", "cm-super",
    "babel", "csquotes", "caption", "subcaption", "float", "wrapfig",
    "setspace", "parskip", "listings", "tcolorbox", "pgf", "pgfplots",
    "siunitx", "mhchem", "chemfig", "algorithm2e", "algorithms", "algorithmicx",
    "biblatex", "biber", "natbib", "ulem", "cancel", "physics", "braket",
    "todonotes", "pdfpages", "epstopdf-pkg", "etoolbox", "environ",
    "adjustbox", "rotating", "pdflscape", "appendix", "tocbibind",
    "glossaries", "imakeidx", "beamer", "ieeetran", "acmart", "revtex", "minted"
)

# 3. Install Overleaf/Prism core CTAN packages into DiskLeaf's bundled TinyTeX ($TexDir)
$BundledTlmgr = @(
    (Join-Path $TexDir "bin\windows\tlmgr.bat"),
    (Join-Path $TexDir "bin\win32\tlmgr.bat")
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if ($BundledTlmgr) {
    Write-Log "Installing Overleaf/Prism core LaTeX packages into bundled TinyTeX ($TexDir)..."
    try {
        & $BundledTlmgr install @CorePackages 2>&1 | Out-Null
        Write-Log "Bundled TinyTeX core LaTeX package installation completed."
    } catch {
        Write-Log "Warning: Bundled TinyTeX tlmgr finished with errors: $($_.Exception.Message)"
    }
} else {
    Write-Log "Bundled TinyTeX tlmgr not found; skipping local package sync."
}

Write-Log "DiskLeaf LaTeX setup finished."
exit 0
