import type { AccountTransaction } from "./types";

type Numeric = string | number | null | undefined;
const missing = (value: Numeric) =>
  value === null || value === undefined || value === "" || !Number.isFinite(Number(value));
export function amount(value: Numeric): string {
  if (missing(value)) return "—";
  const n = Number(value);
  if (n !== 0 && Math.abs(n) < 1) return price(value);
  return Intl.NumberFormat("en-US", {
    notation: Math.abs(n) >= 100_000 ? "compact" : "standard",
    maximumSignificantDigits: 6,
  }).format(n);
}
// Shared USD/price display only; source values and quote terms remain unchanged.
export function price(value: Numeric): string {
  if (missing(value)) return "—";
  const n = Number(value);
  if (n === 0 || Math.abs(n) >= 1)
    return Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n);
  const rounded = Number(n.toPrecision(4));
  const plain = Intl.NumberFormat("en-US", { maximumSignificantDigits: 4 }).format(rounded);
  return (plain.split(".")[1]?.length ?? 0) <= 12 ? plain : rounded.toExponential();
}
export function money(value: Numeric): string {
  const formatted = price(value);
  return formatted === "—" ? formatted : `$${formatted}`;
}
export function compactMoney(value: Numeric): string {
  if (missing(value)) return "—";
  if (Math.abs(Number(value)) < 1000) return money(value);
  // At most four significant digits and two decimals: $955.6K, $9.83K, $7.68M.
  const [significant, fixed] = [{ maximumSignificantDigits: 4 }, { maximumFractionDigits: 2 }].map(
    (digits) =>
      Intl.NumberFormat("en-US", { notation: "compact", ...digits }).format(Number(value)),
  );
  return `$${significant!.length <= fixed!.length ? significant : fixed}`;
}
/** Price moves and PnL ratios: always signed, one decimal ("+6.2%", "-8.8%"). */
export function change(value: Numeric): string {
  if (missing(value)) return "—";
  const n = Number(value);
  const fixed = Math.abs(n).toLocaleString("en-US", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return `${n > 0 && fixed !== "0.0" ? "+" : n < 0 && fixed !== "0.0" ? "-" : ""}${fixed}%`;
}
/** Signed USD amount for PnL ("+$2K", "-$14.6"). */
export function signedMoney(value: Numeric): string {
  const formatted = compactMoney(value);
  if (formatted === "—") return formatted;
  const n = Number(value);
  return n > 0 ? `+${formatted}` : n < 0 ? `-${formatted.replace("-", "")}` : formatted;
}
export function count(value: Numeric): string {
  if (missing(value)) return "—";
  return Number(value).toLocaleString("en-US", { maximumFractionDigits: 0 });
}
export function percent(value: Numeric): string {
  const formatted = price(value);
  return formatted === "—" ? formatted : `${formatted}%`;
}
export function shortAddress(value: string): string {
  return `${value.slice(0, 6)}…${value.slice(-4)}`;
}
export function safeUrl(value: string | null | undefined): string | undefined {
  if (!value || !/^https?:\/\//i.test(value)) return undefined;
  try {
    return new URL(value).href;
  } catch {
    return undefined;
  }
}
export function relativeTime(ms: number): string {
  return age(Math.max(0, Math.floor((Date.now() - ms) / 1000)));
}
export function age(seconds: number | null | undefined): string {
  if (seconds == null) return "—";
  return seconds < 60
    ? `${seconds}s`
    : seconds < 3600
      ? `${Math.floor(seconds / 60)}m`
      : seconds < 86400
        ? `${Math.floor(seconds / 3600)}h`
        : `${Math.floor(seconds / 86400)}d`;
}

/** Wallet trade timestamps are Unix milliseconds; retain the remaining hours/minutes. */
export function walletTradeTime(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return "—";
  const seconds = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (seconds < 60) return `${seconds} ${seconds === 1 ? "second" : "seconds"}`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}min`;
  const hours = Math.floor(minutes / 60);
  const remainder = `${hours % 24}h ${minutes % 60}min`;
  return hours < 24 ? remainder : `${Math.floor(hours / 24)}d ${remainder}`;
}
/** Text colour for a signed value: red below zero, green otherwise, none when missing. */
export function signClass(value: Numeric): "negative" | "positive" | undefined {
  return value == null ? undefined : Number(value) < 0 ? "negative" : "positive";
}
export function executionStatusLabel(status: AccountTransaction["status"]): string {
  return status === "CONFIRMED" ? "Filled" : status === "FAILED" ? "Failed" : "Processing";
}
