export const KIT = Object.freeze({
  code: 'RR-001',
  name: 'USB-C Travel Kit',
  parts: [
    { id: 'adapter', label: '65W wall adapter', position: 'Left', bit: 1 },
    { id: 'cable', label: 'USB-C cable', position: 'Center', bit: 2 },
    { id: 'pouch', label: 'Travel pouch', position: 'Right', bit: 4 },
  ],
})

export const PART_STATES = ['present', 'missing', 'uncertain']

export function interpretParts(parts, model) {
  const normalized = KIT.parts.map(({ id, label, bit }) => {
    const state = parts[id]
    return { id, label, bit, state: PART_STATES.includes(state) ? state : 'uncertain' }
  })
  const masks = normalized.reduce((acc, part) => ({
    knownMask: acc.knownMask | (part.state !== 'uncertain' ? part.bit : 0),
    presentMask: acc.presentMask | (part.state === 'present' ? part.bit : 0),
  }), { knownMask: 0, presentMask: 0 })
  const verdict = normalized.some(({ state }) => state === 'missing') ? 'incomplete'
    : normalized.every(({ state }) => state === 'present') ? 'complete' : 'review'
  return { parts: normalized.map(({ bit, ...part }) => part), ...masks, verdict, model }
}
