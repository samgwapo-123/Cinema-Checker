import type { Pricing } from "./domain";
import type { Reading } from "./printout";
import { useEffect, useRef, useState } from "react";
import { Camera, ImageUp, ScanText } from "lucide-react";
import { CameraCapture } from "./CameraCapture";
import { orientation, photoBounds } from "./orientation";
import { acceptedImages, imageError, readPrintout } from "./ocr";

type Props = {
  pricing: Pricing;
  onResult: (file: File, turns: number, reading?: Reading) => void;
};

export default function Scan({ onResult, pricing }: Props) {
  const [turns, rotate] = useState(0);
  const [size, setSize] = useState<number[]>();
  const [region, setRegion] = useState<ReturnType<typeof photoBounds>>();
  const [camera, openCamera] = useState(false);
  const upload = useRef<HTMLInputElement>(null);
  const running = useRef<AbortController | null>(null);
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => {
      running.current?.abort();
      URL.revokeObjectURL(url);
    };
  }, [file]);

  function choose(image?: File, problem = "") {
    openCamera(false);
    setError(problem);
    if (!image) return;
    const warning = imageError(image);
    setError(warning ?? "");
    rotate(0);
    setSize(undefined);
    setFile(warning ? undefined : image);
    setPreview("");
  }

  function cancel() {
    running.current?.abort();
    setStatus("");
  }

  async function scan(image: File) {
    const controller = new AbortController();
    running.current = controller;
    setStatus("Preparing scanner…");
    setError("");
    let column = "";
    let timer: number | undefined;
    function watchProgress() {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        controller.abort();
        setStatus("");
        setError(
          "No scan progress for 90 seconds. Retry or enter the figures manually.",
        );
      }, 90_000);
    }
    watchProgress();
    controller.signal.addEventListener("abort", () => clearTimeout(timer), {
      once: true,
    });
    try {
      const text = await readPrintout(
        image,
        controller.signal,
        (stage, percent) => {
          watchProgress();
          if (stage === "Checking columns") {
            column = ["ticket categories", "admissions", "gross"][percent];
            setStatus("Checking " + column + "…");
          } else if (stage === "recognizing text")
            setStatus(
              "Reading " + (column || "ticket table") + "… " + percent + "%",
            );
        },
        pricing,
        turns,
        size,
        region,
      );
      if (controller.signal.aborted) return;
      if (text) onResult(image, turns, text);
      else if (region)
        setError(
          "The report inside this screenshot is too small to read reliably. Upload the original photo or enter figures manually.",
        );
      else
        setError(
          "Could not read one day of ticket table. Rotate the photo or try manual entry.",
        );
    } catch {
      if (!controller.signal.aborted)
        setError(
          "Move closer and include the date, all ticket rows and Day Total. Keep the paper flat or enter the figures manually.",
        );
    } finally {
      clearTimeout(timer);
      if (!controller.signal.aborted) setStatus("");
    }
  }

  const picker = {
    type: "file",
    accept: acceptedImages.join(","),
    hidden: true,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      const image = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      choose(image);
    },
  };

  return (
    <section className="mx-auto grid w-full max-w-lg gap-4">
      <p>
        Keep one day’s ticket table in focus, including Day Total. We turn the
        photo and crop the table automatically on this device. If the preview
        looks sideways or upside down, tap Rotate photo.
      </p>
      {camera ? (
        <CameraCapture finish={choose} />
      ) : (
        <>
          <input {...picker} ref={upload} aria-label="Choose printout" />
          {file && preview ? (
            <div className="printout-frame">
              <img
                src={preview}
                onLoad={({ currentTarget: img }) => {
                  if (!size) {
                    rotate(orientation(img));
                    setRegion(photoBounds(img));
                    setSize([img.naturalWidth, img.naturalHeight]);
                  }
                }}
                style={{ transform: "rotate(" + turns * 90 + "deg)" }}
                alt="Original printout"
                className={turns % 2 ? "sideways" : undefined}
                onError={() => {
                  setFile(undefined);
                  setError("Cannot open this image. Choose another photo.");
                }}
              />
            </div>
          ) : (
            <div className="grid place-items-center gap-2 rounded-xl border border-dashed border-emerald-700 bg-emerald-50 py-12 text-emerald-950">
              <ScanText size={52} strokeWidth={1.4} />
              <small>JPG, PNG or WebP up to 10 MB</small>
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          {status ? (
            <>
              <p role="status">{status}</p>
              <button type="button" onClick={cancel}>
                Stop scanning
              </button>
            </>
          ) : (
            <>
              {file && size && (
                <>
                  <button
                    type="button"
                    onClick={() => rotate((t) => (t + 1) % 4)}
                  >
                    Rotate photo
                  </button>
                  <button
                    type="button"
                    className="primary"
                    onClick={() => scan(file)}
                  >
                    Use Photo
                  </button>
                  <button type="button" onClick={() => onResult(file, turns)}>
                    Enter manually with photo
                  </button>
                </>
              )}
              <div className="grid grid-cols-2 gap-3">
                <button type="button" onClick={() => openCamera(true)}>
                  <Camera size={20} /> {file ? "Retake" : "Take Photo"}
                </button>
                <button type="button" onClick={() => upload.current?.click()}>
                  <ImageUp size={20} /> Upload
                </button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
