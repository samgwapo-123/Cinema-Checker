import { parseReport } from "./printout.ts";
import type { Pricing } from "./domain";
import { tableImage } from "./reportImage.ts";
export const acceptedImages = ["image/jpeg", "image/png", "image/webp"];

export function imageError(file: Pick<File, "type" | "size">) {
  if (!acceptedImages.includes(file.type))
    return "Choose a JPG, PNG or WebP image.";
  if (!file.size || file.size > 10 * 1024 * 1024)
    return "Choose a non-empty photo up to 10 MB.";
}

export function scanSize(width: number, height: number) {
  // Cap working memory on phones and enlarge small text without changing aspect ratio.
  const scale = Math.min(2, 2400 / Math.max(width, height));
  return [width, height].map((side) => Math.max(1, Math.round(side * scale)));
}

async function preprocess(file: File, turns: number) {
  const image = await createImageBitmap(file, {
    imageOrientation: "from-image",
  });
  try {
    return tableImage(image, (image.height > image.width ? -1 : 0) + turns);
  } finally {
    image.close();
  }
}

// Return a draft only. The checker must review and verify every submission.
export async function readPrintout(
  file: File,
  signal: AbortSignal,
  progress: (stage: string, percent: number) => void,
  pricing: Pricing,
  turns = 0,
) {
  const canvas = await preprocess(file, turns);
  signal.throwIfAborted();
  progress("table prepared", 100);
  const { default: tesseract } = await import("tesseract.js");
  signal.throwIfAborted();
  const assets = new URL(
    import.meta.env.BASE_URL + "ocr",
    window.location.origin,
  ).href;
  // A repeated worker message must not keep a stalled scan alive.
  const reached = new Map<string, number>();
  const worker = await tesseract.createWorker("eng", tesseract.OEM.LSTM_ONLY, {
    workerPath: assets + "/worker.min.js",
    workerBlobURL: false,
    corePath: assets,
    langPath: assets,
    logger: (event) => {
      if (signal.aborted) return;
      const percent = Math.round(event.progress * 100);
      if (percent > (reached.get(event.status) ?? -1)) {
        reached.set(event.status, percent);
        progress(event.status, percent);
      }
    },
    // Failed jobs already reject their promises. Avoid a second uncaught exception.
    errorHandler: () => {},
  });
  const cancel = () => void worker.terminate();
  try {
    signal.throwIfAborted();
    signal.addEventListener("abort", cancel, { once: true });
    await worker.setParameters({
      tessedit_pageseg_mode: tesseract.PSM.SINGLE_BLOCK,
    });
    const { data } = await worker.recognize(canvas);
    return parseReport(data.text, pricing);
  } finally {
    signal.removeEventListener("abort", cancel);
    await worker.terminate();
  }
}
