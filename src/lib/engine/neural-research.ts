import type { MarketCandle } from "./types";

export type NeuralResearchResult = {
  status: "COMPLETED" | "INSUFFICIENT_DATA";
  architecture: number[];
  trainSamples: number;
  validationSamples: number;
  testSamples: number;
  brierScore: number | null;
  baselineBrierScore: number | null;
  accuracyPercent: number | null;
  relativeBrierImprovementPercent: number | null;
  approvedForResearch: boolean;
  epochsTrained: number;
  bestValidationBrier: number | null;
  hiddenNeuronActivations: number[] | null;
  layerActivations: number[][] | null;
  layerParameters: Array<{ weights: number[][]; biases: number[] }> | null;
  limitations: string[];
};

type Sample = { x: number[]; y: number };
type DenseLayer = { weights: number[][]; biases: number[] };
const FEATURES = 6;
const HIDDEN = [16, 12, 8];
const LIMITATIONS = [
  "Réseau neuronal dense MLP entraîné localement dans le navigateur ; aucun poids n'est partagé avec le projet de base.",
  "Séparation chronologique 60/20/20 ; normalisation ajustée exclusivement sur le segment d'apprentissage.",
  "Early stopping basé sur le segment validation ; le test final n'est jamais consulté pendant l'entraînement.",
  "Cible = direction de la bougie suivante ; ce n'est pas une stratégie de trading ni une espérance de gain.",
  "Pas de frais réels, latence, slippage, changements de régime, dépendance inter-marchés ou contraintes de contrat.",
  "Un seul historique et une seule période ne suffisent pas à établir une robustesse hors régime.",
  "L'approbation est un filtre expérimental Brier >= 2 % contre baseline, pas une preuve de rentabilité."
];

const sigmoid = (x: number) => 1 / (1 + Math.exp(-Math.max(-25, Math.min(25, x))));
function features(c: MarketCandle[], i: number): number[] {
  const close = c[i].close;
  const returns = c.slice(i - 10, i + 1).slice(1).map((v, j) => v.close / c[i - 10 + j].close - 1);
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const vol = Math.sqrt(returns.reduce((a, b) => a + (b - mean) ** 2, 0) / returns.length);
  const high = Math.max(...c.slice(i - 9, i + 1).map(v => v.high));
  const low = Math.min(...c.slice(i - 9, i + 1).map(v => v.low));
  const range = Math.max(high - low, close * 1e-10);
  const candleRange = Math.max(c[i].high - c[i].low, close * 1e-10);
  return [
    (close / c[i - 1].close - 1) * 100,
    (close / c[i - 3].close - 1) * 100,
    (close / c[i - 8].close - 1) * 100,
    vol * 100,
    (close - low) / range - 0.5,
    (c[i].close - c[i].open) / candleRange
  ];
}
function makeSamples(c: MarketCandle[]): Sample[] {
  const out: Sample[] = [];
  for (let i = 20; i < c.length - 1; i++) out.push({ x: features(c, i), y: c[i + 1].close > c[i].close ? 1 : 0 });
  return out;
}
function validCandles(c: MarketCandle[]): boolean {
  return Array.isArray(c) && c.length >= 300 && c.every((v, i) =>
    !!v && Number.isSafeInteger(v.epoch) && [v.open, v.high, v.low, v.close].every(Number.isFinite) &&
    v.open > 0 && v.low > 0 && v.close > 0 && v.high >= Math.max(v.open, v.low, v.close) &&
    v.low <= Math.min(v.open, v.high, v.close) && (i === 0 || v.epoch > c[i - 1].epoch));
}
function initNetwork(seed = 73): DenseLayer[] {
  let state = seed >>> 0;
  const random = () => { state = (1664525 * state + 1013904223) >>> 0; return state / 4294967296; };
  const sizes = [FEATURES, ...HIDDEN, 1];
  return sizes.slice(1).map((out, index) => {
    const input = sizes[index], limit = Math.sqrt(6 / (input + out));
    return { weights: Array.from({ length: out }, () => Array.from({ length: input }, () => (random() * 2 - 1) * limit)), biases: Array(out).fill(0) };
  });
}
function forward(net: DenseLayer[], input: number[]): number[][] {
  const activations = [input];
  for (let l = 0; l < net.length; l++) {
    const z = net[l].weights.map((weights, j) => net[l].biases[j] + weights.reduce((sum, w, k) => sum + w * activations[l][k], 0));
    activations.push(z.map((value, j) => l === net.length - 1 ? sigmoid(value) : Math.tanh(value)));
  }
  return activations;
}
function predict(net: DenseLayer[], x: number[]): number { return forward(net, x).at(-1)![0]; }
function score(net: DenseLayer[], data: Sample[]): number {
  return data.reduce((sum, row) => sum + (predict(net, row.x) - row.y) ** 2, 0) / data.length;
}
function trainEpoch(net: DenseLayer[], data: Sample[], means: number[], scales: number[], rate: number): void {
  const gradW = net.map(layer => layer.weights.map(row => row.map(() => 0)));
  const gradB = net.map(layer => layer.biases.map(() => 0));
  for (const sample of data) {
    const x = sample.x.map((v, i) => (v - means[i]) / scales[i]);
    const a = forward(net, x);
    const deltas: number[][] = Array(net.length);
    const last = net.length - 1;
    deltas[last] = [a[last + 1][0] - sample.y];
    for (let l = last - 1; l >= 0; l--) {
      deltas[l] = net[l].biases.map((_, j) => {
        const propagated = net[l + 1].weights.reduce((sum, row, k) => sum + row[j] * deltas[l + 1][k], 0);
        return propagated * (1 - a[l + 1][j] ** 2);
      });
    }
    for (let l = 0; l < net.length; l++) {
      for (let j = 0; j < net[l].biases.length; j++) {
        gradB[l][j] += deltas[l][j];
        for (let k = 0; k < net[l].weights[j].length; k++) gradW[l][j][k] += deltas[l][j] * a[l][k];
      }
    }
  }
  const n = data.length;
  for (let l = 0; l < net.length; l++) for (let j = 0; j < net[l].biases.length; j++) {
    net[l].biases[j] -= rate * gradB[l][j] / n;
    for (let k = 0; k < net[l].weights[j].length; k++) {
      const w = net[l].weights[j][k];
      net[l].weights[j][k] -= rate * (gradW[l][j][k] / n + 0.001 * w);
    }
  }
}

/** Deterministic MLP research only; no live signal or order integration. */
export function runNeuralResearch(candles: MarketCandle[]): NeuralResearchResult {
  const base = {
    architecture: [FEATURES, ...HIDDEN, 1], trainSamples: 0, validationSamples: 0, testSamples: 0,
    brierScore: null as number | null, baselineBrierScore: null as number | null,
    accuracyPercent: null as number | null, relativeBrierImprovementPercent: null as number | null,
    approvedForResearch: false, epochsTrained: 0, bestValidationBrier: null as number | null,
    hiddenNeuronActivations: null as number[] | null, layerActivations: null as number[][] | null, layerParameters: null as Array<{ weights: number[][]; biases: number[] }> | null, limitations: LIMITATIONS
  };
  if (!validCandles(candles)) return { ...base, status: "INSUFFICIENT_DATA" };
  const samples = makeSamples(candles);
  if (samples.some(sample => sample.x.some(value => !Number.isFinite(value)))) return { ...base, status: "INSUFFICIENT_DATA" };
  const trainEnd = Math.floor(samples.length * .6), valEnd = Math.floor(samples.length * .8);
  const train = samples.slice(0, trainEnd), validation = samples.slice(trainEnd, valEnd), test = samples.slice(valEnd);
  if (train.length < 120 || validation.length < 40 || test.length < 40) return { ...base, status: "INSUFFICIENT_DATA" };
  const means = Array.from({ length: FEATURES }, (_, j) => train.reduce((s, v) => s + v.x[j], 0) / train.length);
  const scales = Array.from({ length: FEATURES }, (_, j) => Math.max(1e-8, Math.sqrt(train.reduce((s, v) => s + (v.x[j] - means[j]) ** 2, 0) / train.length)));
  const net = initNetwork();
  let best = initNetwork(), bestScore = Infinity, bestEpoch = 0, stale = 0;
  const normalizedTrain = train.map(row => ({ ...row, x: row.x.map((v, i) => (v - means[i]) / scales[i]) }));
  for (let epoch = 1; epoch <= 180; epoch++) {
    trainEpoch(net, normalizedTrain, Array(FEATURES).fill(0), Array(FEATURES).fill(1), .035);
    const validationScore = score(net, validation.map(row => ({ ...row, x: row.x.map((v, i) => (v - means[i]) / scales[i]) })));
    if (validationScore < bestScore - 1e-6) {
      bestScore = validationScore; best = net.map(layer => ({ weights: layer.weights.map(row => [...row]), biases: [...layer.biases] })); bestEpoch = epoch; stale = 0;
    } else if (++stale >= 18) break;
  }
  if (!Number.isFinite(bestScore) || bestEpoch === 0 || best.some(layer => layer.biases.some(v => !Number.isFinite(v)) || layer.weights.some(row => row.some(v => !Number.isFinite(v))))) return { ...base, status: "INSUFFICIENT_DATA" };
  const normalizedTest = test.map(row => ({ ...row, x: row.x.map((v, i) => (v - means[i]) / scales[i]) }));
  const brier = score(best, normalizedTest);
  const prevalence = train.reduce((sum, row) => sum + row.y, 0) / train.length;
  const baseline = test.reduce((sum, row) => sum + (prevalence - row.y) ** 2, 0) / test.length;
  const accuracy = normalizedTest.reduce((sum, row) => sum + (Number(predict(best, row.x) >= .5) === row.y ? 1 : 0), 0) / test.length * 100;
  const improvement = baseline > 0 ? (baseline - brier) / baseline * 100 : null;
  // Inspect the newest closed candle, not the penultimate labeled sample.
  const latestFeatures = features(candles, candles.length - 1);
  if (latestFeatures.some(value => !Number.isFinite(value))) return { ...base, status: "INSUFFICIENT_DATA" };
  const last = latestFeatures.map((v, i) => (v - means[i]) / scales[i]);
  return {
    status: "COMPLETED", ...base, trainSamples: train.length, validationSamples: validation.length, testSamples: test.length,
    brierScore: brier, baselineBrierScore: baseline, accuracyPercent: accuracy,
    relativeBrierImprovementPercent: improvement, approvedForResearch: improvement !== null && improvement >= 2,
    epochsTrained: bestEpoch, bestValidationBrier: bestScore,
    hiddenNeuronActivations: forward(best, last)[1], layerActivations: forward(best, last), layerParameters: best.map(layer => ({ weights: layer.weights.map(row => [...row]), biases: [...layer.biases] }))
  };
}
