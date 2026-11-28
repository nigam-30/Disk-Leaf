# DiskLeaf Post-Install LaTeX Engine & Overleaf/Prism Core Libraries Setup
# Runs during NSIS installation (non-fatal if offline).

$ErrorActionPreference = "Continue"
$ProgressPreference = "SilentlyContinue"

$AppDataDir = Join-Path $env:LOCALAPPDATA "com.diskleaf.app"
$BinDir = Join-Path $AppDataDir "bin"
$LogFile = Join-Path $AppDataDir "latex-setup.log"

New-Item -ItemType Directory -Force -Path $BinDir | Out-Null

function Write-Log {
    param([string]$Message)
    $ts = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    $line = "[$ts] $Message"
    Add-Content -Path $LogFile -Value $line -ErrorAction SilentlyContinue
    Write-Output $line
}

Write-Log "Starting DiskLeaf LaTeX environment setup..."

# 1. Ensure zero-config Tectonic is installed (auto-fetches any CTAN package on demand like Prism/Overleaf)
$TectonicExe = Join-Path $BinDir "tectonic.exe"
$SystemTectonic = Get-Command "tectonic" -ErrorAction SilentlyContinue
if (-not (Test-Path $TectonicExe) -and -not $SystemTectonic) {
    try {
        Write-Log "Downloading Tectonic 0.15.0 (zero-config LaTeX engine)..."
        $TectonicUrl = "https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%400.15.0/tectonic-0.15.0-x86_64-pc-windows-msvc.zip"
        $ZipPath = Join-Path $BinDir "tectonic.zip"
        Invoke-WebRequest -Uri $TectonicUrl -OutFile $ZipPath -TimeoutSec 60
        Expand-Archive -Path $ZipPath -DestinationPath $BinDir -Force
        Remove-Item $ZipPath -Force -ErrorAction SilentlyContinue
        if (Test-Path $TectonicExe) {
            Write-Log "Tectonic installed to $TectonicExe"
        }
    } catch {
        Write-Log "Warning: Could not download Tectonic (offline or blocked): $($_.Exception.Message)"
    }
} else {
    Write-Log "Tectonic already available."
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

# 2. If MiKTeX is installed, enable auto-install and install Overleaf/Prism core packages
$MiktexCandidateDirs = @(
    (Join-Path $env:LOCALAPPDATA "Programs\MiKTeX\miktex\bin\x64"),
    "C:\Program Files\MiKTeX\miktex\bin\x64"
)
$MpmCmd = Get-Command "mpm" -ErrorAction SilentlyContinue
$MpmPath = if ($MpmCmd) { $MpmCmd.Source } else {
    $MiktexCandidateDirs | ForEach-Object { Join-Path $_ "mpm.exe" } | Where-Object { Test-Path $_ } | Select-Object -First 1
}
$InitexmfCmd = Get-Command "initexmf" -ErrorAction SilentlyContinue
$InitexmfPath = if ($InitexmfCmd) { $InitexmfCmd.Source } else {
    $MiktexCandidateDirs | ForEach-Object { Join-Path $_ "initexmf.exe" } | Where-Object { Test-Path $_ } | Select-Object -First 1
}

if ($InitexmfPath) {
    Write-Log "Configuring MiKTeX for automatic on-the-fly package installation..."
    & $InitexmfPath --set-config-value="[MPM]AutoInstall=1" 2>&1 | Out-Null
}

if ($MpmPath) {
    Write-Log "MiKTeX detected at $MpmPath. Installing Overleaf/Prism core LaTeX packages..."
    try {
        & $MpmPath --update-db 2>&1 | Out-Null
        foreach ($pkg in $CorePackages) {
            & $MpmPath --install=$pkg 2>&1 | Out-Null
        }
        Write-Log "MiKTeX core LaTeX package installation completed."
    } catch {
        Write-Log "Warning: MiKTeX package installation encountered an error: $($_.Exception.Message)"
    }
} else {
    # 3. Check for TeX Live (tlmgr)
    $TlmgrCmd = Get-Command "tlmgr" -ErrorAction SilentlyContinue
    $TlmgrPath = if ($TlmgrCmd) { $TlmgrCmd.Source } else {
        @("2026", "2025", "2024", "2023") | ForEach-Object { "C:\texlive\$_\bin\windows\tlmgr.bat" } | Where-Object { Test-Path $_ } | Select-Object -First 1
    }
    if ($TlmgrPath) {
        Write-Log "TeX Live detected at $TlmgrPath. Installing Overleaf/Prism core LaTeX packages..."
        try {
            & $TlmgrPath install @CorePackages 2>&1 | Out-Null
            Write-Log "TeX Live core LaTeX package installation completed."
        } catch {
            Write-Log "Warning: TeX Live package installation encountered an error: $($_.Exception.Message)"
        }
    } else {
        Write-Log "No local MiKTeX or TeX Live installation found. Tectonic will handle packages automatically."
    }
}

Write-Log "DiskLeaf LaTeX setup finished."
exit 0
