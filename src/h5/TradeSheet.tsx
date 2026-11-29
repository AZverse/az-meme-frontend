import { useCallback, useEffect, useRef, useState } from "react";
import { formatUnits } from "viem";
import { memeApi } from "../api";
import {
  compareAmounts,
  preparationInput,
  requirePreparedQuote,
  type QuoteRequest,
  type ValidQuote,
} from "../quote-flow";
import { forgetExecution, pollTransactionUntilTerminal } from "../transaction-tracker";
import type { AccountTransaction } from "../types";
import { errorView, type ErrorView } from "./errors";
import { balance, tokenAmount } from "./format";
import { usdgAvailable, useSession } from "./session";
import { KV, Sheet } from "./ui";

export interface TradeTarget {
  tokenAddress: string;
  symbol: string;
  decimals?: number | null;
}

const decimalPattern = /^\d+(?:\.\d+)?$/;
const buyPresets = ["25", "50", "100", "250"];
const sellPresets = [25, 50, 75, 100];

/** Share of a decimal balance without float rounding; precision follows the token decimals. */
export function shareOf(available: string, pct: number, decimals?: number | null): string {
  const [whole, fraction = ""] = available.split(".");
  const precision = Math.max(fraction.length, decimals ?? 0);
  const digits = (BigInt(whole + fraction.padEnd(precision, "0")) * BigInt(pct)) / 100n;
  return formatUnits(digits, precision);
}

/** First reason the amount cannot be traded, or null. */
export function tradeProblem(input: {
  side: "BUY" | "SELL";
  amount: string;
  available: string | null;
  minBuy?: string;
  quotaRemaining?: string | null;
}): string | null {
  const { side, amount, available } = input;
  if (!decimalPattern.test(amount) || compareAmounts(amount, "0") <= 0) return "Enter an amount";
  if (side === "BUY" && input.minBuy && compareAmounts(amount, input.minBuy) < 0)
    return `Minimum is ${input.minBuy} USDG`;
  if (available === null) return "Balance unavailable";
  if (compareAmounts(amount, available) > 0) return "Insufficient balance";
  if (side === "BUY" && input.quotaRemaining && compareAmounts(amount, input.quotaRemaining) > 0)
    return "Above your remaining quota";
  return null;
}

function stateText(row: AccountTransaction, symbol: string): string {
  if (row.status === "CONFIRMED")
    return row.settlement
      ? `Filled · Received ${tokenAmount(row.settlement.amountOut)} ${row.side === "BUY" ? symbol : "USDG"}`
      : "Filled";
  if (row.status === "FAILED") return row.errorMessage ? `Failed · ${row.errorMessage}` : "Failed";
  return "Processing…";
}

export default function TradeSheet({
  target,
  side,
  quickAmount,
  onClose,
}: {
  target: TradeTarget;
  side: "BUY" | "SELL";
  /** Quick buy review: fixed preset amount, no editing. */
  quickAmount?: string;
  onClose(): void;
}) {
  const { loggedIn, login, loginPending, balances, quota, summary, userId, config, reloadAccount } =
    useSession();
  const [amount, setAmount] = useState(quickAmount ?? "");
  const [quote, setQuote] = useState<ValidQuote | null>(null);
  const [quoteError, setQuoteError] = useState<ErrorView | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<ErrorView | null>(null);
  const [transaction, setTransaction] = useState<AccountTransaction | null>(null);
  const alive = useRef(new AbortController());
  useEffect(() => {
    const controller = new AbortController();
    alive.current = controller;
    return () => controller.abort();
  }, []);

  const position = summary?.positions.find(
    (row) => row.tokenAddress.toLowerCase() === target.tokenAddress.toLowerCase(),
  );
  const available =
    side === "BUY" ? usdgAvailable(balances) : summary ? (position?.available ?? "0") : null;
  const problem = tradeProblem({
    side,
    amount: amount.trim(),
    available,
    minBuy: config?.minBuyAmountUsd,
    quotaRemaining: quota?.enabled ? quota.remainingBuyUsd : null,
  });
  // A read-only estimate only needs a well-formed amount; balance limits gate the submit.
  const quotable =
    decimalPattern.test(amount.trim()) &&
    compareAmounts(amount.trim(), "0") > 0 &&
    (side === "SELL" ||
      !config?.minBuyAmountUsd ||
      compareAmounts(amount.trim(), config.minBuyAmountUsd) >= 0);
  const executionKey = userId ? `az:${userId}` : null;
  const pending = transaction !== null && !["CONFIRMED", "FAILED"].includes(transaction.status);

  // Live estimate while the amount is valid; the server owns slippage and minimum received.
  useEffect(() => {
    setQuote(null);
    setQuoteError(null);
    if (!loggedIn || !quotable || busy || pending) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setQuoting(true);
      memeApi
        .createQuote(
          {
            side,
            tokenAddress: target.tokenAddress,
            settlementAsset: "USDG",
            amountIn: amount.trim(),
            purpose: "ESTIMATE",
          },
          controller.signal,
        )
        .then(
          (value) => !controller.signal.aborted && setQuote(value),
          (cause: unknown) => !controller.signal.aborted && setQuoteError(errorView(cause)),
        )
        .finally(() => !controller.signal.aborted && setQuoting(false));
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      setQuoting(false);
    };
  }, [amount, side, target.tokenAddress, loggedIn, quotable, busy, pending]);

  useEffect(() => {
    if (!transaction || !pending || !executionKey) return;
    const controller = new AbortController();
    const id = transaction.executionId;
    void pollTransactionUntilTerminal(id, {
      signal: controller.signal,
      loadTransaction: memeApi.getAccountTransaction,
      pollIntervalMs: 2000,
      onUpdate: (row) => {
        if (controller.signal.aborted) return;
        setTransaction(row);
        if (row.status === "CONFIRMED" || row.status === "FAILED") {
          forgetExecution(executionKey, id);
          reloadAccount();
        }
      },
    });
    return () => controller.abort();
    // Polling restarts only for a new execution, not for each status update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transaction?.executionId, executionKey]);

  const submit = useCallback(async () => {
    if (!quote || !executionKey || busy) return;
    const signal = alive.current.signal;
    setBusy(true);
    setSubmitError(null);
    const draft: QuoteRequest = {
      side,
      tokenAddress: target.tokenAddress,
      settlementAsset: "USDG",
      amountIn: amount.trim(),
      purpose: "ESTIMATE",
    };
    try {
      const preparation = preparationInput(draft, quote);
      const prepared = requirePreparedQuote(
        await memeApi.createQuote(preparation, signal),
        preparation,
      );
      const row = await memeApi.executeMainAccountTrade({
        walletAddress: executionKey,
        clientExecutionId: crypto.randomUUID(),
        side,
        tokenAddress: target.tokenAddress,
        settlementAsset: "USDG",
        amountIn: draft.amountIn,
        quoteId: prepared.quoteId,
        routeFingerprint: prepared.routeFingerprint,
        minAmountOut: prepared.minOut,
        slippageBps: prepared.slippageBps,
        feeConfigVersion: prepared.feeConfigVersion,
        ...(side === "BUY" ? { spendCurrency: "USDG" as const } : {}),
      });
      if (signal.aborted) return;
      setTransaction(row);
      reloadAccount();
    } catch (cause) {
      if (!signal.aborted) setSubmitError(errorView(cause));
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }, [amount, busy, executionKey, quote, reloadAccount, side, target.tokenAddress]);

  const symbol = target.symbol;
  const outUnit = side === "BUY" ? symbol : "USDG";
  const unit = side === "BUY" ? "USDG" : symbol;
  const fee = quote?.fees.find((row) => row.type === "SERVICE")?.amount;
  const slippage = quote ? `Auto ${quote.slippageBps / 100}%` : "Auto";
  const title = quickAmount
    ? `Quick buy ${symbol}`
    : `${side === "BUY" ? "Buy" : "Sell"} ${symbol}`;
  const message = submitError ?? quoteError;
  const actionLabel = quickAmount
    ? `Buy ${quickAmount} USDG`
    : `${side === "BUY" ? "Buy" : "Sell"} ${symbol}`;
  return (
    <Sheet
      title={title}
      onClose={onClose}
      testId={quickAmount ? "h5-quickbuy-review" : `h5-${side.toLowerCase()}-sheet`}
    >
      {quickAmount ? (
        <KV label="Amount" testId="h5-trade-amount">
          {quickAmount} USDG
        </KV>
      ) : (
        <>
          <KV label="Available" testId="h5-trade-available">
            {available === null
              ? "—"
              : `${side === "BUY" ? balance(available) : tokenAmount(available)} ${unit}`}
          </KV>
          <div className="h5-amount-box">
            <label>
              <span className="muted">Amount</span>
              <input
                inputMode="decimal"
                placeholder="0.00"
                value={amount}
                aria-label="Amount"
                data-testid="h5-trade-input"
                disabled={busy || pending}
                onChange={(event) => setAmount(event.target.value.replace(/,/g, ""))}
              />
            </label>
            <span className="muted">{unit}</span>
            <button
              type="button"
              className="h5-max"
              disabled={!available || compareAmountsSafe(available, "0") <= 0 || busy || pending}
              onClick={() => available && setAmount(available)}
            >
              Max
            </button>
          </div>
          <div className="h5-presets">
            {side === "BUY"
              ? buyPresets.map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={amount === value}
                    disabled={busy || pending}
                    onClick={() => setAmount(value)}
                  >
                    {value}
                  </button>
                ))
              : sellPresets.map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    disabled={!available || busy || pending}
                    onClick={() => available && setAmount(shareOf(available, pct, target.decimals))}
                  >
                    {pct}%
                  </button>
                ))}
          </div>
        </>
      )}
      <KV label="Slippage limit">{slippage}</KV>
      {quote && !quickAmount && (
        <>
          <KV label="Minimum received" testId="h5-trade-min-received">
            <span title={`${quote.minOut} ${outUnit}`}>
              {tokenAmount(quote.minOut)} {outUnit}
            </span>
          </KV>
          {fee !== undefined && (
            <KV label="Fee">≈ {Number(fee) === 0 ? "0.00" : tokenAmount(fee)} USDG</KV>
          )}
          {side === "BUY" && quota?.enabled && (
            <KV label="Quota">{balance(quota.remainingBuyUsd)} USDG</KV>
          )}
        </>
      )}
      {loggedIn && amount.trim() && problem && !transaction && (
        <p className="h5-error" data-testid="h5-trade-problem">
          {problem}
        </p>
      )}
      {quoting && (
        <p className="h5-status muted" role="status">
          Getting quote…
        </p>
      )}
      {message && (
        <p className="h5-error" role="alert" title={message.code} data-testid="h5-trade-error">
          {message.message}
        </p>
      )}
      {transaction && (
        <p className="h5-status" role="status" data-testid="h5-trade-status">
          {stateText(transaction, symbol)}
        </p>
      )}
      {!loggedIn ? (
        <button
          type="button"
          className="h5-btn primary"
          data-testid="h5-login"
          disabled={loginPending}
          onClick={() => void login()}
        >
          Log in
        </button>
      ) : (
        <button
          type="button"
          className={`h5-btn ${side === "BUY" ? "buy" : "sell"}`}
          data-testid="h5-trade-submit"
          disabled={
            !quote || busy || pending || Boolean(problem) || config?.tradingEnabled === false
          }
          onClick={() => void submit()}
        >
          {busy ? "Processing…" : actionLabel}
        </button>
      )}
    </Sheet>
  );
}

function compareAmountsSafe(a: string, b: string): number {
  return decimalPattern.test(a) && decimalPattern.test(b) ? compareAmounts(a, b) : 0;
}
