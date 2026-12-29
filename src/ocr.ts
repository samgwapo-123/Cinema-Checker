import { captureScale } from "./quality.ts";
import { columnImage, pitch } from "./columns.ts";
import { parseReport } from "./printout.ts";
import {
  ticketFigures,
  money,
  matchesAdmissions,
  type Pricing,
} from "./domain.ts";
import { tableImage } from "./reportImage.ts";
import { numericBands, locateRows } from "./numericBands.ts";
import { standardColumns, blurryTotal, foldedReading } from "./folded.ts";
type Region = ReturnType<typeof import("./orientation.ts").photoBounds>;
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

async function preprocess(
  file: File,
  turns?: number,
  size?: number[],
  region?: Region,
) {
  const scale = size ? captureScale(size[0], size[1]) : 1;
  const image = region
    ? await createImageBitmap(
        file,
        region.x,
        region.y,
        region.width,
        region.height,
      )
    : await createImageBitmap(file, {
        imageOrientation: "from-image",
        ...(size && scale < 1
          ? {
              resizeWidth: Math.max(1, Math.round(size[0] * scale)),
              resizeHeight: Math.max(1, Math.round(size[1] * scale)),
              resizeQuality: "high" as const,
            }
          : {}),
      });
  try {
    return tableImage(image, turns ?? (image.height > image.width ? -1 : 0));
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
  turns?: number,
  size?: number[],
  region?: Region,
) {
  const canvas = await preprocess(file, turns, size, region);
  try {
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
    const worker = await tesseract.createWorker(
      "eng",
      tesseract.OEM.LSTM_ONLY,
      {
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
      },
    );
    const cancel = () => void worker.terminate();
    try {
      signal.throwIfAborted();
      signal.addEventListener("abort", cancel, { once: true });
      await worker.setParameters({
        tessedit_pageseg_mode: tesseract.PSM.SINGLE_BLOCK,
      });
      const { data } = await worker.recognize(canvas);
      const reading = parseReport(data.text, pricing);
      if (
        !reading ||
        reading.official === null ||
        !matchesAdmissions(
          { ...pricing, ...reading },
          reading.printedAdmissions,
        ) ||
        money(ticketFigures({ ...pricing, ...reading }).gross) !==
          money(reading.official) ||
        reading.warnings.length
      ) {
        const header = /\bFrom\b.*\bUntil\b/i.test(data.text);
        let estimate;
        let wideBands: ReturnType<typeof numericBands> = [];
        for (const wide of [header, !header]) {
          const bands = numericBands(canvas, wide);
          if (wide) wideBands = bands;
          const recovered = foldedReading(data.text, bands, pricing);
          if (recovered) {
            if (reading?.film) recovered.film = reading.film;
            if (reading)
              recovered.warnings.push(
                ...reading.warnings.filter((w) => w.includes("discount")),
              );
            return recovered;
          }
          if (!reading?.specials.length && reading?.official == null)
            estimate ??= blurryTotal(data.text, bands, pricing);
        }
        const singleDay =
          (data.text.match(/\b[BD]ay Tot/gi)?.length ?? 0) === 1 &&
          (data.text.match(/^\s*\d{2}\/\d{2}\/\d{4}\s*$/gm)?.length ?? 0) <= 1;
        if (
          singleDay &&
          !reading?.specials.length &&
          !/\bpass\b/i.test(data.text)
        ) {
          const rows = locateRows(canvas, true);
          const passes = rows.map(() => ["", "", ""]);
          for (let mode = 0; mode < 3; mode++) {
            signal.throwIfAborted();
            const c = columnImage(canvas, rows, mode);
            if (!c) break;
            reached.clear();
            progress("Checking columns", mode);
            try {
              await worker.setParameters({
                tessedit_char_whitelist: mode ? "0123456789.," : "",
              });
              signal.throwIfAborted();
              const { data: result } = await worker.recognize(
                c,
                {},
                { blocks: true },
              );
              for (const block of result.blocks ?? [])
                for (const para of block.paragraphs)
                  for (const line of para.lines)
                    for (const word of line.words) {
                      const row =
                        passes[
                          Math.floor(
                            (word.bbox.y0 + word.bbox.y1) / (2 * pitch),
                          )
                        ];
                      if (row) row[mode] += word.text;
                    }
            } finally {
              c.width = 0;
            }
          }
          const draft = reading?.official != null ? reading : estimate;
          // The distributor repeats the day figures on the last line of a single-day table.
          // Require both printed rows and an independent digit match before using them.
          if (!draft && passes.length >= 4) {
            const [day, film] = passes.slice(-2);
            const gross = day[2].replace(/\D/g, "");
            if (
              gross.length >= 5 &&
              gross.length <= 11 &&
              gross === film[2].replace(/\D/g, "") &&
              /^\d{1,5}$/.test(day[1]) &&
              day[1] === film[1] &&
              wideBands
                .slice(-2)
                .some((b) =>
                  b.some((v) => v.gross === gross && v.count === day[1]),
                )
            ) {
              return parseReport(
                data.text.replace(
                  /^.*\b[BD]ay Tot.*$/im,
                  "Day Total " +
                    day[1] +
                    " " +
                    (Number(gross) / 100).toFixed(2),
                ),
                pricing,
              );
            }
          }
          if (draft) {
            const recovered = standardColumns(
              passes,
              wideBands,
              pricing,
              draft,
            );
            if (recovered) return recovered;
          }
        }
        if (estimate)
          return reading
            ? {
                ...reading,
                official: estimate.official,
                warnings: [...estimate.warnings, ...reading.warnings],
              }
            : estimate;
      }
      return reading;
    } finally {
      signal.removeEventListener("abort", cancel);
      await worker.terminate();
    }
  } finally {
    canvas.width = 0;
  }
}
