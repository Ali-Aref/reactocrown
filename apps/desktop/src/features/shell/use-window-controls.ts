import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { pushToast } from "@/app/toast-store";
import { describeError } from "@/lib/preferences";
import { isTauriRuntime } from "@/lib/platform";

export function useWindowControls() {
  const isTauri = isTauriRuntime();
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (!isTauri) {
      return;
    }
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    const windowHandle = getCurrentWindow();

    const refreshMaximized = () => {
      void windowHandle
        .isMaximized()
        .then((value) => {
          if (!cancelled) {
            setIsMaximized(value);
          }
        })
        .catch(() => undefined);
    };

    refreshMaximized();
    void windowHandle
      .onResized(refreshMaximized)
      .then((stopListening) => {
        if (cancelled) {
          stopListening();
        } else {
          unlisten = stopListening;
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [isTauri]);

  const minimize = async () => {
    if (!isTauri) {
      pushToast({ title: "Window controls are available in the desktop app.", variant: "info" });
      return;
    }
    try {
      await getCurrentWindow().minimize();
    } catch (error) {
      pushToast({
        title: "Could not minimize the window",
        description: describeError(error, "The window action failed."),
        variant: "error",
      });
    }
  };

  const toggleMaximize = async () => {
    if (!isTauri) {
      pushToast({ title: "Window controls are available in the desktop app.", variant: "info" });
      return;
    }
    try {
      const windowHandle = getCurrentWindow();
      await windowHandle.toggleMaximize();
      setIsMaximized(await windowHandle.isMaximized());
    } catch (error) {
      pushToast({
        title: "Could not resize the window",
        description: describeError(error, "The window action failed."),
        variant: "error",
      });
    }
  };

  const close = async () => {
    if (!isTauri) {
      pushToast({ title: "Window controls are available in the desktop app.", variant: "info" });
      return;
    }
    try {
      await getCurrentWindow().close();
    } catch (error) {
      pushToast({
        title: "Could not close the window",
        description: describeError(error, "The window action failed."),
        variant: "error",
      });
    }
  };

  return { isTauri, isMaximized, minimize, toggleMaximize, close };
}
