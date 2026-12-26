import { copyFile, mkdir } from 'node:fs/promises'

// Use the same pinned engine on every device, including browsers without SIMD.
const target = new URL('../public/ocr/', import.meta.url)
await mkdir(target, { recursive: true })
async function stage(source, name = source.split('/').at(-1)) {
  await copyFile(
    new URL('../node_modules/' + source, import.meta.url),
    new URL(name, target),
  )
}
await stage('tesseract.js/dist/worker.min.js')
await stage('tesseract.js/dist/worker.min.js.LICENSE.txt')
await stage('tesseract.js/LICENSE.md', 'tesseract-license.md')
await stage('tesseract.js-core/LICENSE', 'core-license.txt')
for (const feature of ['', 'simd-', 'relaxedsimd-']) {
  await stage('tesseract.js-core/tesseract-core-' + feature + 'lstm.wasm.js')
}
await stage('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz')
