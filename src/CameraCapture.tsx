import { useEffect, useRef, useState } from "react";

// Keep the browser in the foreground. Leaving it for Android's camera can
// cause the OS to discard the tab before it receives the file.
export function CameraCapture({
  finish,
}: {
  finish: (photo?: File, error?: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const active = useRef(false);
  useEffect(() => {
    let closed = false;
    let stream: MediaStream | undefined;
    const stop = () => stream?.getTracks().forEach((t) => t.stop());
    const start = async () => {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 2200 },
          height: { ideal: 1650 },
        },
      });
      if (closed) return stop();
      const player = video.current!;
      player.srcObject = stream;
      await player.play();
      if (!closed) setReady(true);
    };
    active.current = true;
    start().catch(() => {
      stop();
      if (!closed) setFailed(true);
    });
    return () => {
      closed = true;
      active.current = false;
      stop();
    };
  }, []);
  function capture() {
    const player = video.current!;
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
      const scale = Math.min(
        1,
        2200 / Math.max(player.videoWidth, player.videoHeight),
      );
      canvas.width = Math.round(player.videoWidth * scale);
      canvas.height = Math.round(player.videoHeight * scale);
      canvas
        .getContext("2d")!
        .drawImage(player, 0, 0, canvas.width, canvas.height);
      const stream = player.srcObject as MediaStream;
      stream.getTracks().forEach((t) => t.stop());
      canvas.toBlob(
        (blob) => {
          canvas.width = 0;
          if (!active.current) return;
          if (!blob) return fail();
          finish(new File([blob], "printout.jpg", { type: "image/jpeg" }));
        },
        "image/jpeg",
        0.96,
      );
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
          <video
            className="w-full max-h-[55dvh] rounded-xl bg-black"
            ref={video}
            muted
            playsInline
            aria-label="Camera preview"
          />
          <button
            type="button"
            className="primary"
            disabled={!ready}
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
