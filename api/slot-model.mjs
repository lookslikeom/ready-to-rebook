export const INPUT_SIDE = 10
export const INPUTS = INPUT_SIDE * INPUT_SIDE
export const HIDDEN = 12
const sigmoid = (value) => 1 / (1 + Math.exp(-value))

export function forward(model, input) {
  const hidden = model.hidden.map(({ weights, bias }) =>
    Math.tanh(weights.reduce((sum, weight, index) => sum + weight * input[index], bias)))
  const probability = sigmoid(hidden.reduce((sum, activation, index) =>
    sum + activation * model.output.weights[index], model.output.bias))
  return { hidden, probability }
}
