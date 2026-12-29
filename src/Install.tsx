import { useEffect, useRef, useState } from "react";
// Start on the landing page so installation and asset download can begin before login.
const registration =
  import.meta.env.PROD && "serviceWorker" in navigator
    ? navigator.serviceWorker.register("/sw.js").catch(() => null)
    : null;
type InstallEvent = Event & { prompt: () => Promise<{ outcome: string }> };
let offer: InstallEvent | undefined;
let installed = false;
const standalone = () =>
  installed ||
  matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone;
const notify = () => window.dispatchEvent(new Event("install-options"));
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  offer = event as InstallEvent;
  notify();
});
window.addEventListener("appinstalled", () => {
  installed = true;
  offer = undefined;
  notify();
});

export function Install({ settings = false }: { settings?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [, render] = useState(0);
  const ua = navigator.userAgent;
  const ios =
    /iPhone|iPad|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const embedded = /FBAN|FBAV|Instagram|; wv\)/i.test(ua);
  const [open, set] = useState(
    () =>
      !settings &&
      import.meta.env.PROD &&
      !standalone() &&
      !localStorage.getItem("install-later") &&
      (ios || embedded || /Android/i.test(ua)) &&
      !location.search &&
      !location.hash,
  );
  useEffect(() => {
    const changed = () => {
      render((n) => n + 1);
      if (standalone()) set(false);
    };
    window.addEventListener("install-options", changed);
    return () => window.removeEventListener("install-options", changed);
  }, []);
  useEffect(() => {
    const el = dialog.current;
    if (!open || !el) return;
    el.showModal();
    return () => el.close();
  }, [open]);
  function later() {
    localStorage.setItem("install-later", "1");
    set(false);
  }
  if (standalone()) return null;
  return (
    <>
      {settings && (
        <button onClick={() => set(true)}>Install Cinema Checker</button>
      )}
      {open && (
        <dialog
          className="report-reminder"
          ref={dialog}
          aria-labelledby="install-title"
          onCancel={later}
        >
          <img
            className="mx-auto rounded-xl"
            width="60"
            height="60"
            src="/icon192.png"
            alt=""
          />
          <h2 id="install-title">Install Cinema Checker</h2>
          <p>
            Open it from your home screen for free. Sign in online first to
            prepare for offline use.
          </p>
          <div className="reminder-actions">
            {embedded ? (
              <p>
                Open the menu and choose Open in {ios ? "Safari" : "Chrome"} to
                install.
              </p>
            ) : offer ? (
              <button
                className="primary"
                onClick={async () => {
                  const event = offer;
                  offer = undefined;
                  try {
                    await event?.prompt();
                    later();
                  } catch {
                    notify();
                  }
                }}
              >
                Install now
              </button>
            ) : ios ? (
              <ol className="text-left list-decimal pl-5">
                <li>Open this page in Safari and tap Share.</li>
                <li>Choose Add to Home Screen.</li>
                <li>Enable Open as Web App if shown, then tap Add.</li>
              </ol>
            ) : (
              <p>
                Open Chrome’s menu and choose Add to Home screen or Install app.
              </p>
            )}
            <button onClick={later}>
              {settings ? "Close" : "Continue in browser"}
            </button>
          </div>
        </dialog>
      )}
    </>
  );
}

// Remember Later across login, but only for this launch and this worker.
let deferredUpdate: ServiceWorker | undefined;
function showUpdate(dialog: HTMLDialogElement | null) {
  if (!dialog) return;
  dialog.showModal();
  return () => dialog.close();
}

export function OfflineAssets({
  home,
  login = false,
}: {
  home: boolean;
  login?: boolean;
}) {
  const [ready, setReady] = useState(false);
  const [waiting, setWaiting] = useState<ServiceWorker>();
  const [note, setNote] = useState("");
  const [updating, setUpdating] = useState(false);
  const [deferred, defer] = useState(deferredUpdate);
  useEffect(() => {
    if (!registration) return;
    const sw = navigator.serviceWorker;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    sw.addEventListener(
      "message",
      (event) => {
        if (event.data === "close-other-tabs") {
          setUpdating(false);
          setNote("Close other Cinema Checker tabs and try again.");
        }
      },
      options,
    );
    sw.ready.then(() => setReady(true));
    registration
      .then((reg) => {
        if (!reg) throw Error("Registration failed");
        if (controller.signal.aborted) return;
        const check = () => {
          if (reg.waiting && sw.controller) setWaiting(reg.waiting);
          const next = reg.installing;
          next?.addEventListener(
            "statechange",
            () => {
              if (next.state === "installed" && sw.controller) setWaiting(next);
              if (next.state === "redundant")
                setNote("Download interrupted. Reopen online to retry.");
            },
            options,
          );
        };
        const refresh = () => {
          if (navigator.onLine && !reg.installing && !reg.waiting)
            void reg.update().catch(() => {});
        };
        reg.addEventListener("updatefound", check, options);
        check();
        refresh();
        window.addEventListener("online", refresh, options);
        document.addEventListener(
          "visibilitychange",
          () => {
            if (document.visibilityState !== "visible") return;
            deferredUpdate = undefined;
            defer(undefined);
            refresh();
          },
          options,
        );
      })
      .catch(() =>
        setNote("Offline setup unavailable. Reopen online to retry."),
      );
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!waiting) return;
    const reload = () => {
      if (waiting.state === "activated" && updating) location.reload();
      if (waiting.state === "redundant") {
        setWaiting(undefined);
        setUpdating(false);
      }
    };
    reload();
    waiting.addEventListener("statechange", reload);
    return () => waiting.removeEventListener("statechange", reload);
  }, [waiting, updating]);
  if (!import.meta.env.PROD || (!home && !updating)) return null;
  if (waiting) {
    const later = () => {
      deferredUpdate = waiting;
      defer(waiting);
      setNote("");
    };
    const actions = (
      <div className="reminder-actions">
        {note && <p role="status">{note}</p>}
        <button
          className="primary"
          disabled={updating}
          onClick={() => {
            setNote("");
            setUpdating(true);
            waiting.postMessage("update");
          }}
        >
          {updating ? "Updating…" : "Update now"}
        </button>
        {waiting !== deferred && (
          <button disabled={updating} onClick={later}>
            Later
          </button>
        )}
      </div>
    );
    if (standalone() && (waiting !== deferred || updating))
      return (
        <dialog
          ref={showUpdate}
          className="report-reminder"
          aria-labelledby="update-title"
          aria-describedby="update-description"
          onCancel={(event) => {
            if (updating) event.preventDefault();
            else later();
          }}
        >
          <img
            className="mx-auto rounded-xl"
            width="60"
            height="60"
            src="/icon192.png"
            alt=""
          />
          <h2 id="update-title">Update available</h2>
          <p id="update-description">
            A new version of Cinema Checker is ready. Update now to reopen the
            app with the latest changes.
          </p>
          {actions}
        </dialog>
      );
    if (login || (!standalone() && waiting === deferred)) return null;
    return (
      <article>
        <h3>Update available</h3>
        {actions}
      </article>
    );
  }
  if (login) return null;
  return (
    <>
      {note && <p>{note}</p>}
      <small>
        {ready
          ? "App and scanner available offline"
          : "Preparing offline access… Stay connected."}
      </small>
    </>
  );
}
