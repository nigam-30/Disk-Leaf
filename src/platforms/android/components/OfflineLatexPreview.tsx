import { useMemo } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { useWorkspaceStore } from "../../../store/workspaceStore";

function renderKatexHtml(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
    });
  } catch {
    return tex;
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatTextCommands(text: string): string {
  let out = escapeHtml(text);

  // Spacing & punctuation escapes
  out = out.replace(/\\&amp;/g, "&amp;");
  out = out.replace(/\\%/g, "%");
  out = out.replace(/\\\$/g, "$");
  out = out.replace(/\\_/g, "_");
  out = out.replace(/\\#/g, "#");
  out = out.replace(/\\;/g, "&nbsp;");
  out = out.replace(/\\,/g, "&thinsp;");
  out = out.replace(/\\:/g, "&nbsp;");
  out = out.replace(/\\quad/g, "&emsp;");
  out = out.replace(/\\qquad/g, "&emsp;&emsp;");
  out = out.replace(/~/g, "&nbsp;");
  out = out.replace(/---/g, "&mdash;");
  out = out.replace(/--/g, "&ndash;");

  // Strip layout hints like [2pt], \noindent, \vspace{...}, \hspace{...}
  out = out.replace(/\\noindent\b/g, "");
  out = out.replace(/\\vspace\*?\{[^}]*\}/g, "");
  out = out.replace(/\\hspace\*?\{[^}]*\}/g, " ");
  out = out.replace(/\\\[[^\]]*\]/g, "<br/>");
  out = out.replace(/\\\\(?:\[[^\]]*\])?/g, "<br/>");

  // Links: \href{url}{label} and \url{url}
  out = out.replace(
    /\\href\{([^}]*)\}\{([^}]*)\}/g,
    '<a class="zen-doc-link" href="$1" target="_blank" rel="noopener noreferrer">$2</a>'
  );
  out = out.replace(
    /\\url\{([^}]*)\}/g,
    '<a class="zen-doc-link" href="$1" target="_blank" rel="noopener noreferrer">$1</a>'
  );

  // Font sizes & emphasis
  out = out.replace(/\{\\(?:LARGE|Large|huge|Huge)\s+([^}]*)\}/g, '<span class="zen-doc-large">$1</span>');
  out = out.replace(/\{\\(?:small|footnotesize|scriptsize)\s+([^}]*)\}/g, '<span class="zen-doc-small">$1</span>');
  out = out.replace(/\\(?:LARGE|Large|large|small|normalsize)\b/g, "");
  out = out.replace(/\\textbf\{([^}]*)\}/g, "<strong>$1</strong>");
  out = out.replace(/\\textit\{([^}]*)\}/g, "<em>$1</em>");
  out = out.replace(/\\emph\{([^}]*)\}/g, "<em>$1</em>");
  out = out.replace(/\\underline\{([^}]*)\}/g, "<u>$1</u>");
  out = out.replace(/\\texttt\{([^}]*)\}/g, "<code>$1</code>");
  out = out.replace(/\\textsc\{([^}]*)\}/g, '<span style="font-variant:small-caps">$1</span>');

  // \hfill: split left and right on the same line
  if (out.includes("\\hfill")) {
    out = out
      .split("<br/>")
      .map((line) => {
        if (!line.includes("\\hfill")) return line;
        const [left, ...rest] = line.split("\\hfill");
        return `<span class="zen-doc-hfill"><span>${left.trim()}</span><span class="zen-doc-hfill-right">${rest.join(" ").trim()}</span></span>`;
      })
      .join("<br/>");
  }

  return out;
}

function formatInlineLatex(text: string): string {
  const parts: string[] = [];
  const mathRegex = /(\$[^$\n]+?\$|\\\([\s\S]+?\\\))/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = mathRegex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      parts.push(formatTextCommands(text.slice(lastIdx, match.index)));
    }
    const raw = match[0];
    const inner = raw.startsWith("$") ? raw.slice(1, -1) : raw.slice(2, -2);
    parts.push(renderKatexHtml(inner, false));
    lastIdx = match.index + raw.length;
  }
  if (lastIdx < text.length) {
    parts.push(formatTextCommands(text.slice(lastIdx)));
  }
  return parts.join("");
}

function renderTextBlock(block: string): string {
  const trimmed = block.trim();
  if (!trimmed) return "";

  // \begin{center} ... \end{center}
  if (trimmed.startsWith("\\begin{center}") && trimmed.endsWith("\\end{center}")) {
    const inner = trimmed
      .slice("\\begin{center}".length, -("\\end{center}".length))
      .trim();
    return `<div class="zen-doc-center">${formatInlineLatex(inner)}</div>`;
  }

  // \begin{itemize} / \begin{enumerate}
  const listMatch = trimmed.match(
    /^\\begin\{(itemize|enumerate)\}(?:\[[^\]]*\])?([\s\S]*?)\\end\{\1\}$/
  );
  if (listMatch) {
    const tag = listMatch[1] === "enumerate" ? "ol" : "ul";
    const items = listMatch[2]
      .split(/\\item\b/)
      .map((i) => i.trim())
      .filter(Boolean)
      .map((i) => `<li>${formatInlineLatex(i)}</li>`)
      .join("");
    return `<${tag} class="zen-doc-list">${items}</${tag}>`;
  }

  const secMatch = trimmed.match(/^\\section\*?\{([^}]*)\}/);
  if (secMatch) {
    const rest = trimmed.slice(secMatch[0].length).trim();
    return (
      `<h2 class="zen-doc-h2">${formatInlineLatex(secMatch[1])}</h2>` +
      (rest ? renderTextBlock(rest) : "")
    );
  }

  const subMatch = trimmed.match(/^\\subsection\*?\{([^}]*)\}/);
  if (subMatch) {
    const rest = trimmed.slice(subMatch[0].length).trim();
    return (
      `<h3 class="zen-doc-h3">${formatInlineLatex(subMatch[1])}</h3>` +
      (rest ? renderTextBlock(rest) : "")
    );
  }

  if (trimmed === "\\hrule" || trimmed === "\\midrule" || trimmed === "\\hline") {
    return `<hr class="zen-doc-hr" />`;
  }

  return `<p>${formatInlineLatex(trimmed)}</p>`;
}

export function OfflineLatexPreview() {
  const { tabs, activeTabPath } = useWorkspaceStore();
  const activeTab = tabs.find((t) => t.relPath === activeTabPath) ?? tabs[0];

  const renderedHtml = useMemo(() => {
    if (!activeTab) return "";
    let src = activeTab.content;

    // Strip comments (not escaped \%)
    src = src.replace(/(^|[^\\])%.*$/gm, "$1");

    const titleMatch = src.match(/\\title\{([^}]*)\}/);
    const authorMatch = src.match(/\\author\{([^}]*)\}/);

    const bodyStart = src.indexOf("\\begin{document}");
    const bodyEnd = src.indexOf("\\end{document}");
    if (bodyStart !== -1) {
      src = src.slice(
        bodyStart + "\\begin{document}".length,
        bodyEnd !== -1 ? bodyEnd : undefined
      );
    }

    src = src.replace(/\\maketitle/g, "");

    const blocks: string[] = [];
    if (titleMatch) {
      blocks.push(`<h1 class="zen-doc-title">${formatInlineLatex(titleMatch[1])}</h1>`);
    }
    if (authorMatch) {
      blocks.push(`<div class="zen-doc-author">${formatInlineLatex(authorMatch[1])}</div>`);
    }

    // Tokenize display math + structured environments (\begin{center}, \begin{itemize}, \begin{enumerate})
    const envOrMathRegex =
      /(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\begin\{(?:equation\*?|align\*?|gather\*?|center|itemize|enumerate)\}[\s\S]*?\\end\{(?:equation\*?|align\*?|gather\*?|center|itemize|enumerate)\})/g;

    const segments = src.split(envOrMathRegex);
    for (const seg of segments) {
      const trimmed = seg.trim();
      if (!trimmed) continue;

      if (
        trimmed.startsWith("$$") ||
        trimmed.startsWith("\\[") ||
        trimmed.startsWith("\\begin{equation") ||
        trimmed.startsWith("\\begin{align") ||
        trimmed.startsWith("\\begin{gather")
      ) {
        let math = trimmed;
        if (math.startsWith("$$")) math = math.slice(2, -2);
        else if (math.startsWith("\\[")) math = math.slice(2, -2);
        else {
          math = math.replace(/^\\begin\{[^}]+\}/, "").replace(/\\end\{[^}]+\}$/, "");
        }
        blocks.push(`<div class="zen-doc-math">${renderKatexHtml(math, true)}</div>`);
      } else if (
        trimmed.startsWith("\\begin{center}") ||
        trimmed.startsWith("\\begin{itemize}") ||
        trimmed.startsWith("\\begin{enumerate}")
      ) {
        blocks.push(renderTextBlock(trimmed));
      } else {
        const paras = trimmed.split(/\n{2,}/);
        for (const para of paras) {
          const html = renderTextBlock(para);
          if (html) blocks.push(html);
        }
      }
    }

    return blocks.join("\n");
  }, [activeTab]);

  if (!activeTab) {
    return (
      <div className="zen-offline-empty">
        Open a <code>.tex</code> file to see the offline KaTeX document preview.
      </div>
    );
  }

  return (
    <div className="zen-offline-preview-wrap">
      <div className="zen-offline-paper">
        <div className="zen-offline-badge">
          Offline KaTeX Preview • {activeTab.relPath}
        </div>
        <div
          className="zen-offline-content"
          dangerouslySetInnerHTML={{ __html: renderedHtml }}
        />
      </div>
    </div>
  );
}
