import { useEffect, useState } from "react";
import { SnapshotDiffModal } from "./components/Sidebar/SnapshotDiffModal";
import { NewProjectModal } from "./components/Workspace/NewProjectModal";
import { LegalModal } from "./components/Legal/LegalModal";
import { onCompileStdout, onFsChanged } from "./services/tauriApi";
import { useWorkspaceStore } from "./store/workspaceStore";
import { useResponsiveLayout } from "./hooks/useResponsiveLayout";
import { WindowsShell } from "./platforms/windows/WindowsShell";
import { AndroidShell } from "./platforms/android/AndroidShell";
import "./App.css";

const LEGAL_STORAGE_KEY = "diskleaf.legalAccepted.v1";

function App() {
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);
  const [legalAccepted, setLegalAccepted] = useState(() => {
    try {
      return window.localStorage.getItem(LEGAL_STORAGE_KEY) === "true";
    } catch {
      return false;
    }
  });
  const { isMobileLayout } = useResponsiveLayout();

  const { initPlatform, appendStdoutLine, refreshFileTree } =
    useWorkspaceStore();

  useEffect(() => {
    void initPlatform();
  }, [initPlatform]);

  useEffect(() => {
    let unlistenStdout: (() => void) | undefined;
    let unlistenFs: (() => void) | undefined;
    let fsDebounceTimer: number | undefined;

    void onCompileStdout((ev) => {
      appendStdoutLine(ev.line);
    }).then((fn) => {
      unlistenStdout = fn;
    });

    void onFsChanged(() => {
      if (fsDebounceTimer !== undefined) {
        window.clearTimeout(fsDebounceTimer);
      }
      fsDebounceTimer = window.setTimeout(() => {
        fsDebounceTimer = undefined;
        void refreshFileTree();
      }, 250);
    }).then((fn) => {
      unlistenFs = fn;
    });

    return () => {
      if (fsDebounceTimer !== undefined) {
        window.clearTimeout(fsDebounceTimer);
      }
      unlistenStdout?.();
      unlistenFs?.();
    };
  }, [appendStdoutLine, refreshFileTree]);

  const handleAcceptLegal = () => {
    try {
      window.localStorage.setItem(LEGAL_STORAGE_KEY, "true");
    } catch {
      // Ignore storage errors
    }
    setLegalAccepted(true);
    setLegalOpen(false);
  };

  return (
    <>
      {isMobileLayout ? (
        <AndroidShell
          onOpenNewProject={() => setNewProjectOpen(true)}
          onOpenLegal={() => setLegalOpen(true)}
        />
      ) : (
        <WindowsShell
          onOpenNewProject={() => setNewProjectOpen(true)}
          onOpenLegal={() => setLegalOpen(true)}
        />
      )}

      <SnapshotDiffModal />
      <NewProjectModal
        open={newProjectOpen}
        onClose={() => setNewProjectOpen(false)}
      />
      <LegalModal
        open={!legalAccepted || legalOpen}
        requireAcceptance={!legalAccepted}
        onAccept={handleAcceptLegal}
        onClose={() => setLegalOpen(false)}
      />
    </>
  );
}

export default App;
