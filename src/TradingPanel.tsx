import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatUnits } from "viem";
import { Icon } from "./DesignIcon";
import { price, percent } from "./display";
import { ApiError, memeApi } from "./api";
import {
  compareAmounts,
  preparationInput,
  requirePreparedQuote,
  type QuoteRequest,
  type ValidQuote,
} from "./quote-flow";
import {
  forgetExecution,
  pendingExecutionId,
  pollTransactionUntilTerminal,
} from "./transaction-tracker";
import type { AccountSummary, AccountTransaction, Token } from "./types";

export interface QuickTradeRequest {
  id: string;
  side: "BUY" | "SELL";
  amountIn?: string;
}
export interface TradingPanelProps {
  token: Token;
  account: AccountSummary | null;
  walletAddress?: string;
  onConnect?: () => Promise<boolean>;
  /** Opens the meme-account transfer flow. */
  onTransfer?: () => void;
  onAccountRefresh: () => void;
  quickRequest?: QuickTradeRequest | null;
  quickBuyAmounts?: readonly string[];
  onQuickRequestConsumed?: (id: string) => void;
  onExecutionChange?: () => void;
  tradingEnabled?: boolean;
  /** Backend MEME_MIN_BUY_AMOUNT_USD from /config. */
  minBuyAmountUsd?: string;
}

const spendCurrencies = ["USDT", "USDC", "USDG"] as const;
type SpendCurrency = (typeof spendCurrencies)[number];

export function TradingPanel(props: TradingPanelProps) {
  return (
    <TradingForm key={`${props.walletAddress ?? "guest"}:${props.token.tokenAddress}`} {...props} />
  );
}

export default TradingPanel;

function TradingForm({
  token,
  account,
  walletAddress,
  onConnect,
  onTransfer,
  onAccountRefresh,
  quickRequest,
  quickBuyAmounts = [],
  onQuickRequestConsumed,
  onExecutionChange,
  tradingEnabled = true,
  minBuyAmountUsd = "1",
}: TradingPanelProps) {
  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const ledger = account?.quoteBalances ?? [];
  const ledgerAvailable = (currency: SpendCurrency) =>
    ledger.find((balance) => balance.asset === currency)?.available ?? "0";
  // Default to whichever ledger currency the user actually holds most of.
  const [chosenSpend, setSpend] = useState<SpendCurrency | null>(null);
  const spend: SpendCurrency =
    chosenSpend ??
    [...spendCurrencies].sort(
      (a, b) =>
        compareAmounts(ledgerAvailable(b), ledgerAvailable(a)) ||
        // Equal balances fall back to USDG, the settlement asset.
        Number(b === "USDG") - Number(a === "USDG"),
    )[0]!;
  const [amount, setAmount] = useState(() => quickBuyAmounts[0] ?? "");
  const [quote, setQuote] = useState<ValidQuote | null>(null);
  const [busy, setBusy] = useState(false);
  const [quoting, setQuoting] = useState(false);
  const [error, setError] = useState<string | Error | null>(null);
  // The backend ledger is the user's only holding; absent means nothing held.
  const ownBalance = account
    ? (account.positions.find(
        (held) => held.tokenAddress.toLowerCase() === token.tokenAddress.toLowerCase(),
      )?.available ?? "0")
    : null;
  const [pendingId, setPendingId] = useState(() =>
    walletAddress ? pendingExecutionId(walletAddress) : null,
  );
  const [transaction, setTransaction] = useState<AccountTransaction | null>(null);
  const [now, setNow] = useState(Date.now());
  const [quoteRetry, setQuoteRetry] = useState(0);
  // null keeps the server's automatic slippage.
  const [slippageBps, setSlippageBps] = useState<number | null>(null);
  const [slippageOpen, setSlippageOpen] = useState(false);
  const slippageTerms = useMemo<Pick<QuoteRequest, "slippageMode" | "slippageBps">>(
    () => (slippageBps === null ? {} : { slippageMode: "MANUAL", slippageBps }),
    [slippageBps],
  );
  const busyRef = useRef(false);
  const active = useRef(new AbortController());
  const lastQuick = useRef<string | null>(null);
  const callbacks = useRef({ onAccountRefresh, onExecutionChange });
  callbacks.current = { onAccountRefresh, onExecutionChange };
  const treasury =
    account?.fundingModel === "SHARED_TREASURY"
      ? (account.treasury?.balances.find((balance) => balance.asset === "USDG")?.available ?? null)
      : null;
  // The user's own U is the meme-account ledger; the treasury only bounds what can fill.
  const spendBalance = account?.fundingModel === "SHARED_TREASURY" ? ledgerAvailable(spend) : null;
  const honeypot = token.security?.isHoneypot === true;
  const symbol = token.symbol ?? token.tokenAddress.slice(0, 8);

  useEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!pendingId || !walletAddress) return;
    const controller = new AbortController();
    void pollTransactionUntilTerminal(pendingId, {
      signal: controller.signal,
      loadTransaction: memeApi.getAccountTransaction,
      pollIntervalMs: 2000,
      onUpdate: (row) => {
        if (controller.signal.aborted) return;
        setTransaction(row);
        if (row.status === "CONFIRMED" || row.status === "FAILED") {
          forgetExecution(walletAddress, pendingId);
          setPendingId(null);
          callbacks.current.onAccountRefresh();
          callbacks.current.onExecutionChange?.();
        }
      },
      onTemporaryError: (cause) => {
        if (!controller.signal.aborted)
          setError(
            `Trade unconfirmed. Continuing to check: ${cause instanceof Error ? cause.message : String(cause)}`,
          );
      },
    });
    return () => controller.abort();
  }, [pendingId, walletAddress]);

  const invalidReason = useCallback(
    (tradeSide: "BUY" | "SELL", input: string): string | null => {
      if (!/^\d+(?:\.\d+)?$/.test(input) || compareAmounts(input, "0") <= 0)
        return "Enter an amount greater than 0";
      if (tradeSide === "BUY") {
        if (honeypot) return "Honeypot detected. Buying is disabled";
        if (compareAmounts(input, minBuyAmountUsd) < 0 || compareAmounts(input, "9999999") > 0)
          return `Buy amount must be between ${minBuyAmountUsd} and 9,999,999 U`;
        if (spendBalance === null || treasury === null) return "Loading balance";
        if (compareAmounts(input, spendBalance) > 0) return "Insufficient Balance";
        if (compareAmounts(input, treasury) > 0) return "Treasury liquidity is insufficient";
      } else {
        if (ownBalance === null) return "Balance unknown";
        if (compareAmounts(input, ownBalance) > 0) return "Insufficient token balance";
      }
      if (token.tradeStatus === "UNSUPPORTED_POOL_TYPE")
        return "Trading is unavailable for this token";
      return null;
    },
    [honeypot, minBuyAmountUsd, ownBalance, spendBalance, token.tradeStatus, treasury],
  );

  useEffect(() => {
    if (busy) return;
    setQuote(null);
    if (!walletAddress || pendingId || invalidReason(side, amount)) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setQuoting(true);
      const draft: QuoteRequest = {
        side,
        tokenAddress: token.tokenAddress,
        settlementAsset: "USDG",
        amountIn: amount,
        purpose: "ESTIMATE",
        ...slippageTerms,
      };
      void memeApi
        .createQuote(draft, controller.signal)
        .then((value) => {
          if (controller.signal.aborted) return;
          setQuote(value);
          setError(null);
        })
        .catch((cause) => {
          if (!controller.signal.aborted) setError(cause instanceof Error ? cause : String(cause));
        })
        .finally(() => {
          if (!controller.signal.aborted) setQuoting(false);
        });
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      setQuoting(false);
    };
  }, [
    side,
    amount,
    walletAddress,
    busy,
    pendingId,
    token.tokenAddress,
    invalidReason,
    quoteRetry,
    slippageTerms,
  ]);

  useEffect(() => {
    if (!quote) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [quote]);

  const submit = useCallback(
    async (tradeSide: "BUY" | "SELL", input: string) => {
      if (!tradingEnabled || busyRef.current || !walletAddress || pendingExecutionId(walletAddress))
        return;
      const invalid = invalidReason(tradeSide, input);
      if (invalid) {
        setError(invalid);
        return;
      }
      busyRef.current = true;
      setBusy(true);
      setError(null);
      const signal = active.current.signal;
      const draft: QuoteRequest = {
        side: tradeSide,
        tokenAddress: token.tokenAddress,
        settlementAsset: "USDG",
        amountIn: input,
        purpose: "ESTIMATE",
        ...slippageTerms,
      };
      try {
        const estimate =
          quote &&
          quote.side === tradeSide &&
          quote.amountIn === input &&
          quote.expiresAt > Date.now()
            ? quote
            : await memeApi.createQuote(draft, signal);
        signal.throwIfAborted();
        setQuote(estimate);
        const preparation = preparationInput(draft, estimate);
        const prepared = requirePreparedQuote(
          await memeApi.createQuote(preparation, signal),
          preparation,
        );
        signal.throwIfAborted();
        setQuote(prepared);
        const row = await memeApi.executeMainAccountTrade({
          walletAddress,
          clientExecutionId: crypto.randomUUID(),
          side: tradeSide,
          tokenAddress: token.tokenAddress,
          settlementAsset: "USDG",
          amountIn: input,
          quoteId: prepared.quoteId,
          routeFingerprint: prepared.routeFingerprint,
          minAmountOut: prepared.minOut,
          slippageBps: prepared.slippageBps,
          feeConfigVersion: prepared.feeConfigVersion,
          ...(tradeSide === "BUY" ? { spendCurrency: spend } : {}),
        });
        if (signal.aborted) return;
        setTransaction(row);
        setPendingId(pendingExecutionId(walletAddress));
        callbacks.current.onAccountRefresh();
        callbacks.current.onExecutionChange?.();
      } catch (cause) {
        if (signal.aborted) return;
        setError(cause instanceof Error ? cause.message : String(cause));
        setPendingId(pendingExecutionId(walletAddress));
      } finally {
        busyRef.current = false;
        if (!signal.aborted) setBusy(false);
      }
    },
    [invalidReason, quote, spend, token.tokenAddress, tradingEnabled, walletAddress, slippageTerms],
  );

  useEffect(() => {
    if (!quickRequest || lastQuick.current === quickRequest.id) return;
    lastQuick.current = quickRequest.id;
    setSide(quickRequest.side);
    setAmount(quickRequest.amountIn ?? "");
    onQuickRequestConsumed?.(quickRequest.id);
  }, [quickRequest, onQuickRequestConsumed]);

  const errorMessage = error instanceof Error ? error.message : error;
  const errorCode = error instanceof ApiError ? error.code : undefined;
  const quoteStatus = (
    {
      MEME_REFERENCE_UNAVAILABLE: "Not enough liquidity to quote",
      MEME_LOCAL_STATE_UNAVAILABLE: "Market data is syncing. Try again shortly",
      MEME_UNAUTHORIZED: "Connect wallet to continue",
      MEME_TRADING_DISABLED: "Trading not open yet",
    } as Record<string, string>
  )[errorCode ?? ""];
  const invalid = invalidReason(side, amount);
  const expired = quote !== null && quote.expiresAt <= now;
  const maxAmount = side === "BUY" ? spendBalance : ownBalance;
  const canUseMax =
    maxAmount !== null && /^\d+(?:\.\d+)?$/.test(maxAmount) && compareAmounts(maxAmount, "0") > 0;
  const actionLabel =
    side === "BUY"
      ? `Buy ${amount.trim() || "—"} ${spend}`
      : `Sell ${amount.trim() || "—"} ${symbol}`;
  const transactionState =
    transaction?.status === "CONFIRMED"
      ? "Filled"
      : transaction?.status === "FAILED"
        ? "Failed"
        : "Processing";
  const outUnit = side === "BUY" ? symbol : "USDG";
  const quota = account?.quota;
  const quoteDetail = quote
    ? [
        `Expected received ${price(quote.targetOut)} ${outUnit}`,
        `Route ${
          quote.routeHops?.map((hop) => hop.venue).join(" → ") ||
          quote.routePools?.map((pool) => pool.poolType).join(" → ") ||
          "confirmed at prepare"
        }`,
        expired
          ? "Quote expired. Refreshes on submit"
          : `Quote expires in ${Math.max(0, Math.ceil((quote.expiresAt - now) / 1000))}s`,
      ].join("\n")
    : undefined;
  const slippageText = quote
    ? `${slippageBps === null ? "Auto " : ""}${quote.slippageBps / 100}%`
    : slippageBps === null
      ? "Auto"
      : `${slippageBps / 100}%`;
  const locked = busy || Boolean(pendingId);
  return (
    <section className="trading-panel" aria-label="Trade" data-testid="trade-panel">
      <div className="side-switch" role="tablist" aria-label="Trade side">
        <button
          role="tab"
          className="side-buy"
          aria-selected={side === "BUY"}
          onClick={() => {
            setSide("BUY");
            setAmount(quickBuyAmounts[0] ?? "");
            setError(null);
          }}
          disabled={busy}
        >
          Buy
        </button>
        <button
          role="tab"
          className="side-sell"
          aria-selected={side === "SELL"}
          onClick={() => {
            setSide("SELL");
            setAmount("");
            setError(null);
          }}
          disabled={busy}
        >
          Sell
        </button>
      </div>
      <p className="trade-balance-row" data-testid="trade-available">
        <span className="trade-balance-label">Avbl:</span>
        <span className="trade-balance-value">
          {side === "BUY" ? `${spendBalance ?? "—"} ${spend}` : `${ownBalance ?? "—"} ${symbol}`}
        </span>
        {onTransfer && (
          <button
            type="button"
            className="icon-button"
            aria-label="Transfer funds"
            onClick={onTransfer}
          >
            <Icon name="plus" size={14} />
          </button>
        )}
      </p>
      <div className="trade-amount-control">
        <input
          aria-label="Trade amount"
          placeholder="Quantity"
          inputMode="decimal"
          value={amount}
          disabled={locked}
          onChange={(e) => {
            setAmount(e.target.value);
            setError(null);
          }}
        />
        <button
          type="button"
          className="trade-max-button"
          disabled={!canUseMax || locked}
          onClick={() => {
            if (maxAmount) {
              setAmount(maxAmount);
              setError(null);
            }
          }}
        >
          Max
        </button>
        {side === "BUY" ? (
          <label className="trade-unit-picker">
            <span className="trade-amount-unit">{spend}</span>
            <select
              aria-label="Pay with"
              value={spend}
              disabled={locked}
              onChange={(event) => {
                setSpend(event.target.value as SpendCurrency);
                setError(null);
              }}
            >
              {spendCurrencies.map((currency) => (
                <option key={currency} value={currency}>
                  {currency} {ledgerAvailable(currency)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span className="trade-amount-unit">{symbol}</span>
        )}
      </div>
      {side === "BUY" && quickBuyAmounts.length > 0 && (
        <div className="presets trade-presets" aria-label="Buy presets">
          {quickBuyAmounts.map((value) => (
            <button
              key={value}
              aria-pressed={value === amount}
              disabled={locked}
              onClick={() => {
                setAmount(value);
                setError(null);
              }}
            >
              {value}
            </button>
          ))}
        </div>
      )}
      {side === "SELL" && (
        <div className="presets trade-presets" aria-label="Sell presets">
          {[25, 50, 75, 100].map((pct) => (
            <button
              key={pct}
              disabled={!ownBalance || locked}
              onClick={() => {
                const [whole, fraction = ""] = ownBalance!.split(".");
                // The balance text drops trailing zeros, so its length understates the precision.
                const precision = Math.max(fraction.length, token.decimals ?? 0);
                const digits =
                  (BigInt(whole + fraction.padEnd(precision, "0")) * BigInt(pct)) / 100n;
                setAmount(formatUnits(digits, precision));
              }}
            >
              {pct}%
            </button>
          ))}
        </div>
      )}
      <dl className="quote-details">
        <div>
          <dt title={quoteDetail}>
            Minimum received <Icon name="info" size={12} />
          </dt>
          <dd
            className="quote-amount"
            data-testid="quote-min-received"
            title={quote ? `${quote.minOut} ${outUnit}` : undefined}
          >
            {quote ? `${price(quote.minOut)} ${outUnit}` : "—"}
          </dd>
        </div>
        <div>
          <dt>
            Slippage Limit <Icon name="info" size={12} />
          </dt>
          <dd>
            <button
              type="button"
              className="slippage-edit"
              aria-label={`Slippage limit ${slippageText}. Edit`}
              disabled={locked}
              onClick={() => setSlippageOpen(true)}
            >
              {slippageText} <Icon name="edit" size={12} />
            </button>
          </dd>
        </div>
        <div>
          <dt title={quote ? `${percent(Number(quote.effectiveFeeBps) / 100)} fee` : undefined}>
            Fee <Icon name="info" size={12} />
          </dt>
          <dd>
            {quote
              ? `≈ ${price(quote.fees.find((fee) => fee.type === "SERVICE")?.amount)} USDG`
              : "—"}
          </dd>
        </div>
        {side === "BUY" && (
          <div>
            <dt title={quota?.enabled ? `Limit ${price(quota.limitUsd)} USDG` : undefined}>
              Quota <Icon name="info" size={12} />
            </dt>
            <dd data-testid="trade-quota">
              {!quota ? "—" : quota.enabled ? `${price(quota.remainingBuyUsd)} USDG` : "No limit"}
            </dd>
          </div>
        )}
      </dl>
      {quoting && (
        <p className="trade-status-line" role="status">
          Getting quote…
        </p>
      )}
      {(error || (walletAddress && invalid)) && (
        <p
          role={quoteStatus ? "status" : error ? "alert" : "status"}
          className={quoteStatus ? "muted trade-status-line" : "trade-error"}
          title={errorCode ?? (quoteStatus ? (errorMessage ?? undefined) : undefined)}
        >
          {quoteStatus ?? errorMessage ?? invalid}
          {walletAddress && error && !busy && !pendingId && !invalid && (
            <button
              type="button"
              className="trade-refresh-button"
              onClick={() => setQuoteRetry((value) => value + 1)}
              disabled={quoting}
            >
              Refresh quote
            </button>
          )}
        </p>
      )}
      {pendingId && (
        <p className="trade-status-line" role="status">
          Trade {pendingId} is processing. Checking the same order; do not resubmit.
        </p>
      )}
      {transaction && (
        <p className="trade-status-line" role="status">
          {transactionState}
          {transaction.settlement && transaction.status === "CONFIRMED"
            ? ` · Received ${transaction.settlement.amountOut}`
            : ""}
          {transaction.errorMessage ? ` · ${transaction.errorMessage}` : ""}
        </p>
      )}
      {!walletAddress ? (
        <button
          className={`trade-submit ${side === "BUY" ? "buy" : "sell"}`}
          onClick={() => {
            void onConnect?.();
          }}
        >
          Connect wallet
        </button>
      ) : (
        <button
          className={`trade-submit ${side === "BUY" ? "buy" : "sell"}`}
          data-testid="trade-submit"
          disabled={!tradingEnabled || busy || Boolean(pendingId) || Boolean(invalid) || !quote}
          onClick={() => {
            void submit(side, amount);
          }}
        >
          {!tradingEnabled ? "Trading not open yet" : busy ? "Processing…" : actionLabel}
        </button>
      )}
      {slippageOpen && (
        <SlippageDialog
          value={slippageBps}
          onClose={() => setSlippageOpen(false)}
          onConfirm={(value) => {
            setSlippageBps(value);
            setSlippageOpen(false);
            setError(null);
          }}
        />
      )}
    </section>
  );
}

const SLIPPAGE_PRESETS = [500, 1000, 3000];
/** Auto lets the server size the tolerance; a fixed value is sent as MANUAL bps. */
export function SlippageDialog({
  value,
  onClose,
  onConfirm,
}: {
  value: number | null;
  onClose: () => void;
  onConfirm: (value: number | null) => void;
}) {
  const [choice, setChoice] = useState<number | null | "custom">(
    value === null || SLIPPAGE_PRESETS.includes(value) ? value : "custom",
  );
  const [custom, setCustom] = useState(
    value !== null && !SLIPPAGE_PRESETS.includes(value) ? String(value / 100) : "",
  );
  const customBps = /^\d+(?:\.\d{1,2})?$/.test(custom) ? Math.round(Number(custom) * 100) : NaN;
  const customValid = Number.isInteger(customBps) && customBps >= 0 && customBps <= 9999;
  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal slippage-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Slippage"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
      >
        <header className="modal-header">
          <h2>Slippage</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        <p className="modal-text">
          The order will only process if the price change is within the acceptable range.
          &apos;Auto&apos; adjusts the tolerance for each token based on market and network
          conditions.
        </p>
        <div className="slippage-options">
          <button type="button" aria-pressed={choice === null} onClick={() => setChoice(null)}>
            Auto
          </button>
          {SLIPPAGE_PRESETS.map((bps) => (
            <button
              type="button"
              key={bps}
              aria-pressed={choice === bps}
              onClick={() => setChoice(bps)}
            >
              {bps / 100}%
            </button>
          ))}
          <label className={`slippage-custom${choice === "custom" ? " active" : ""}`}>
            Custom
            <input
              aria-label="Custom slippage percent"
              inputMode="decimal"
              placeholder="0.0%"
              value={custom}
              onFocus={() => setChoice("custom")}
              onChange={(event) => {
                setChoice("custom");
                setCustom(event.target.value.replace("%", ""));
              }}
            />
          </label>
        </div>
        <button
          type="button"
          className="primary modal-confirm"
          disabled={choice === "custom" && !customValid}
          onClick={() => onConfirm(choice === "custom" ? customBps : choice)}
        >
          Confirm
        </button>
      </div>
    </div>,
    document.body,
  );
}
