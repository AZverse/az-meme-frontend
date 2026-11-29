import { ApiError } from "../api";

const messages: Record<string, string> = {
  MEME_UNAUTHORIZED: "Log in to continue",
  AZ_LOGIN_FAILED: "Login failed. Try again",
  AZ_REQUEST_FAILED: "Login is unreachable. Try again",
  AZ_WALLET_SIGNATURE_INVALID: "Wallet signature was rejected",
  MEME_WALLET_SIGNATURE_INVALID: "Wallet signature was rejected",
  MEME_TRADING_DISABLED: "Trading is not open yet",
  MEME_MAIN_ACCOUNT_EXECUTION_DISABLED: "Trading is not open yet",
  MEME_PRIVATE_ACCOUNT_ENTRY_REQUIRED: "Trading is unavailable on this entry",
  MEME_REFERENCE_UNAVAILABLE: "Not enough liquidity to quote",
  MEME_LOCAL_STATE_UNAVAILABLE: "Market data is syncing. Try again shortly",
  MEME_UNSUPPORTED_POOL_TYPE: "Trading is unavailable for this token",
  MEME_HONEYPOT: "Buying is disabled for this token",
  MEME_QUOTE_EXPIRED: "Quote expired. Try again",
  MEME_ROUTE_STALE: "Price moved. Try again",
  MEME_ATOMIC_PLAN_CHANGED: "Price moved. Try again",
  MEME_FEE_CONFIG_CHANGED: "Fees changed. Try again",
  MEME_QUOTE_REQUEST_MISMATCH: "Quote changed. Try again",
  MEME_ATOMIC_BALANCE_INSUFFICIENT: "Insufficient balance",
  MEME_ATOMIC_SIMULATION_FAILED: "Trade simulation failed",
  MEME_POSITION_INSUFFICIENT: "Sell amount exceeds your balance",
  MEME_OPERATOR_BUSY: "Trading is busy. Try again in a few seconds",
  MEME_EXECUTION_IN_PROGRESS: "Your previous trade is still processing",
  MEME_TREASURY_APPROVAL_PENDING: "Selling is being enabled. Try again in a minute",
  MEME_TREASURY_APPROVAL_REQUIRED: "Buying is temporarily unavailable",
  MEME_MIN_BUY_AMOUNT_USD: "Amount is below the minimum",
  MEME_FORBIDDEN: "Not allowed for this account",
  MEME_RATE_LIMITED: "Too many requests. Try again shortly",
  MEME_REQUEST_TIMEOUT: "Request timed out. Try again",
  MEME_REQUEST_FAILED: "Network error. Try again",
  MEME_INVALID_RESPONSE: "Service unavailable. Try again",
  MEME_INTERNAL_ERROR: "Service unavailable. Try again",
};

export interface ErrorView {
  message: string;
  /** Internal code, kept for the title attribute and support. */
  code?: string;
}

/** Internal error codes become one short human line; the code stays available as a title. */
export function errorView(cause: unknown): ErrorView {
  if (cause instanceof ApiError) {
    const mapped = messages[cause.code];
    if (mapped) return { message: mapped, code: cause.code };
    if (cause.status === 401) return { message: messages.MEME_UNAUTHORIZED!, code: cause.code };
    if (cause.status === 429) return { message: messages.MEME_RATE_LIMITED!, code: cause.code };
    if (cause.status >= 500 || cause.status === 0)
      return { message: messages.MEME_INVALID_RESPONSE!, code: cause.code };
    return { message: "Request failed. Try again", code: cause.code };
  }
  if (cause instanceof DOMException && cause.name === "AbortError")
    return { message: "Request cancelled" };
  if (cause instanceof Error) {
    // Client-side quote checks throw short English sentences; keep them, they are user-facing.
    return { message: cause.message.length <= 90 ? cause.message : "Something went wrong" };
  }
  return { message: "Something went wrong" };
}

export function isUnauthorized(cause: unknown): boolean {
  return cause instanceof ApiError && cause.status === 401;
}
