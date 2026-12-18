# DiskLeaf — What We Are Building & Why

## 1. What Is DiskLeaf?
**DiskLeaf** is a **local-first, server-independent LaTeX writer and compiler** built as a lightweight native desktop application.

It combines the clean, modern writing experience of cloud LaTeX editors with total ownership of your local filesystem:
- **Any Drive, Any Folder, Any File**: Create or open LaTeX project folders anywhere on your computer (`C:\`, `D:\`, external SSDs, Git repositories), open standalone `.tex` files directly, or import `.zip` project archives.
- **Local Compilation**: Runs native LaTeX engines (`pdflatex`, `xelatex`, `lualatex`, and `tectonic`) directly on your machine—no internet connection or remote compile servers required.
- **Full STEM Equation Power**: Built-in support for **Mathematics**, **Physics**, and **Chemistry** (`amsmath`, `physics`, `siunitx`, `braket`, `mhchem`, `chemfig`, `tikz`) with instant inline KaTeX preview while you type.
- **Clean Workspace & On-Demand Export**: Keeps build artifacts and preview PDFs inside `.build/` and exports `.pdf` or clean `.zip` archives only when you request them.

---

## 2. Why Are We Building It?

### Problems with Existing Tools
1. **Cloud LaTeX Editors (e.g., Overleaf)**:
   - Require constant internet access and store your research/assignments on remote servers.
   - Impose compile timeouts, collaborator limits, or paywalls on larger projects and Git sync.
   - Offer limited control over local disk organization and custom local toolchains.
2. **Traditional Desktop Editors (e.g., TeXstudio, TeXmaker)**:
   - Dated UI/UX with steep setup friction (manually configuring TeX Live/MiKTeX paths and build commands).
   - Clutter project directories with `.aux`, `.log`, `.synctex.gz`, and `.pdf` outputs.
   - Weak instant equation/chemistry previewing while drafting.

### What DiskLeaf Solves
| Pain Point | DiskLeaf Solution |
| :--- | :--- |
| Server downtime & cloud lock-in | 100% local execution; plain `.tex`/`.bib` files on your chosen disk |
| Complex TeX setup | Bundles Tectonic + portable TinyTeX (with core CTAN libraries) inside DiskLeaf's install directory, and also auto-detects MiKTeX/TeX Live |
| Slow equation feedback | Instant `<10ms` KaTeX + `mhchem` preview alongside crisp high-DPI PDF compilation |
| Overleaf migration & clutter | One-click **Import ZIP** / **Open .tex**, `.build/` isolation, and on-demand **Export PDF/ZIP** |

---

## 3. Target Users
- **STEM Students & Researchers**: Writing math proofs, physics lab reports, chemistry papers, and theses offline.
- **Overleaf Migrators**: Importing existing `.zip` projects and `.tex` files to work locally without cloud limits.
- **Privacy-Conscious Authors**: Keeping unpublished manuscripts, exams, and proprietary documents strictly on local storage.
