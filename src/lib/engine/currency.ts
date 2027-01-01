export type PortfolioCurrency = "XOF" | "EUR" | "USD";
export const XOF_PER_EUR = 655.957;
export type FxQuote = { from: PortfolioCurrency; to: PortfolioCurrency; rate: number; date: string; source: string };
export function convertFxRate(from: PortfolioCurrency, to: PortfolioCurrency, usdToEur: number, date: string): FxQuote {
  if (!["XOF","EUR","USD"].includes(from) || !["XOF","EUR","USD"].includes(to)) throw new Error("Devise non autorisée.");
  if (!Number.isFinite(usdToEur) || usdToEur <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Cours FX invalide.");
  let rate = 1;
  if (from !== to) {
    const eurValue = (currency: PortfolioCurrency): number => currency === "EUR" ? 1 : currency === "XOF" ? 1 / XOF_PER_EUR : usdToEur;
    rate = eurValue(from) / eurValue(to);
  }
  if (!Number.isFinite(rate) || rate <= 0) throw new Error("Conversion FX impossible.");
  return { from, to, rate, date, source: from==="XOF"||to==="XOF" ? (from==="USD"||to==="USD" ? "Frankfurter/ECB USD/EUR + parité fixe EUR/XOF (655,957)" : "Parité fixe BCEAO EUR/XOF (655,957)") : "Frankfurter/ECB USD/EUR" };
}
