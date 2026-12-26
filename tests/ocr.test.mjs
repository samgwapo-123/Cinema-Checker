import test from 'node:test'
import assert from 'node:assert/strict'
import { imageError, scanSize } from '../src/ocr.ts'

test('only accept supported printout images within the private bucket limit', () => {
  for (const type of ['image/jpeg', 'image/png', 'image/webp']) {
    assert.equal(imageError({ type, size: 10485760 }), undefined)
    assert.ok(imageError({ type, size: 10485761 }))
    assert.ok(imageError({ type, size: 0 }))
  }
  assert.ok(imageError({ type: 'image/svg+xml', size: 10 }))
})

test('keep scans proportional while limiting canvas size', () => {
  assert.deepEqual(scanSize(1200, 4800), [600, 2400])
  assert.deepEqual(scanSize(4800, 1200), [2400, 600])
  assert.deepEqual(scanSize(300, 700), [600, 1400])
})
