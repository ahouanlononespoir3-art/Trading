export type EngineId = "DERIV" | "QUANT_1";
export type PortfolioCurrency = "XOF" | "EUR" | "USD";
export type PositionSide = "BUY" | "SELL";
export type PositionStatus = "OPEN" | "CLOSED_TP" | "CLOSED_SL" | "CLOSED_OTHER";

/** Position sizing is supplied by the engine risk manager; this module never chooses quantity. */
export type RiskAllocation = {
  quantity: number;
  riskBudget: number;
  riskPercent: number;
  pointValue: number;
};
export type VirtualPosition = {
  id: string;
  engineId: EngineId;
  signalId: string;
  symbol: string;
  side: PositionSide;
  entry: number;
  stopLoss: number;
  takeProfit: number;
  quantity: number;
  riskBudget: number;
  riskPercent: number;
  pointValue: number;
  openedAt: string;
  status: PositionStatus;
  currentPrice: number;
  floatingPnl: number;
  closePrice?: number;
  closedAt?: string;
  realizedPnl?: number;
};
export type VirtualPortfolio = {
  engineId: EngineId;
  initialCapital: number;
  currency: PortfolioCurrency;
  realizedPnl: number;
  openPositions: VirtualPosition[];
  closedPositions: VirtualPosition[];
};
export type PortfolioSummary = {
  initialCapital: number;
  realizedPnl: number;
  equity: number;
  openCount: number;
  floatingPnl: number;
  currency: PortfolioCurrency;
};
const validCurrency = (value: string): value is PortfolioCurrency =>
  value === "XOF" || value === "EUR" || value === "USD";
export function createVirtualPortfolio(engineId: EngineId, initialCapital: number, currency: PortfolioCurrency): VirtualPortfolio {
  if (!Number.isFinite(initialCapital) || initialCapital <= 0 || !validCurrency(currency)) throw new Error("Capital ou devise invalide.");
  return { engineId, initialCapital, currency, realizedPnl: 0, openPositions: [], closedPositions: [] };
}
export function changePortfolioCurrency(portfolio: VirtualPortfolio, currency: PortfolioCurrency): VirtualPortfolio {
  if (!validCurrency(currency)) throw new Error("Devise non autorisée.");
  // Never relabel balances or positions: a verified FX conversion is required.
  if (currency === portfolio.currency) return portfolio;
  throw new Error("Conversion FX vérifiée requise avant tout changement de devise.");
}
export function addConfirmedSignal(portfolio: VirtualPortfolio, input: {
  engineId: EngineId; signalId: string; symbol: string; side: PositionSide;
  entry: number; stopLoss: number; takeProfit: number; allocation: RiskAllocation;
  openedAt: string; currentPrice?: number;
}): VirtualPortfolio {
  if (input.engineId !== portfolio.engineId) throw new Error("Isolation moteur violée.");
  if (!input.signalId || portfolio.openPositions.some(p => p.signalId === input.signalId) ||
      portfolio.closedPositions.some(p => p.signalId === input.signalId)) return portfolio;
  const { entry, stopLoss, takeProfit, allocation } = input;
  if (![entry, stopLoss, takeProfit, allocation.quantity, allocation.riskBudget, allocation.riskPercent, allocation.pointValue].every(Number.isFinite) ||
      entry <= 0 || stopLoss <= 0 || takeProfit <= 0 || allocation.quantity <= 0 || allocation.riskBudget <= 0 || allocation.pointValue <= 0 ||
      (input.side === "BUY" ? !(stopLoss < entry && takeProfit > entry) : !(stopLoss > entry && takeProfit < entry))) {
    throw new Error("Signal ou allocation du moteur de risque invalide.");
  }
  const currentPrice = input.currentPrice ?? entry;
  const position: VirtualPosition = {
    id: input.signalId, engineId: input.engineId, signalId: input.signalId, symbol: input.symbol,
    side: input.side, entry, stopLoss, takeProfit, quantity: allocation.quantity,
    riskBudget: allocation.riskBudget, riskPercent: allocation.riskPercent, pointValue: allocation.pointValue,
    openedAt: input.openedAt, status: "OPEN", currentPrice,
    floatingPnl: calculatePnl(input.side, entry, currentPrice, allocation.quantity, allocation.pointValue),
  };
  return { ...portfolio, openPositions: [...portfolio.openPositions, position] };
}
export function calculatePnl(side: PositionSide, entry: number, price: number, quantity: number, pointValue: number): number {
  const direction = side === "BUY" ? 1 : -1;
  return (price - entry) * direction * quantity * pointValue;
}
export function markPositions(portfolio: VirtualPortfolio, quotes: Record<string, number>): VirtualPortfolio {
  return { ...portfolio, openPositions: portfolio.openPositions.map(p => {
    const price = quotes[p.symbol];
    if (!Number.isFinite(price) || price <= 0) return p;
    return { ...p, currentPrice: price, floatingPnl: calculatePnl(p.side, p.entry, price, p.quantity, p.pointValue) };
  }) };
}
export function closeAtTarget(portfolio: VirtualPortfolio, positionId: string, price: number, closedAt: string, reason: "TP" | "SL" | "OTHER"): VirtualPortfolio {
  const position = portfolio.openPositions.find(p => p.id === positionId);
  if (!position) return portfolio;
  if (!Number.isFinite(price) || price <= 0) throw new Error("Prix de clôture invalide.");
  const realizedPnl = calculatePnl(position.side, position.entry, price, position.quantity, position.pointValue);
  const closed: VirtualPosition = { ...position, currentPrice: price, closePrice: price, closedAt, realizedPnl,
    floatingPnl: 0, status: reason === "TP" ? "CLOSED_TP" : reason === "SL" ? "CLOSED_SL" : "CLOSED_OTHER" };
  return { ...portfolio, realizedPnl: portfolio.realizedPnl + realizedPnl,
    openPositions: portfolio.openPositions.filter(p => p.id !== positionId),
    closedPositions: [closed, ...portfolio.closedPositions] };
}
export function summarizePortfolio(portfolio: VirtualPortfolio): PortfolioSummary {
  const floatingPnl = portfolio.openPositions.reduce((sum, p) => sum + p.floatingPnl, 0);
  return { initialCapital: portfolio.initialCapital, realizedPnl: portfolio.realizedPnl,
    equity: portfolio.initialCapital + portfolio.realizedPnl + floatingPnl,
    openCount: portfolio.openPositions.length, floatingPnl, currency: portfolio.currency };
}
