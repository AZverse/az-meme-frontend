import { age as ageText, price, relativeTime, shortAddress } from "../display";
import type { Token } from "../types";

type Numeric = string | number | null | undefined;

/** The design uses the typographic minus for negative values. */
export const MINUS = "\u2212";

function toNumber(value: Numeric): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Token price: below 1 keeps 4 significant digits ($0.007684, $8.2e-15). */
export function usdPrice(value: Numeric): string {
  const n = toNumber(value);
  if (n === null) return "—";
  const text = price(Math.abs(n));
  return `${n < 0 ? MINUS : ""}$${text}`;
}

function compactNumber(n: number): string {
  const abs = Math.abs(n);
  if (abs === 0) return "0.00";
  // Money below a cent is noise in a list; prices use usdPrice for full precision.
  if (abs < 0.01) return "<0.01";
  if (abs < 1) return abs.toFixed(2);
  if (abs < 1000) return Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(abs);
  return Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: abs < 1_000_000 ? 1 : 2,
  }).format(abs);
}

function withDollar(sign: string, body: string): string {
  return body.startsWith("<") ? `${sign}<$${body.slice(1)}` : `${sign}$${body}`;
}

/** Money in tables and stats: $904, $955.6K, $7.68M. */
export function compactUsd(value: Numeric): string {
  const n = toNumber(value);
  if (n === null) return "—";
  return withDollar(n < 0 ? MINUS : "", compactNumber(n));
}

/** PnL style money with an explicit sign: +$5.72, −$2.45K. */
export function signedUsd(value: Numeric): string {
  const n = toNumber(value);
  if (n === null) return "—";
  return withDollar(n < 0 ? MINUS : n > 0 ? "+" : "", compactNumber(n));
}

/** Percent change with sign and one decimal: +6.2%, −8.8%. */
export function signedPct(value: Numeric, digits = 1): string {
  const n = toNumber(value);
  if (n === null) return "—";
  const fixed = Math.abs(n).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${n < 0 ? MINUS : "+"}${fixed}%`;
}

/** Plain percent share (supply, win rate): 10.98%, 72%. */
export function plainPct(value: Numeric, digits = 2): string {
  const n = toNumber(value);
  if (n === null) return "—";
  return `${Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(n)}%`;
}

export function count(value: Numeric): string {
  const n = toNumber(value);
  if (n === null) return "—";
  return Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(n);
}

/** Ledger balances keep two decimals: 1,280.50. */
export function balance(value: Numeric): string {
  const n = toNumber(value);
  if (n === null) return "—";
  return Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

/** Token quantities: 6,145 / 56.09K / 0.0004123; never a long decimal tail. */
export function tokenAmount(value: Numeric): string {
  const n = toNumber(value);
  if (n === null) return "—";
  const abs = Math.abs(n);
  const sign = n < 0 ? MINUS : "";
  if (abs >= 10_000)
    return `${sign}${Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(abs)}`;
  if (abs !== 0 && abs < 1) return `${sign}${price(abs)}`;
  return `${sign}${Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(abs)}`;
}

export function shortAddr(value: string | null | undefined): string {
  return value ? shortAddress(value) : "—";
}

export function ago(ms: number | null | undefined): string {
  return ms == null || !Number.isFinite(ms) ? "—" : relativeTime(ms);
}

export const tokenAge = ageText;

/** Sign class for up/down coloring; unknown stays neutral. */
export function tone(value: Numeric): "up" | "down" | undefined {
  const n = toNumber(value);
  if (n === null || n === 0) return undefined;
  return n > 0 ? "up" : "down";
}

export function tokenSymbol(token: Pick<Token, "symbol" | "tokenAddress">): string {
  return token.symbol || shortAddress(token.tokenAddress);
}

/** Second line of a market row. On the New tab it carries the launch lifecycle. */
export function marketSubline(
  token: Pick<Token, "name" | "ageSeconds" | "lifecycle">,
  newTab: boolean,
): { text: string; warn: boolean } {
  const age = tokenAge(token.ageSeconds);
  if (newTab) {
    switch (token.lifecycle?.state) {
      case "CURVE":
        return { text: `On curve · ${age}`, warn: false };
      case "NEAR_GRADUATION":
        return { text: "Graduating soon", warn: true };
      case "GRADUATED":
      case "NOT_APPLICABLE":
        return { text: "Graduated", warn: false };
    }
  }
  return { text: `${token.name || "—"} · ${age}`, warn: false };
}

/** Lifecycle badge on the token page; null when the state has no design label. */
export function lifecycleBadge(token: Pick<Token, "lifecycle">): string | null {
  switch (token.lifecycle?.state) {
    case "CURVE":
      return "On curve";
    case "NEAR_GRADUATION":
      return "Graduating soon";
    case "GRADUATED":
      return "Graduated";
    default:
      return null;
  }
}
