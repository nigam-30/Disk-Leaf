export type DiagnosticSeverity = "error" | "warning";

export interface LatexDiagnostic {
  id: string;
  file: string;
  line: number;
  severity: DiagnosticSeverity;
  message: string;
}

function normalizeRelFile(rawFile: string, rootPath: string, fallbackFile: string): string {
  let clean = rawFile.trim().replace(/\\/g, "/");
  const normRoot = rootPath.replace(/\\/g, "/").replace(/\/+$/, "");

  if (normRoot && clean.toLowerCase().startsWith(normRoot.toLowerCase() + "/")) {
    clean = clean.slice(normRoot.length + 1);
  }
  if (clean.startsWith("./")) {
    clean = clean.slice(2);
  }
  return clean || fallbackFile;
}

export function parseLatexLog(
  logContent: string,
  rootPath: string,
  entryFile: string
): LatexDiagnostic[] {
  if (!logContent) return [];

  const lines = logContent.split(/\r?\n/);
  const diagnostics: LatexDiagnostic[] = [];
  const seen = new Set<string>();

  const pushDiag = (
    file: string,
    line: number,
    severity: DiagnosticSeverity,
    message: string
  ) => {
    const cleanFile = normalizeRelFile(file, rootPath, entryFile);
    const cleanMsg = message.trim();
    if (!cleanMsg) return;
    const key = `${severity}:${cleanFile}:${line}:${cleanMsg}`;
    if (seen.has(key)) return;
    seen.add(key);
    diagnostics.push({
      id: `${diagnostics.length}-${line}`,
      file: cleanFile,
      line: Math.max(1, line),
      severity,
      message: cleanMsg,
    });
  };

  // Matches -file-line-error format: ./main.tex:14: Undefined control sequence.
  // Also handles Tectonic's optional "error: " / "warning: " / "note: " prefix.
  const fileLineErrorRe =
    /^(?:(?:error|warning|note):\s+)?(.+?\.(?:tex|sty|cls|bib)):(\d+):\s*(.+)$/i;
  // Matches LaTeX/Package warnings with line numbers
  const warningLineRe =
    /^(?:LaTeX|Package\s+\S+|Class\s+\S+)\s+Warning:\s*(.+?)\s+on input line\s+(\d+)/i;
  const warningStartRe = /^(?:LaTeX|Package\s+\S+|Class\s+\S+)\s+Warning:\s*(.+)$/i;
  const continuationLineRe = /\bon input line\s+(\d+)/i;
  // Matches Overfull/Underfull box warnings
  const boxWarningRe =
    /^((?:Overfull|Underfull)\s+\\[hv]box\s+.+?)\s+at lines?\s+(\d+)/i;

  const fileStack: string[] = [entryFile];
  const currentFile = () => fileStack[fileStack.length - 1] || entryFile;

  const updateFileStack = (rawLine: string) => {
    // Track TeX log open/close file parentheses: (./chapters/sec1.tex ... )
    const tokenRe = /\(([^()\r\n]+?\.(?:tex|sty|cls|bib))|\)/gi;
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(rawLine)) !== null) {
      if (m[1]) {
        const norm = normalizeRelFile(m[1], rootPath, entryFile);
        if (!norm.includes("texmf") && !norm.includes("Program Files")) {
          fileStack.push(norm);
        }
      } else if (m[0] === ")" && fileStack.length > 1) {
        fileStack.pop();
      }
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    const flMatch = line.match(fileLineErrorRe);
    if (flMatch) {
      const [, file, lineStr, msg] = flMatch;
      pushDiag(file, Number(lineStr), "error", msg);
      continue;
    }

    if (line.startsWith("! ")) {
      const msg = line.slice(2).trim();
      let foundLine = 1;
      for (let j = i + 1; j < Math.min(i + 8, lines.length); j++) {
        const lMatch = lines[j].match(/^l\.(\d+)\s*(.*)$/);
        if (lMatch) {
          foundLine = Number(lMatch[1]);
          break;
        }
      }
      pushDiag(currentFile(), foundLine, "error", msg);
      continue;
    }

    const warnMatch = line.match(warningLineRe);
    if (warnMatch) {
      pushDiag(currentFile(), Number(warnMatch[2]), "warning", warnMatch[1]);
      continue;
    }

    const warnStartMatch = line.match(warningStartRe);
    if (warnStartMatch) {
      let combined = warnStartMatch[1].trim();
      let foundLine: number | null = null;
      for (let j = i + 1; j < Math.min(i + 5, lines.length); j++) {
        const cont = lines[j].trim();
        if (!cont) break;
        const cleaned = cont.replace(/^\([^)]+\)\s*/, "");
        const lineMatch = cleaned.match(continuationLineRe);
        if (lineMatch) {
          foundLine = Number(lineMatch[1]);
          const beforeLine = cleaned.replace(/\s*on input line\s+\d+\.?/i, "").trim();
          if (beforeLine) combined = `${combined} ${beforeLine}`.trim();
          i = j;
          break;
        }
        if (cont.startsWith("(")) {
          combined = `${combined} ${cleaned}`.trim();
        } else {
          break;
        }
      }
      if (foundLine !== null) {
        pushDiag(currentFile(), foundLine, "warning", combined);
        continue;
      }
    }

    const boxMatch = line.match(boxWarningRe);
    if (boxMatch) {
      pushDiag(currentFile(), Number(boxMatch[2]), "warning", boxMatch[1]);
      continue;
    }

    updateFileStack(line);
  }

  return diagnostics;
}

export interface MissingPackageSuggestion {
  packageName: string;
  usePackageLine: string;
  reason: string;
}

interface PackageRule {
  packageName: string;
  usePackageLine: string;
  reason: string;
  trigger: RegExp;
  installedCheck: RegExp;
}

const PACKAGE_RULES: PackageRule[] = [
  {
    packageName: "mhchem",
    usePackageLine: "\\usepackage[version=4]{mhchem}",
    reason: "Detected \\ce{...} chemistry notation",
    trigger: /\\ce\{/,
    installedCheck: /\\usepackage(?:\[[^\]]*\])?\{[^}]*\bmhchem\b[^}]*\}/,
  },
  {
    packageName: "siunitx",
    usePackageLine: "\\usepackage{siunitx}",
    reason: "Detected \\qty{...} or \\SI{...} units",
    trigger: /\\(?:qty|SI|unit)\{/,
    installedCheck: /\\usepackage(?:\[[^\]]*\])?\{[^}]*\bsiunitx\b[^}]*\}/,
  },
  {
    packageName: "braket",
    usePackageLine: "\\usepackage{braket}",
    reason: "Detected \\bra / \\ket / \\braket macros",
    trigger: /\\(?:bra|ket|braket)\{/,
    installedCheck: /\\usepackage(?:\[[^\]]*\])?\{[^}]*\b(?:braket|physics)\b[^}]*\}/,
  },
  {
    packageName: "physics",
    usePackageLine: "\\usepackage{physics}",
    reason: "Detected \\dv / \\pdv derivative macros",
    trigger: /\\(?:dv|pdv)\{/,
    installedCheck: /\\usepackage(?:\[[^\]]*\])?\{[^}]*\bphysics\b[^}]*\}/,
  },
  {
    packageName: "amsmath",
    usePackageLine: "\\usepackage{amsmath}",
    reason: "Detected align / cases / frac math environments",
    trigger: /\\begin\{(?:align|align\*|gather|cases)\}|\\text\{/,
    installedCheck: /\\usepackage(?:\[[^\]]*\])?\{[^}]*\bamsmath\b[^}]*\}/,
  },
];

function stripTexComments(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/(^|[^\\])(\\\\)*%.*$/, "$1$2"))
    .join("\n");
}

export function detectMissingPackages(texContent: string): MissingPackageSuggestion[] {
  const active = stripTexComments(texContent);
  if (!active || !active.includes("\\documentclass")) {
    return [];
  }
  const missing: MissingPackageSuggestion[] = [];
  for (const rule of PACKAGE_RULES) {
    if (rule.trigger.test(active) && !rule.installedCheck.test(active)) {
      missing.push({
        packageName: rule.packageName,
        usePackageLine: rule.usePackageLine,
        reason: rule.reason,
      });
    }
  }
  return missing;
}

export function insertPackageInPreamble(
  texContent: string,
  usePackageLine: string
): string {
  if (texContent.includes(usePackageLine)) return texContent;

  const lines = texContent.split(/\r?\n/);
  let insertIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/\\usepackage/.test(lines[i])) {
      insertIdx = i + 1;
    } else if (/\\begin\{document\}/.test(lines[i])) {
      if (insertIdx === -1) insertIdx = i;
      break;
    } else if (/\\documentclass/.test(lines[i]) && insertIdx === -1) {
      insertIdx = i + 1;
    }
  }

  if (insertIdx === -1) {
    return `${usePackageLine}\n${texContent}`;
  }

  lines.splice(insertIdx, 0, usePackageLine);
  return lines.join("\n");
}

export interface ExtractedMath {
  latex: string;
  displayMode: boolean;
}

export function extractMathAtCursor(
  doc: string,
  offset: number
): ExtractedMath | null {
  if (!doc) return null;

  // Scan a bounded window around the cursor so large documents stay fast on every keystroke
  const WINDOW_RADIUS = 4000;
  const winStart = Math.max(0, offset - WINDOW_RADIUS);
  const winEnd = Math.min(doc.length, offset + WINDOW_RADIUS);
  const slice = doc.slice(winStart, winEnd);
  const localOffset = offset - winStart;

  const patterns: Array<{ re: RegExp; displayMode: boolean }> = [
    { re: /\$\$([\s\S]+?)\$\$/g, displayMode: true },
    { re: /\\\[([\s\S]+?)\\\]/g, displayMode: true },
    {
      re: /\\begin\{(?:equation\*?|align\*?|gather\*?)\}([\s\S]+?)\\end\{(?:equation\*?|align\*?|gather\*?)\}/g,
      displayMode: true,
    },
    { re: /(?<!\\)(?<!\$)\$(?!\$)([^\n$]+?)(?<!\\)\$(?!\$)/g, displayMode: false },
  ];

  for (const { re, displayMode } of patterns) {
    re.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = re.exec(slice)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      if (localOffset >= start && localOffset <= end) {
        return {
          latex: match[1].trim(),
          displayMode,
        };
      }
    }
  }

  // Fallback: check if cursor is inside \ce{...} outside explicit math delimiters
  const ceRe = /\\ce\{([^{}]+(?:\{[^{}]*\}[^{}]*)*)\}/g;
  let ceMatch: RegExpExecArray | null;
  while ((ceMatch = ceRe.exec(slice)) !== null) {
    const start = ceMatch.index;
    const end = start + ceMatch[0].length;
    if (localOffset >= start && localOffset <= end) {
      return {
        latex: ceMatch[0],
        displayMode: false,
      };
    }
  }

  return null;
}

export interface PreflightIssue {
  id: string;
  kind: "unresolved-ref" | "unresolved-cite" | "missing-image" | "overfull-hbox";
  file: string;
  line: number;
  message: string;
}

export function runPreflightCheck(
  textFiles: Record<string, string>,
  allWorkspacePaths: string[],
  rawLog: string,
  entryFile: string
): PreflightIssue[] {
  const issues: PreflightIssue[] = [];
  const labels = new Set<string>();
  const bibKeys = new Set<string>();
  const pathSet = new Set(allWorkspacePaths.map((p) => p.toLowerCase()));

  // 1. Collect all \label{...}, \bibitem{...}, and @type{key, across project
  for (const [relPath, content] of Object.entries(textFiles)) {
    const lower = relPath.toLowerCase();
    if (lower.endsWith(".bib")) {
      const bibRe = /@\w+\s*\{\s*([^,\s]+)\s*,/g;
      let m: RegExpExecArray | null;
      while ((m = bibRe.exec(content)) !== null) {
        bibKeys.add(m[1].trim());
      }
    } else if (lower.endsWith(".tex")) {
      const uncommented = stripTexComments(content);
      const labelRe = /\\label\{([^}]+)\}/g;
      let m: RegExpExecArray | null;
      while ((m = labelRe.exec(uncommented)) !== null) {
        labels.add(m[1].trim());
      }
      const bibItemRe = /\\bibitem(?:\[[^\]]*\])?\{([^}]+)\}/g;
      while ((m = bibItemRe.exec(uncommented)) !== null) {
        bibKeys.add(m[1].trim());
      }
    }
  }

  // 2. Scan .tex files for unresolved \ref, \cite, and missing \includegraphics
  for (const [relPath, content] of Object.entries(textFiles)) {
    if (!relPath.toLowerCase().endsWith(".tex")) continue;
    const lines = content.split(/\r?\n/);
    const fileDir = relPath.includes("/")
      ? relPath.slice(0, relPath.lastIndexOf("/"))
      : "";

    for (let i = 0; i < lines.length; i++) {
      const lineText = lines[i].replace(/(^|[^\\])(\\\\)*%.*$/, "$1$2");
      if (!lineText.trim()) continue;
      const lineNum = i + 1;

      const refRe = /\\(?:eq|auto|page|c)?ref\{([^}]+)\}/g;
      let m: RegExpExecArray | null;
      while ((m = refRe.exec(lineText)) !== null) {
        const keys = m[1]
          .split(",")
          .map((k) => k.trim())
          .filter(Boolean);
        for (const key of keys) {
          if (!labels.has(key)) {
            issues.push({
              id: `ref-${relPath}-${lineNum}-${key}`,
              kind: "unresolved-ref",
              file: relPath,
              line: lineNum,
              message: `Unresolved reference \\ref{${key}}`,
            });
          }
        }
      }

      const citeRe = /\\cite(?:p|t|alp|author|year)?\*?(?:\[[^\]]*\])*\{([^}]+)\}/g;
      while ((m = citeRe.exec(lineText)) !== null) {
        const keys = m[1]
          .split(",")
          .map((k) => k.trim())
          .filter(Boolean);
        for (const key of keys) {
          if (!bibKeys.has(key)) {
            issues.push({
              id: `cite-${relPath}-${lineNum}-${key}`,
              kind: "unresolved-cite",
              file: relPath,
              line: lineNum,
              message: `Unresolved citation \\cite{${key}}`,
            });
          }
        }
      }

      const imgRe = /\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/g;
      while ((m = imgRe.exec(lineText)) !== null) {
        const rawImg = m[1].trim().replace(/\\/g, "/").replace(/^\.\//, "");
        const lowerImg = rawImg.toLowerCase();
        const bases = fileDir ? [lowerImg, `${fileDir.toLowerCase()}/${lowerImg}`] : [lowerImg];
        const candidates = bases.flatMap((base) => [
          base,
          `${base}.png`,
          `${base}.jpg`,
          `${base}.jpeg`,
          `${base}.pdf`,
          `${base}.eps`,
        ]);
        if (!candidates.some((c) => pathSet.has(c))) {
          issues.push({
            id: `img-${relPath}-${lineNum}-${rawImg}`,
            kind: "missing-image",
            file: relPath,
            line: lineNum,
            message: `Missing image file: ${rawImg}`,
          });
        }
      }
    }
  }

  // 3. Extract Overfull \hbox warnings from rawLog
  if (rawLog) {
    const logLines = rawLog.split(/\r?\n/);
    const hboxRe = /^(Overfull\s+\\hbox\s+.+?)\s+at lines?\s+(\d+)/i;
    for (let i = 0; i < logLines.length; i++) {
      const match = logLines[i].match(hboxRe);
      if (match) {
        issues.push({
          id: `hbox-${i}-${match[2]}`,
          kind: "overfull-hbox",
          file: entryFile,
          line: Math.max(1, Number(match[2])),
          message: match[1],
        });
      }
    }
  }

  return issues;
}
