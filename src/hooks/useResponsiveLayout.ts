import { useEffect, useState } from "react";
import { useWorkspaceStore } from "../store/workspaceStore";

export function useResponsiveLayout() {
  const platformInfo = useWorkspaceStore((s) => s.platformInfo);
  const [isMobileWidth, setIsMobileWidth] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth <= 768 : false
  );
  const [isTouchDevice, setIsTouchDevice] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia?.("(pointer: coarse)").matches ||
        navigator.maxTouchPoints > 0
      : false
  );

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 768px)");
    const touchMq = window.matchMedia("(pointer: coarse)");
    const update = () => {
      setIsMobileWidth(mq.matches);
      setIsTouchDevice(touchMq.matches || navigator.maxTouchPoints > 0);
    };
    update();
    mq.addEventListener("change", update);
    touchMq.addEventListener("change", update);
    return () => {
      mq.removeEventListener("change", update);
      touchMq.removeEventListener("change", update);
    };
  }, []);

  const isAndroid =
    platformInfo?.isAndroid ??
    (typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent));
  const isMobilePlatform = platformInfo?.isMobile ?? isAndroid;

  return {
    isMobileWidth,
    isTouchDevice,
    isAndroid,
    isMobilePlatform,
    isMobileLayout: isMobileWidth || isMobilePlatform,
  };
}
