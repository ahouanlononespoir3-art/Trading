import type { MarketCandle } from "./types";

export type QuantMlResearchResult = {
  status: "COMPLETED" | "INSUFFICIENT_DATA";
  trainSamples: number;
  tuningSamples: number;
  testSamples: number;
  brierScore: number | null;
  baselineBrierScore: number | null;
  accuracyPercent: number | null;
  relativeBrierImprovementPercent: number | null;
  approvedForResearch: boolean;
  featureNames: string[];
  limitations: string[];
};

type Sample = { features: number[]; target: number };
const FEATURE_NAMES = ["momentum_1", "momentum_3", "momentum_8", "return_volatility_10", "range_position_10"];
const LIMITATIONS = [
  "Modèle logistique de recherche, pas un réseau neuronal profond ni un système autonome d'exécution.",
  "La séparation est strictement chronologique : apprentissage 60 %, calibration descriptive 20 %, test final 20 %.",
  "Les variables sont calculées uniquement avec les bougies disponibles au moment de chaque observation ; la cible est la direction de la bougie suivante.",
  "Le test final n'est pas utilisé pour entraîner les poids ni sélectionner les paramètres.",
  "Les bougies synthétiques peuvent présenter des propriétés statistiques non stationnaires ; une validation sur plusieurs périodes et régimes est nécessaire.",
  "Aucun coût d'exécution, latence, spread, glissement ou corrélation inter-marchés n'est modélisé.",
  "Le seuil d'approbation est un filtre de recherche sur le Brier score, pas une garantie de rentabilité ni une autorisation de trading."
];

function sigmoid(value: number): number {
  const clipped = Math.max(-30, Math.min(30, value));
  return 1 / (1 + Math.exp(-clipped));
}

function makeSamples(candles: MarketCandle[]): Sample[] {
  const samples: Sample[] = [];
  for (let i = 20; i < candles.length - 1; i++) {
    const closes = candles.slice(i - 10, i + 1).map(c => c.close);
    const returns = closes.slice(1).map((value, index) => (value / closes[index] - 1) * 100);
    const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
    const variance = returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / returns.length;
    const high = Math.max(...candles.slice(i - 9, i + 1).map(c => c.high));
    const low = Math.min(...candles.slice(i - 9, i + 1).map(c => c.low));
    const range = Math.max(high - low, candles[i].close * 1e-10);
    samples.push({
      features: [
        (candles[i].close / candles[i - 1].close - 1) * 100,
        (candles[i].close / candles[i - 3].close - 1) * 100,
        (candles[i].close / candles[i - 8].close - 1) * 100,
        Math.sqrt(variance),
        (candles[i].close - low) / range - 0.5,
      ],
      target: candles[i + 1].close > candles[i].close ? 1 : 0,
    });
  }
  return samples;
}

/**
 * Deterministic logistic-regression research model with chronological holdout.
 * It never feeds its output into live candidates or the execution gateway.
 */
export function runQuantMlResearch(candles: MarketCandle[]): QuantMlResearchResult {
  const base = {
    trainSamples: 0, tuningSamples: 0, testSamples: 0,
    brierScore: null as number | null, baselineBrierScore: null as number | null,
    accuracyPercent: null as number | null, relativeBrierImprovementPercent: null as number | null,
    approvedForResearch: false, featureNames: FEATURE_NAMES, limitations: LIMITATIONS,
  };
  if (!Array.isArray(candles) || candles.length < 250 ||
      candles.some((c, i) => !c || !Number.isSafeInteger(c.epoch) ||
        ![c.open, c.high, c.low, c.close].every(Number.isFinite) ||
        c.open <= 0 || c.close <= 0 || c.low <= 0 ||
        c.high < Math.max(c.open, c.close, c.low) ||
        c.low > Math.min(c.open, c.close, c.high) ||
        (i > 0 && c.epoch <= candles[i - 1].epoch))) {
    return { ...base, status: "INSUFFICIENT_DATA" };
  }
  const samples = makeSamples(candles);
  const trainEnd = Math.floor(samples.length * 0.6);
  const tuneEnd = Math.floor(samples.length * 0.8);
  const train = samples.slice(0, trainEnd);
  const tuning = samples.slice(trainEnd, tuneEnd);
  const test = samples.slice(tuneEnd);
  if (train.length < 100 || tuning.length < 30 || test.length < 30) {
    return { ...base, status: "INSUFFICIENT_DATA" };
  }

  const featureCount = FEATURE_NAMES.length;
  const means = Array.from({ length: featureCount }, (_, j) =>
    train.reduce((sum, sample) => sum + sample.features[j], 0) / train.length);
  const scales = Array.from({ length: featureCount }, (_, j) => {
    const variance = train.reduce((sum, sample) => sum + (sample.features[j] - means[j]) ** 2, 0) / train.length;
    return Math.max(Math.sqrt(variance), 1e-8);
  });
  const normalize = (sample: Sample) => sample.features.map((value, j) => (value - means[j]) / scales[j]);
  const xTrain = train.map(normalize);
  const prevalence = train.reduce((sum, sample) => sum + sample.target, 0) / train.length;
  let weights = Array.from({ length: featureCount }, () => 0);
  let bias = Math.log(Math.max(1e-4, Math.min(1 - 1e-4, prevalence)) / Math.max(1e-4, 1 - prevalence));
  const learningRate = 0.035;
  const regularization = 0.02;
  for (let epoch = 0; epoch < 160; epoch++) {
    const gradients = Array.from({ length: featureCount }, () => 0);
    let biasGradient = 0;
    for (let i = 0; i < train.length; i++) {
      const score = bias + xTrain[i].reduce((sum, value, j) => sum + value * weights[j], 0);
      const error = sigmoid(score) - train[i].target;
      biasGradient += error;
      for (let j = 0; j < featureCount; j++) gradients[j] += error * xTrain[i][j];
    }
    bias -= learningRate * biasGradient / train.length;
    weights = weights.map((weight, j) => weight - learningRate * (gradients[j] / train.length + regularization * weight));
  }

  const predict = (sample: Sample) => sigmoid(bias + normalize(sample).reduce((sum, value, j) => sum + value * weights[j], 0));
  // The calibration slice is deliberately evaluated but not used to refit weights
  // or tune a decision threshold, keeping the final test untouched.
  const tuningPredictions = tuning.map(predict);
  if (tuningPredictions.some(value => !Number.isFinite(value))) return { ...base, status: "INSUFFICIENT_DATA" };
  const predictions = test.map(predict);
  const brier = predictions.reduce((sum, probability, i) => sum + (probability - test[i].target) ** 2, 0) / test.length;
  const baseline = test.reduce((sum, sample) => sum + (prevalence - sample.target) ** 2, 0) / test.length;
  const accuracy = predictions.reduce((sum, probability, i) => sum + (Number(probability >= 0.5) === test[i].target ? 1 : 0), 0) / test.length * 100;
  const improvement = baseline > 0 ? (baseline - brier) / baseline * 100 : null;
  return {
    status: "COMPLETED", ...base,
    trainSamples: train.length, tuningSamples: tuning.length, testSamples: test.length,
    brierScore: brier, baselineBrierScore: baseline, accuracyPercent: accuracy,
    relativeBrierImprovementPercent: improvement,
    approvedForResearch: improvement !== null && improvement >= 2 && test.length >= 30,
  };
}
