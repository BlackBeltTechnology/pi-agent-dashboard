/**
 * Streaming sample-rate conversion to 16 kHz (windowed sinc, low-passed below the
 * new Nyquist frequency). Browsers open microphones at 44.1 or 48 kHz and not all
 * convert by themselves. See change: add-dictation-plugin.
 */
import { SAMPLE_RATE } from "./source.js";

const ZERO_CROSSINGS = 16;
/** Share of the target Nyquist band kept; the rest is the filter's roll-off. */
const CUTOFF = 0.92;

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

export function createResampler(inputRate: number): (input: Float32Array) => Float32Array {
  if (inputRate === SAMPLE_RATE) return (input) => input.slice();
  const g = gcd(inputRate, SAMPLE_RATE);
  const up = SAMPLE_RATE / g;
  const down = inputRate / g;
  const cutoff = CUTOFF * Math.min(1, SAMPLE_RATE / inputRate);
  const half = Math.ceil(ZERO_CROSSINGS / cutoff);

  /** One kernel per fractional position; there are `up` of them. */
  const kernels = Array.from({ length: up }, (_, phase) => {
    const kernel = new Float32Array(2 * half);
    let sum = 0;
    for (let i = 0; i < kernel.length; i++) {
      const x = i - half + 1 - phase / up;
      const window = Math.abs(x) >= half ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * x) / half);
      const sinc = x === 0 ? 1 : Math.sin(Math.PI * cutoff * x) / (Math.PI * cutoff * x);
      kernel[i] = sinc * window;
      sum += kernel[i]!;
    }
    return kernel.map((v) => v / sum);
  });

  /** Input not yet fully used; starts with silence, so output 0 lines up with input 0. */
  let tail = new Float32Array(half - 1);
  let index = 0;
  let phase = 0;
  return (input) => {
    const data = new Float32Array(tail.length + input.length);
    data.set(tail);
    data.set(input, tail.length);
    const out: number[] = [];
    while (index + 2 * half <= data.length) {
      const kernel = kernels[phase]!;
      let acc = 0;
      for (let i = 0; i < kernel.length; i++) acc += data[index + i]! * kernel[i]!;
      out.push(acc);
      phase += down;
      index += Math.floor(phase / up);
      phase %= up;
    }
    const keep = Math.min(index, data.length);
    tail = data.slice(keep);
    index -= keep;
    return Float32Array.from(out);
  };
}
