import { interpretParts } from './kit.mjs'
import { forward, INPUT_SIDE } from './slot-model.mjs'

const names = ['adapter', 'cable', 'pouch']
export const width = 360
export const height = 240
const frames = [
  { left: 32, top: 32, width: 77, height: 177 },
  { left: 111, top: 32, width: 113, height: 177 },
  { left: 229, top: 24, width: 110, height: 186 },
]

export function inspectPixels(raw, weights) {
  const background = sampleBorder(raw)
  const result = Object.fromEntries(frames.map((frame, index) => {
    const appearance = featureGrid(raw, frame, background)
    const { probability } = forward(weights, appearance)
    const state = background < 90 ? 'uncertain' : probability >= 0.84 ? 'present'
      : probability <= 0.20 ? 'missing' : 'uncertain'
    return [names[index], state]
  }))
  return interpretParts(result, weights.family)
}

function sampleBorder(pixels) {
  const samples = []
  for (let y = 8; y < height - 8; y += 6) {
    for (let x = 8; x < width - 8; x += 6) {
      if (y < 23 || y > height - 24 || x < 21 || x > width - 22) samples.push(pixels[y * width + x])
    }
  }
  samples.sort((a, b) => a - b)
  return samples[Math.floor(samples.length * 0.65)]
}

function featureGrid(pixels, frame, background) {
  return Array.from({ length: INPUT_SIDE ** 2 }, (_, index) => {
    const column = index % INPUT_SIDE
    const row = Math.floor(index / INPUT_SIDE)
    let sum = 0
    let total = 0
    for (let y = Math.floor(frame.top + row * frame.height / INPUT_SIDE); y < frame.top + (row + 1) * frame.height / INPUT_SIDE; y++) {
      for (let x = Math.floor(frame.left + column * frame.width / INPUT_SIDE); x < frame.left + (column + 1) * frame.width / INPUT_SIDE; x++) {
        sum += Math.min(1, Math.max(0, (background - pixels[y * width + x] - 15) / 105))
        total++
      }
    }
    return sum / total
  })
}
