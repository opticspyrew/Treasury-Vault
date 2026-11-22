export const SCAM_CHOICES: Record<string, readonly string[]> = {
  "Payment Firm": [
    "CashApp",
    "Zelle",
    "GCash",
    "Venmo",
    "PayPal",
    "Apple Pay",
    "Google Pay",
    "Wise",
    "Revolut",
    "Other",
  ],
  Crypto: [
    "Bitcoin (BTC)",
    "Ethereum (ETH)",
    "Tether (USDT)",
    "USD Coin (USDC)",
    "Binance Coin (BNB)",
    "XRP",
    "Solana (SOL)",
    "Dogecoin (DOGE)",
    "Litecoin (LTC)",
    "Tron (TRX)",
    "Cardano (ADA)",
    "Polygon (MATIC)",
    "Other",
  ],
  Giftcard: [
    "Amazon",
    "Apple / iTunes",
    "Google Play",
    "Steam",
    "eBay",
    "Walmart",
    "Target",
    "Visa Gift Card",
    "Mastercard Gift Card",
    "Sephora",
    "Best Buy",
    "Nordstrom",
    "Razer Gold",
    "Nike",
    "Other",
  ],
  "Bank Transfer/ACH": [],
};
export const SCAM_CATEGORIES = Object.keys(SCAM_CHOICES);
const normalize = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
const aliases: Record<string, string> = {
  btc: "Crypto: Bitcoin (BTC)",
  bitcoin: "Crypto: Bitcoin (BTC)",
  usdt: "Crypto: Tether (USDT)",
  tether: "Crypto: Tether (USDT)",
  trx: "Crypto: Tron (TRX)",
  tron: "Crypto: Tron (TRX)",
  "cash app": "Payment Firm: CashApp",
  cashapp: "Payment Firm: CashApp",
  apple: "Giftcard: Apple / iTunes",
  itunes: "Giftcard: Apple / iTunes",
  steam: "Giftcard: Steam",
};
for (const [category, details] of Object.entries(SCAM_CHOICES)) {
  aliases[normalize(category)] = category;
  for (const detail of details) {
    const full = `${category}: ${detail}`;
    aliases[normalize(full)] = full;
    if (detail !== "Other") aliases[normalize(detail)] = full;
  }
}
export function buildScammedViaLabel(category: string, detail = "") {
  return category === "Other"
    ? detail
    : detail
      ? `${category}: ${detail}`
      : category;
}
export function parseScammedVia(value?: string | null) {
  const raw = value ?? "";
  const key = normalize(raw);
  const canonical = Object.hasOwn(aliases, key) ? aliases[key] : undefined;
  if (!canonical) return { category: "Other", detail: raw, raw, known: false };
  const [category, ...detail] = canonical.split(": ");
  return { category, detail: detail.join(": "), raw, known: true };
}
export function scamBrand(value?: string | null): string | null {
  const p = parseScammedVia(value);
  if (!p.known) return null;
  const map: Record<string, string> = {
    "Bitcoin (BTC)": "bitcoin",
    "Tether (USDT)": "tether",
    "Tron (TRX)": "tron",
    "Apple / iTunes": "apple",
    Steam: "steam",
    CashApp: "cashapp",
    Zelle: "zelle",
    GCash: "gcash",
    "USD Coin (USDC)": "usdc",
    Sephora: "sephora",
    "Best Buy": "bestbuy",
    Nordstrom: "nordstrom",
    Walmart: "walmart",
    Target: "target",
    "Visa Gift Card": "visa",
    "Mastercard Gift Card": "mastercard",
    "Razer Gold": "razer",
    Nike: "nike",
    eBay: "ebay",
    "Ethereum (ETH)": "ethereum",
    PayPal: "paypal",
    Venmo: "venmo",
    Wise: "wise",
    Revolut: "revolut",
    "Google Pay": "googlepay",
    "Apple Pay": "applepay",
    Amazon: "amazon",
    "Google Play": "googleplay",
    "Dogecoin (DOGE)": "dogecoin",
    "Litecoin (LTC)": "litecoin",
    "Solana (SOL)": "solana",
    "Cardano (ADA)": "cardano",
    "Binance Coin (BNB)": "binance",
    XRP: "xrp",
    "Polygon (MATIC)": "polygon",
  };
  return map[p.detail] ?? null;
}
