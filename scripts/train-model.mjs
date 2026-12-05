import { writeFile } from 'node:fs/promises'
import { forward, HIDDEN, INPUTS, INPUT_SIDE } from '../api/slot-model.mjs'

let randomState = 770193
function random() {
  randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0
  return randomState / 2 ** 32
}

const model = {
  architecture: '100 → 12 tanh → 1 sigmoid',
  family: 'SlotNet v1',
  hidden: Array.from({ length: HIDDEN }, () => ({
    weights: Array.from({ length: INPUTS }, () => (random() - 0.5) * 0.4),
    bias: 0,
  })),
  output: { weights: Array.from({ length: HIDDEN }, () => (random() - 0.5) * 0.6), bias: 0 },
}

function sample(label) {
  const centerX = 0.36 + random() * 0.28
  const centerY = 0.38 + random() * 0.24
  const width = 0.17 + random() * 0.25
  const height = 0.20 + random() * 0.30
  const shape = Math.floor(random() * 3)
  const shade = 0.55 + random() * 0.45
  const drift = random() * 0.09
  return Array.from({ length: INPUTS }, (_, index) => {
    const x = (index % INPUT_SIDE + 0.5) / INPUT_SIDE
    const y = (Math.floor(index / INPUT_SIDE) + 0.5) / INPUT_SIDE
    const dx = Math.abs(x - centerX) / width
    const dy = Math.abs(y - centerY) / height
    const radius = Math.hypot(dx, dy)
    const foreground = shape === 0 ? Math.max(dx, dy) < 1
      : shape === 1 ? radius < 1
        : radius > 0.50 && radius < 1
    const mark = label && foreground ? shade : random() < 0.035 ? random() * 0.30 : 0
    const gradient = drift * x + drift * y
    return Math.min(1, mark + gradient + random() * 0.07)
  })
}

for (let step = 0; step < 12_000; step++) {
  const label = step % 2
  const input = sample(label)
  const { hidden, probability } = forward(model, input)
  const error = probability - label
  const rate = 0.034
  for (let neuron = 0; neuron < HIDDEN; neuron++) {
    const delta = error * model.output.weights[neuron] * (1 - hidden[neuron] ** 2)
    const layer = model.hidden[neuron]
    for (let index = 0; index < INPUTS; index++) layer.weights[index] -= rate * delta * input[index]
    layer.bias -= rate * delta
    model.output.weights[neuron] -= rate * error * hidden[neuron]
  }
  model.output.bias -= rate * error
}
const score = Array.from({ length: 400 }, (_, index) => {
  const label = index % 2
  return Number((forward(model, sample(label)).probability >= 0.5) === Boolean(label))
}).reduce((sum, hit) => sum + hit, 0)
await writeFile(new URL('../api/slot-model-weights.json', import.meta.url), JSON.stringify(model) + '\n')
console.log(`Wrote SlotNet weights. Synthetic holdout: ${score}/400 (not real-world accuracy).`)
