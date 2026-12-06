import { useState } from "react";
import { FileText, ShieldCheck, X } from "lucide-react";

interface LegalModalProps {
  open: boolean;
  requireAcceptance?: boolean;
  onAccept?: () => void;
  onClose: () => void;
}

export function LegalModal({
  open,
  requireAcceptance = false,
  onAccept,
  onClose,
}: LegalModalProps) {
  const [tab, setTab] = useState<"privacy" | "agreement">("privacy");

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      onClick={requireAcceptance ? undefined : onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Privacy Policy and User Agreement"
    >
      <div
        className="modal-card"
        style={{ maxWidth: "560px", maxHeight: "86vh", display: "flex", flexDirection: "column" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title">
            {tab === "privacy" ? <ShieldCheck size={16} /> : <FileText size={16} />}
            <span>Privacy Policy &amp; User Agreement</span>
          </div>
          {!requireAcceptance && (
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              aria-label="Close"
              style={{ minWidth: "40px", minHeight: "40px" }}
            >
              <X size={16} />
            </button>
          )}
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: "6px",
            padding: "10px 16px 0",
          }}
        >
          <button
            type="button"
            className={`btn ${tab === "privacy" ? "btn-primary" : "btn-secondary"}`}
            style={{ minHeight: "44px", justifyContent: "center" }}
            onClick={() => setTab("privacy")}
          >
            Privacy Policy
          </button>
          <button
            type="button"
            className={`btn ${tab === "agreement" ? "btn-primary" : "btn-secondary"}`}
            style={{ minHeight: "44px", justifyContent: "center" }}
            onClick={() => setTab("agreement")}
          >
            User Agreement
          </button>
        </div>

        <div
          className="modal-body"
          style={{
            overflowY: "auto",
            fontSize: "13px",
            lineHeight: 1.6,
            color: "#c9d1d9",
          }}
        >
          {tab === "privacy" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <p style={{ margin: 0 }}>
                <strong>Effective Date:</strong> 2026 • <strong>DiskLeaf</strong> is a
                local-first, server-independent LaTeX studio.
              </p>
              <p style={{ margin: 0 }}>
                <strong>1. Zero Data Collection:</strong> DiskLeaf does not collect, track,
                sell, or transmit your personal information, analytics, crash logs, or
                LaTeX documents to any external server.
              </p>
              <p style={{ margin: 0 }}>
                <strong>2. Local Storage &amp; Permissions:</strong> Your `.tex`, `.bib`,
                images, local `.diskleaf/snapshots/` backups, and `.build/` outputs stay
                strictly on your device. On Android, Files &amp; Media / Storage
                permissions are used exclusively to open, edit, and export folders you
                explicitly choose.
              </p>
              <p style={{ margin: 0 }}>
                <strong>3. Network Requests:</strong> On Windows desktop, optional
                one-click Tectonic installation downloads the official binary from GitHub
                Releases when you request it. Offline editing and KaTeX preview require
                no internet connection.
              </p>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <p style={{ margin: 0 }}>
                <strong>1. License (MIT):</strong> DiskLeaf is licensed under the MIT
                License (Copyright © 2026 Nigam Mehta). You may use, copy, modify, and
                distribute the software subject to the MIT License terms.
              </p>
              <p style={{ margin: 0 }}>
                <strong>2. Platform Capabilities:</strong> On Windows desktop, DiskLeaf
                compiles PDFs using your local `pdflatex`, `xelatex`, `lualatex`, or
                `tectonic` toolchain. On Android, desktop TeX binaries are not bundled
                inside the APK; DiskLeaf provides offline `.tex`/`.bib` editing,
                KaTeX math &amp; document preview, preflight checks, local snapshots,
                and ZIP export.
              </p>
              <p style={{ margin: 0 }}>
                <strong>3. Your Content &amp; Backups:</strong> You retain full ownership
                of all documents you create. DiskLeaf is provided &ldquo;AS IS&rdquo;
                without warranty of any kind; always keep backups of critical work.
              </p>
            </div>
          )}
        </div>

        <div style={{ padding: "0 16px 16px", display: "flex", gap: "8px" }}>
          {requireAcceptance ? (
            <button
              type="button"
              className="btn btn-primary modal-submit"
              style={{ minHeight: "48px", flex: 1, justifyContent: "center" }}
              onClick={onAccept}
            >
              I Agree &amp; Continue
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary modal-submit"
              style={{ minHeight: "48px", flex: 1, justifyContent: "center" }}
              onClick={onClose}
            >
              Close
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
