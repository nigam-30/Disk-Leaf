import {
  BusyTexRunner,
  LuaLatex,
  PdfLatex,
  XeLatex,
  type CompileResult as BusyTexCompileResult,
  type FileInput,
} from "texlyre-busytex";
import {
  readFileBytes,
  readFileText,
  writeFileBytes,
  writeFileText,
  type CompileResult,
  type WorkspaceEntry,
} from "./tauriApi";

const TEXT_EXTENSIONS = new Set([
  ".tex",
  ".bib",
  ".cls",
  ".sty",
  ".bst",
  ".txt",
  ".md",
  ".csv",
  ".tsv",
  ".json",
  ".cfg",
  ".def",
  ".clo",
  ".fd",
]);

const SKIP_DIRS = new Set([".build", ".git", ".diskleaf", "node_modules"]);

let runnerInstance: BusyTexRunner | null = null;
let initPromise: Promise<BusyTexRunner> | null = null;

function isTextFile(path: string): boolean {
  const dot = path.lastIndexOf(".");
  if (dot < 0) return false;
  return TEXT_EXTENSIONS.has(path.slice(dot).toLowerCase());
}

function collectProjectFilePaths(entries: WorkspaceEntry[]): string[] {
  const paths: string[] = [];
  for (const entry of entries) {
    if (entry.isDir) {
      if (SKIP_DIRS.has(entry.name)) continue;
      if (entry.children) {
        paths.push(...collectProjectFilePaths(entry.children));
      }
    } else {
      paths.push(entry.relPath.replace(/\\/g, "/"));
    }
  }
  return paths;
}

async function getOrInitRunner(
  onStatus?: (msg: string) => void
): Promise<BusyTexRunner> {
  if (runnerInstance?.isInitialized()) {
    return runnerInstance;
  }
  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    onStatus?.("Initializing on-device TeX engine (WASM)...");
    const runner = new BusyTexRunner({
      busytexBasePath: "/core/busytex",
      engineMode: "combined",
      preloadDataPackages: ["/core/busytex/texlive-basic.js"],
      initRetries: 1,
      onDownloadProgress: (p) => {
        if (p.percent > 0 && p.percent < 100) {
          onStatus?.(`Loading TeX Live runtime (${p.percent}%)...`);
        }
      },
    });
    await runner.initialize(true);
    runnerInstance = runner;
    return runner;
  })();

  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    runnerInstance = null;
    throw err;
  }
}

export function cancelWasmCompile(): void {
  if (runnerInstance) {
    runnerInstance.terminate();
    runnerInstance = null;
  }
  initPromise = null;
}

export async function compileWithWasm(params: {
  rootPath: string;
  entryFile: string;
  engine: string;
  files: WorkspaceEntry[];
  buildDir?: string;
  onStatus?: (msg: string) => void;
}): Promise<CompileResult> {
  const {
    rootPath,
    entryFile,
    engine,
    files,
    buildDir = ".build",
    onStatus,
  } = params;
  const startedAt = performance.now();
  const normalizedEntry = entryFile.replace(/\\/g, "/");

  const runner = await getOrInitRunner(onStatus);
  onStatus?.(`Loading project files for ${normalizedEntry}...`);

  const allPaths = collectProjectFilePaths(files);
  let mainInput = "";
  const additionalFiles: FileInput[] = [];
  let hasBib = false;

  for (const relPath of allPaths) {
    if (relPath.toLowerCase().endsWith(".bib")) {
      hasBib = true;
    }
    if (relPath === normalizedEntry) {
      mainInput = await readFileText(rootPath, relPath);
      continue;
    }
    try {
      if (isTextFile(relPath)) {
        const content = await readFileText(rootPath, relPath);
        additionalFiles.push({ path: relPath, content });
      } else {
        const content = await readFileBytes(rootPath, relPath);
        additionalFiles.push({ path: relPath, content });
      }
    } catch {
      // Skip unreadable or oversized assets rather than aborting the whole build
    }
  }

  if (!mainInput) {
    mainInput = await readFileText(rootPath, normalizedEntry);
  }

  onStatus?.(`Compiling ${normalizedEntry} on-device (${engine})...`);

  const tool =
    engine === "xelatex"
      ? new XeLatex(runner)
      : engine === "lualatex"
      ? new LuaLatex(runner)
      : new PdfLatex(runner);

  const wasmResult: BusyTexCompileResult = await tool.compile({
    input: mainInput,
    mainTexPath: normalizedEntry,
    bibtex: hasBib,
    rerun: true,
    verbose: "info",
    additionalFiles,
  });

  const baseName =
    normalizedEntry.split("/").pop()?.replace(/\.tex$/i, "") || "main";
  const cleanBuildDir = buildDir.replace(/\\/g, "/").replace(/\/+$/, "");

  const logRelPath = `${cleanBuildDir}/${baseName}.log`;
  const logText =
    wasmResult.log ||
    wasmResult.logs?.map((l) => l.log || l.stdout || l.stderr).join("\n") ||
    "";

  if (logText) {
    await writeFileText(rootPath, logRelPath, logText).catch(() => {});
  }

  let pdfRelPath: string | null = null;
  if (wasmResult.pdf && wasmResult.pdf.byteLength > 0) {
    pdfRelPath = `${cleanBuildDir}/${baseName}.pdf`;
    await writeFileBytes(rootPath, pdfRelPath, wasmResult.pdf);
  }

  if (wasmResult.synctex && wasmResult.synctex.byteLength > 0) {
    const synctexRelPath = `${cleanBuildDir}/${baseName}.synctex.gz`;
    await writeFileBytes(rootPath, synctexRelPath, wasmResult.synctex).catch(
      () => {}
    );
  }

  const durationMs = Math.round(performance.now() - startedAt);
  return {
    success: wasmResult.success && pdfRelPath !== null,
    cancelled: false,
    engine,
    entryFile: normalizedEntry,
    pdfRelPath,
    logRelPath: logText ? logRelPath : null,
    logContent: logText,
    exitCode: wasmResult.exitCode,
    durationMs,
  };
}
