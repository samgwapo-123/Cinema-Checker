import { advice, assessFrame, captureScale } from "./quality";
import { useEffect, useRef, useState } from "react";
import { Zap, ZapOff } from "lucide-react";

function supportsFlash(track: MediaStreamTrack) {
  try {
    const caps = track.getCapabilities() as MediaTrackCapabilities & {
      torch?: boolean | boolean[];
    };
    return Array.isArray(caps.torch)
      ? caps.torch.includes(true)
      : caps.torch === true;
  } catch {
    return false;
  }
}

// Keep the browser in the foreground. Leaving it for Android's camera can
// cause the OS to discard the tab before it receives the file.
export function CameraCapture({
  finish,
}: {
  finish: (photo?: File, error?: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [quality, setQuality] = useState<keyof typeof advice>();
  const [failed, setFailed] = useState(false);
  const [flash, setFlash] = useState<boolean>();
  const [switching, setSwitching] = useState(false);
  const [flashError, setFlashError] = useState("");
  const active = useRef(false);
  const meter = useRef<number | undefined>(undefined);
  useEffect(() => {
    let closed = false;
    let stream: MediaStream | undefined;
    const stop = () => stream?.getTracks().forEach((t) => t.stop());
    const start = async () => {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 3840 },
          height: { ideal: 2880 },
        },
      });
      if (closed) return stop();
      const player = video.current!;
      player.srcObject = stream;
      await player.play();
      if (closed) return;
      const track = stream.getVideoTracks()[0];
      if (supportsFlash(track)) setFlash(false);
      setReady(true);
      const sample = document.createElement("canvas");
      sample.width = 320;
      sample.height = 240;
      const ctx = sample.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      let previous: keyof typeof advice | undefined;
      const inspect = () => {
        if (
          closed ||
          track.readyState !== "live" ||
          track.muted ||
          player.readyState < 2 ||
          document.hidden ||
          player.paused
        )
          return;
        ctx.drawImage(player, 0, 0, 320, 240);
        const preview = ctx.getImageData(0, 0, 320, 240).data;
        ctx.drawImage(
          player,
          (player.videoWidth - 320) / 2,
          (player.videoHeight - 240) / 2,
          320,
          240,
          0,
          0,
          320,
          240,
        );
        const result = assessFrame(
          preview,
          320,
          ctx.getImageData(0, 0, 320, 240).data,
          320,
        );
        if (previous === result) setQuality(result);
        previous = result;
      };
      inspect();
      meter.current = window.setInterval(inspect, 500);
    };
    active.current = true;
    start().catch(() => {
      stop();
      if (!closed) setFailed(true);
    });
    return () => {
      window.clearInterval(meter.current);
      closed = true;
      active.current = false;
      stop();
    };
  }, []);
  async function changeFlash(on: boolean) {
    const stream = video.current?.srcObject as MediaStream | null;
    const track = stream?.getVideoTracks()[0];
    if (!track || track.readyState !== "live" || switching) return;
    setSwitching(true);
    setFlashError("");
    try {
      await track.applyConstraints({
        advanced: [{ torch: on } as MediaTrackConstraintSet],
      });
      if (!active.current) return;
      const settings = track.getSettings() as MediaTrackSettings & {
        torch?: boolean;
      };
      if (settings.torch !== undefined && settings.torch !== on)
        throw Error("Flash setting ignored");
      setFlash(on);
    } catch {
      if (active.current)
        setFlashError(
          on
            ? "Could not turn on the flash. Try adding light or use your phone’s camera and upload the photo."
            : "Could not turn off the flash. Cancel the camera to switch it off.",
        );
    } finally {
      if (active.current) setSwitching(false);
    }
  }
  useEffect(() => {
    if (!flash || !ready || switching) return;
    const dim = () => {
      if (document.hidden) void changeFlash(false);
    };
    document.addEventListener("visibilitychange", dim);
    return () => document.removeEventListener("visibilitychange", dim);
  }, [flash, ready, switching]);
  function capture() {
    const player = video.current!;
    // The stopped stream can turn black while the JPEG is still encoding.
    window.clearInterval(meter.current);
    setQuality(undefined);
    setFlashError("");
    setReady(false);
    const canvas = document.createElement("canvas");
    const fail = () => {
      if (active.current)
        finish(
          undefined,
          "Could not capture the printout. Take a photo separately and choose Upload.",
        );
    };
    try {
      const scale = captureScale(player.videoWidth, player.videoHeight);
      canvas.width = Math.round(player.videoWidth * scale);
      canvas.height = Math.round(player.videoHeight * scale);
      canvas
        .getContext("2d")!
        .drawImage(player, 0, 0, canvas.width, canvas.height);
      const stream = player.srcObject as MediaStream;
      stream.getTracks().forEach((t) => t.stop());
      function encode(q: number) {
        canvas.toBlob(
          (blob) => {
            if (blob && blob.size > 10 * 1024 * 1024 && q > 0.7) {
              encode(q - 0.12);
              return;
            }
            canvas.width = 0;
            if (!active.current) return;
            if (!blob) return fail();
            finish(new File([blob], "printout.jpg", { type: "image/jpeg" }));
          },
          "image/jpeg",
          q,
        );
      }
      encode(0.96);
    } catch {
      canvas.width = 0;
      fail();
    }
  }
  return (
    <>
      {failed ? (
        <p role="alert">
          Camera unavailable. Allow camera access, or take a photo separately
          and choose Upload.
        </p>
      ) : (
        <>
          <div className="relative">
            <video
              className="w-full max-h-[55dvh] rounded-xl bg-black"
              ref={video}
              muted
              playsInline
              aria-label="Camera preview"
            />
            {ready && flash !== undefined && (
              <button
                type="button"
                className="camera-flash"
                aria-label="Flash"
                aria-pressed={flash}
                disabled={!ready || switching}
                onClick={() => changeFlash(!flash)}
              >
                {flash ? (
                  <Zap aria-hidden="true" />
                ) : (
                  <ZapOff aria-hidden="true" />
                )}
                {flash ? "Flash on" : "Flash off"}
              </button>
            )}
          </div>
          {flashError && <p role="alert">{flashError}</p>}
          {quality === "dark" && flash === undefined && (
            <small>
              Flash unavailable here. You can take a photo with your phone’s
              flash and use Upload.
            </small>
          )}
          {quality && (
            <p role="status" className={"capture-quality " + quality}>
              {advice[quality]}
            </p>
          )}
          <button
            type="button"
            className="primary"
            disabled={!ready || switching}
            onClick={capture}
          >
            {ready ? "Capture photo" : "Preparing photo…"}
          </button>
        </>
      )}
      <button type="button" onClick={() => finish()}>
        {failed ? "Back to upload" : "Cancel camera"}
      </button>
    </>
  );
}
