import { useMemo } from "react";
import katex from "katex";
import "katex/contrib/mhchem";
import "katex/dist/katex.min.css";
import { extractMathAtCursor } from "../../services/latexDiagnostics";

interface KatexPreviewProps {
  content: string;
  cursorOffset: number;
}

const PHYSICS_MACROS: Record<string, string> = {
  "\\bra": "\\langle #1 |",
  "\\ket": "| #1 \\rangle",
  "\\braket": "\\langle #1 \\rangle",
  "\\dv": "\\frac{d #1}{d #2}",
  "\\pdv": "\\frac{\\partial #1}{\\partial #2}",
  "\\qty": "#1\\,\\text{#2}",
};

export function KatexPreview({ content, cursorOffset }: KatexPreviewProps) {
  const extracted = useMemo(
    () => extractMathAtCursor(content, cursorOffset),
    [content, cursorOffset]
  );

  const rendered = useMemo(() => {
    if (!extracted || !extracted.latex) return null;
    try {
      const html = katex.renderToString(extracted.latex, {
        displayMode: extracted.displayMode,
        throwOnError: false,
        strict: false,
        trust: false,
        macros: PHYSICS_MACROS,
      });
      return { html, error: null };
    } catch (err) {
      return {
        html: "",
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }, [extracted]);

  if (!extracted || !rendered) return null;

  return (
    <div className="katex-card" aria-live="polite">
      <div className="katex-card-header">
        <span>Instant KaTeX Preview</span>
        <span className="katex-mode">
          {extracted.displayMode ? "Display" : "Inline"}
        </span>
      </div>
      {rendered.error ? (
        <div className="katex-error">{rendered.error}</div>
      ) : (
        <div
          className="katex-output"
          dangerouslySetInnerHTML={{ __html: rendered.html }}
        />
      )}
    </div>
  );
}
