export const acceptedImages = ['image/jpeg', 'image/png', 'image/webp']

export function imageError(file: Pick<File, 'type' | 'size'>) {
  if (!acceptedImages.includes(file.type))
    return 'Choose a JPG, PNG or WebP image.'
  if (!file.size || file.size > 10 * 1024 * 1024)
    return 'Choose a non-empty photo up to 10 MB.'
}

export function scanSize(width: number, height: number) {
  // Cap working memory on phones and enlarge small text without changing aspect ratio.
  const scale = Math.min(2, 2400 / Math.max(width, height))
  return [width, height].map((side) => Math.max(1, Math.round(side * scale)))
}

async function preprocess(file: File) {
  const image = await createImageBitmap(file, {
    imageOrientation: 'from-image',
  })
  try {
    const canvas = document.createElement('canvas')
    const [width, height] = scanSize(image.width, image.height)
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Cannot process image')
    context.fillStyle = 'white'
    context.fillRect(0, 0, width, height)
    context.filter = 'grayscale(1) contrast(1.35)'
    context.drawImage(image, 0, 0, width, height)
    return canvas
  } finally {
    image.close()
  }
}

// Return untrusted text only. Field mapping requires a real printout sample.
export async function readPrintout(
  file: File,
  signal: AbortSignal,
  progress: (value: number) => void,
) {
  const canvas = await preprocess(file)
  const { default: tesseract } = await import('tesseract.js')
  signal.throwIfAborted()
  const assets = new URL(
    import.meta.env.BASE_URL + 'ocr',
    window.location.origin,
  ).href
  const worker = await tesseract.createWorker('eng', tesseract.OEM.LSTM_ONLY, {
    workerPath: assets + '/worker.min.js',
    workerBlobURL: false,
    corePath: assets,
    langPath: assets,
    logger: (event) => {
      if (event.status === 'recognizing text' && !signal.aborted)
        progress(Math.round(event.progress * 100))
    },
    // Failed jobs already reject their promises. Avoid a second uncaught exception.
    errorHandler: () => {},
  })
  const cancel = () => void worker.terminate()
  try {
    signal.throwIfAborted()
    signal.addEventListener('abort', cancel, { once: true })
    const { data } = await worker.recognize(canvas)
    return data.text.trim()
  } finally {
    signal.removeEventListener('abort', cancel)
    await worker.terminate()
  }
}
