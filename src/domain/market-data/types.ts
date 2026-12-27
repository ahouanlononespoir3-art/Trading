/** Canonical, framework-independent market-data contracts shared by the web app and workers. */
export type TimeframeCode = "M1" | "M15" | "H1" | "H4" | "D1";

export const TIMEFRAMES: ReadonlyArray<{ code: TimeframeCode; seconds: number; label: string }> = [
  { code: "M1", seconds: 60, label: "1 minute" },
  { code: "M15", seconds: 900, label: "15 minutes" },
  { code: "H1", seconds: 3_600, label: "1 hour" },
  { code: "H4", seconds: 14_400, label: "4 hours" },
  { code: "D1", seconds: 86_400, label: "1 day" },
];

export type MarketCandle = {
  epoch: number;
  open: number;
  high: number;
  low: number;
  close: number;
};

export type MarketQuote = {
  symbol: string;
  price: number;
  sourceEpoch: number;
  receivedAtEpoch: number;
};

export type MarketInstrument = {
  symbol: string;
  displayName: string;
  market: string;
  submarket?: string;
  isTradingSuspended?: boolean;
};

export type MarketDataState =
  | "DISCONNECTED"
  | "CONNECTING"
  | "LIVE"
  | "STALE"
  | "INCOMPLETE"
  | "ERROR";
