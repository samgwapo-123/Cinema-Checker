import { useEffect, useRef, useState } from 'react'
import { Camera, ImageUp, ScanText } from 'lucide-react'
import { acceptedImages, imageError, readPrintout } from './ocr'

type Props = { onResult: (file: File, text: string) => void }

export default function Scan({ onResult }: Props) {
  const camera = useRef<HTMLInputElement>(null)
  const upload = useRef<HTMLInputElement>(null)
  const running = useRef<AbortController | null>(null)
  const [file, setFile] = useState<File>()
  const [preview, setPreview] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')

  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => {
      running.current?.abort()
      URL.revokeObjectURL(url)
    }
  }, [file])

  function choose(input: HTMLInputElement) {
    const image = input.files?.[0]
    input.value = ''
    if (!image) return
    const warning = imageError(image)
    setError(warning ?? '')
    setFile(warning ? undefined : image)
    setPreview('')
  }

  function cancel() {
    running.current?.abort()
    setStatus('')
  }

  async function scan(image: File) {
    const controller = new AbortController()
    running.current = controller
    setStatus('Preparing scanner…')
    setError('')
    const timer = window.setTimeout(() => {
      cancel()
      setError('The scan timed out. Retry or enter the figures manually.')
    }, 90000)
    controller.signal.addEventListener('abort', () => clearTimeout(timer), {
      once: true,
    })
    try {
      const text = await readPrintout(image, controller.signal, (percent) =>
        setStatus('Reading ' + percent + '%'),
      )
      if (controller.signal.aborted) return
      if (text) onResult(image, text)
      else
        setError(
          'No text found. Retake the photo in good light or enter the figures manually.',
        )
    } catch {
      if (!controller.signal.aborted)
        setError(
          'Could not read this image. Retry or enter the figures manually.',
        )
    } finally {
      clearTimeout(timer)
      if (!controller.signal.aborted) setStatus('')
    }
  }

  const picker = {
    type: 'file',
    accept: acceptedImages.join(','),
    hidden: true,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
      choose(event.currentTarget),
  }

  return (
    <section className="mx-auto grid max-w-lg gap-4">
      <h2>Scan Printout</h2>
      <p>
        Keep the whole printout in focus. Text recognition runs on this device.
        Check every figure before saving.
      </p>
      <input
        {...picker}
        ref={camera}
        capture="environment"
        aria-label="Capture printout"
      />
      <input {...picker} ref={upload} aria-label="Choose printout" />
      {file && preview ? (
        <img
          src={preview}
          alt="Original printout"
          className="max-h-[50dvh] w-full rounded-xl bg-stone-100 object-contain"
          onError={() => {
            setFile(undefined)
            setError('Cannot open this image. Choose another photo.')
          }}
        />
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
          {file && (
            <>
              <button
                type="button"
                className="primary"
                onClick={() => scan(file)}
              >
                Use Photo
              </button>
              <button type="button" onClick={() => onResult(file, '')}>
                Enter manually with photo
              </button>
            </>
          )}
          <div className="grid grid-cols-2 gap-3">
            <button type="button" onClick={() => camera.current?.click()}>
              <Camera size={20} /> {file ? 'Retake' : 'Take Photo'}
            </button>
            <button type="button" onClick={() => upload.current?.click()}>
              <ImageUp size={20} /> Upload
            </button>
          </div>
        </>
      )}
    </section>
  )
}
