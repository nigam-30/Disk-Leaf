import { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Maximize2,
  Moon,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useWorkspaceStore } from "../../store/workspaceStore";
import { useResponsiveLayout } from "../../hooks/useResponsiveLayout";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export function PdfViewer() {
  const {
    pdfBytes,
    pdfRelPath,
    pdfRevision,
    pdfSyncHighlight,
    compiling,
    inverseSyncAtPdf,
  } = useWorkspaceStore();
  const { isAndroid } = useResponsiveLayout();

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pagesHostRef = useRef<HTMLDivElement | null>(null);
  const userScaledRef = useRef(false);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);

  const [pdfDocVersion, setPdfDocVersion] = useState(0);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [scale, setScale] = useState(1.0);
  const [pageNaturalWidth, setPageNaturalWidth] = useState(612);
  const [darkInvert, setDarkInvert] = useState(false);
  const [synctexMode, setSynctexMode] = useState(false);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  // Android System WebView cannot render application/pdf inside <iframe>,
  // so automatically use the PDF.js canvas renderer on Android.
  const useCanvasRenderer = synctexMode || isAndroid;

  // Create native Blob URL for crisp vector PDF rendering in WebView2
  useEffect(() => {
    if (useCanvasRenderer || !pdfBytes || pdfBytes.byteLength === 0) {
      setPdfBlobUrl(null);
      return;
    }
    const blob = new Blob([pdfBytes as Uint8Array<ArrayBuffer>], {
      type: "application/pdf",
    });
    const url = URL.createObjectURL(blob);
    setPdfBlobUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [pdfBytes, pdfRevision, useCanvasRenderer]);

  // Load and parse PDF document only when pdfBytes / pdfRevision changes (not on zoom)
  useEffect(() => {
    if (!useCanvasRenderer) {
      if (pdfDocRef.current) {
        void pdfDocRef.current.cleanup();
        pdfDocRef.current = null;
      }
      return;
    }

    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;

    async function loadDocument() {
      setRenderError(null);
      if (!pdfBytes || pdfBytes.byteLength === 0) {
        if (pdfDocRef.current) {
          void pdfDocRef.current.cleanup();
          pdfDocRef.current = null;
        }
        if (pagesHostRef.current) pagesHostRef.current.innerHTML = "";
        setNumPages(0);
        setCurrentPage(1);
        setPdfDocVersion((v) => v + 1);
        return;
      }

      try {
        const copy = new Uint8Array(pdfBytes);
        loadingTask = pdfjsLib.getDocument({ data: copy });
        const pdfDoc = await loadingTask.promise;
        if (cancelled) {
          void pdfDoc.cleanup();
          return;
        }
        if (pdfDocRef.current && pdfDocRef.current !== pdfDoc) {
          void pdfDocRef.current.cleanup();
        }
        pdfDocRef.current = pdfDoc;
        setNumPages(pdfDoc.numPages);
        setCurrentPage((prev) => Math.min(Math.max(1, prev), pdfDoc.numPages));

        const firstPage = await pdfDoc.getPage(1);
        if (cancelled) return;
        const baseVp = firstPage.getViewport({ scale: 1 });
        setPageNaturalWidth(baseVp.width);

        // Auto-fit PDF width on narrow/mobile screens before manual zoom
        const hostWidth = scrollRef.current?.clientWidth ?? 0;
        if (!userScaledRef.current && hostWidth > 0 && hostWidth < baseVp.width + 32) {
          const fitScale = Math.min(
            2.5,
            Math.max(0.4, Number(((hostWidth - 32) / baseVp.width).toFixed(2)))
          );
          setScale(fitScale);
        }

        setPdfDocVersion((v) => v + 1);
      } catch (err) {
        if (!cancelled) {
          setRenderError(err instanceof Error ? err.message : String(err));
        }
      }
    }

    void loadDocument();

    return () => {
      cancelled = true;
      if (loadingTask) {
        void loadingTask.destroy();
      }
    };
  }, [pdfBytes, pdfRevision, useCanvasRenderer]);

  // Render visible pages from the cached PDFDocumentProxy when doc or zoom scale changes
  useEffect(() => {
    const pdfDoc = pdfDocRef.current;
    const host = pagesHostRef.current;
    if (!useCanvasRenderer || !pdfDoc || !host) return;

    let cancelled = false;
    let observer: IntersectionObserver | null = null;

    async function renderPages() {
      if (!pdfDoc || !host) return;
      try {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const firstPage = await pdfDoc.getPage(1);
        if (cancelled) return;

        host.innerHTML = "";

        const defaultVp = firstPage.getViewport({ scale: scale * dpr });
        const defaultW = Math.round(defaultVp.width / dpr);
        const defaultH = Math.round(defaultVp.height / dpr);

        const maxCachedPages = isAndroid ? 6 : 8;
        const renderedPages = new Map<number, HTMLDivElement>();
        const evictFarPages = (centerPage: number) => {
          if (renderedPages.size <= maxCachedPages + 2) return;
          const sorted = [...renderedPages.entries()].sort(
            (a, b) => Math.abs(b[0] - centerPage) - Math.abs(a[0] - centerPage)
          );
          while (renderedPages.size > maxCachedPages && sorted.length > 0) {
            const [farPage, farWrapper] = sorted.shift()!;
            if (Math.abs(farPage - centerPage) <= 2) break;
            const canvas = farWrapper.querySelector<HTMLCanvasElement>("canvas.pdf-page-canvas");
            if (canvas) {
              canvas.width = 0;
              canvas.height = 0;
              canvas.remove();
            }
            renderedPages.delete(farPage);
          }
        };

        const renderPage = async (pageNum: number, wrapper: HTMLDivElement) => {
          if (cancelled || renderedPages.has(pageNum)) return;
          renderedPages.set(pageNum, wrapper);
          try {
            const page = await pdfDoc.getPage(pageNum);
            if (cancelled) return;
            const viewport = page.getViewport({ scale: scale * dpr });
            const cssWidth = Math.round(viewport.width / dpr);
            const cssHeight = Math.round(viewport.height / dpr);
            wrapper.style.width = `${cssWidth}px`;
            wrapper.style.height = `${cssHeight}px`;

            const canvas = document.createElement("canvas");
            canvas.className = "pdf-page-canvas";
            canvas.width = Math.round(viewport.width);
            canvas.height = Math.round(viewport.height);
            canvas.style.width = `${cssWidth}px`;
            canvas.style.height = `${cssHeight}px`;

            const ctx = canvas.getContext("2d");
            if (!ctx) return;
            await page.render({ canvasContext: ctx, canvas, viewport }).promise;
            if (!cancelled) {
              wrapper.appendChild(canvas);
              evictFarPages(pageNum);
            } else {
              canvas.width = 0;
              canvas.height = 0;
            }
          } catch {
            renderedPages.delete(pageNum);
          }
        };

        observer = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (entry.isIntersecting) {
                const el = entry.target as HTMLDivElement;
                const p = Number(el.dataset.page ?? "0");
                if (p > 0) void renderPage(p, el);
              }
            }
          },
          { root: scrollRef.current, rootMargin: "400px 0px" }
        );

        for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
          const wrapper = document.createElement("div");
          wrapper.className = "pdf-page-wrap";
          wrapper.dataset.page = String(pageNum);
          wrapper.style.width = `${defaultW}px`;
          wrapper.style.height = `${defaultH}px`;
          host.appendChild(wrapper);
          observer.observe(wrapper);
        }
      } catch (err) {
        if (!cancelled) {
          setRenderError(err instanceof Error ? err.message : String(err));
        }
      }
    }

    void renderPages();

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [pdfDocVersion, scale, useCanvasRenderer, isAndroid]);

  // Highlight forward SyncTeX target
  useEffect(() => {
    if (!pdfSyncHighlight) return;
    if (!synctexMode) {
      setSynctexMode(true);
      return;
    }
    if (!pagesHostRef.current) return;
    const wrapper = pagesHostRef.current.querySelector<HTMLDivElement>(
      `.pdf-page-wrap[data-page="${pdfSyncHighlight.page}"]`
    );
    if (!wrapper) return;

    setCurrentPage(pdfSyncHighlight.page);
    wrapper.scrollIntoView({ behavior: "smooth", block: "center" });

    const existingMarker = wrapper.querySelector(".synctex-marker");
    existingMarker?.remove();

    const marker = document.createElement("div");
    marker.className = "synctex-marker";
    marker.style.left = `${pdfSyncHighlight.x * scale}px`;
    marker.style.top = `${pdfSyncHighlight.y * scale}px`;
    wrapper.appendChild(marker);

    const timer = window.setTimeout(() => marker.remove(), 2200);
    return () => window.clearTimeout(timer);
  }, [pdfSyncHighlight, scale, synctexMode]);

  const jumpToPage = (pageNum: number) => {
    const clamped = Math.min(Math.max(1, pageNum), Math.max(1, numPages));
    setCurrentPage(clamped);
    const wrapper = pagesHostRef.current?.querySelector<HTMLDivElement>(
      `.pdf-page-wrap[data-page="${clamped}"]`
    );
    wrapper?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handlePageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!synctexMode) return;
    const target = (e.target as HTMLElement).closest<HTMLDivElement>(
      ".pdf-page-wrap"
    );
    if (!target) return;
    const pageNum = Number(target.dataset.page ?? "1");
    const rect = target.getBoundingClientRect();
    const xPt = (e.clientX - rect.left) / scale;
    const yPt = (e.clientY - rect.top) / scale;
    void inverseSyncAtPdf(pageNum, xPt, yPt);
  };

  const fitToWidth = () => {
    const container = scrollRef.current;
    if (!container || pageNaturalWidth <= 0) return;
    userScaledRef.current = true;
    const available = Math.max(200, container.clientWidth - 40);
    const nextScale = Math.min(2.5, Math.max(0.4, Number((available / pageNaturalWidth).toFixed(2))));
    setScale(nextScale);
  };

  return (
    <section className="pdf-pane">
      <div className="pdf-toolbar">
        <div className="pdf-toolbar-group">
          <span className="pdf-title" title={pdfRelPath ?? "No PDF"}>
            {pdfRelPath ?? "PDF Preview"}
          </span>
          {compiling && <span className="pdf-badge">Compiling...</span>}
        </div>

        <div className="pdf-toolbar-group">
          {useCanvasRenderer && (
            <>
              <button
                type="button"
                className="icon-btn"
                title="Previous Page"
                disabled={numPages === 0 || currentPage <= 1}
                onClick={() => jumpToPage(currentPage - 1)}
              >
                <ChevronLeft size={14} />
              </button>
              <span className="pdf-page-indicator">
                {numPages > 0 ? `${currentPage} / ${numPages}` : "0 / 0"}
              </span>
              <button
                type="button"
                className="icon-btn"
                title="Next Page"
                disabled={numPages === 0 || currentPage >= numPages}
                onClick={() => jumpToPage(currentPage + 1)}
              >
                <ChevronRight size={14} />
              </button>

              <span className="toolbar-sep" />

              <button
                type="button"
                className="icon-btn"
                title="Zoom Out"
                onClick={() => {
                  userScaledRef.current = true;
                  setScale((s) => Math.max(0.5, Number((s - 0.15).toFixed(2))));
                }}
              >
                <ZoomOut size={14} />
              </button>
              <span className="pdf-zoom-label">{Math.round(scale * 100)}%</span>
              <button
                type="button"
                className="icon-btn"
                title="Zoom In"
                onClick={() => {
                  userScaledRef.current = true;
                  setScale((s) => Math.min(2.5, Number((s + 0.15).toFixed(2))));
                }}
              >
                <ZoomIn size={14} />
              </button>

              <button
                type="button"
                className="icon-btn"
                title="Fit PDF to Pane Width"
                onClick={fitToWidth}
              >
                <Maximize2 size={14} />
              </button>
            </>
          )}

          <button
            type="button"
            className={`icon-btn ${synctexMode ? "icon-btn-active" : ""}`}
            title={
              synctexMode
                ? "SyncTeX Click-to-Source Mode (click to return to Native Vector PDF)"
                : "Switch to SyncTeX Click-to-Source Mode"
            }
            onClick={() => setSynctexMode((v) => !v)}
          >
            <Crosshair size={14} />
          </button>

          <button
            type="button"
            className={`icon-btn ${darkInvert ? "icon-btn-active" : ""}`}
            title="Toggle Dark Invert"
            onClick={() => setDarkInvert((v) => !v)}
          >
            <Moon size={14} />
          </button>
        </div>
      </div>

      <div
        className={`pdf-scroll ${!useCanvasRenderer && pdfBlobUrl ? "pdf-scroll-native" : ""}`}
        ref={scrollRef}
      >
        {renderError ? (
          <div className="empty-pane">
            <p className="text-error">Failed to render PDF: {renderError}</p>
          </div>
        ) : !pdfBytes ? (
          <div className="empty-pane">
            <p>
              Click <strong>Compile</strong> to build your PDF.
            </p>
          </div>
        ) : !useCanvasRenderer && pdfBlobUrl ? (
          <iframe
            key={pdfBlobUrl}
            src={`${pdfBlobUrl}#view=FitH`}
            title={pdfRelPath ?? "PDF Preview"}
            className={`pdf-native-frame ${darkInvert ? "pdf-dark-invert-frame" : ""}`}
          />
        ) : (
          <div
            ref={pagesHostRef}
            onClick={handlePageClick}
            className={`pdf-pages ${darkInvert ? "pdf-dark-invert" : ""} ${
              synctexMode ? "pdf-synctex-active" : ""
            }`}
          />
        )}
      </div>
    </section>
  );
}
