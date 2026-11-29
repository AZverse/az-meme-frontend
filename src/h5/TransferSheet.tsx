import { useState } from "react";
import { memeAccountApi, type LedgerCurrency } from "../api";
import { compareAmounts } from "../quote-flow";
import { errorView, type ErrorView } from "./errors";
import { balance } from "./format";
import { ChevronRight, SwapIcon } from "./icons";
import { useSession } from "./session";
import { Sheet } from "./ui";

const currencies: LedgerCurrency[] = ["USDT", "USDC", "USDG"];
const perpetual = "Perpetual Account";
const memeBot = "MemeBot Account";

/**
 * Moves stablecoins between the perpetual account and the MemeBot ledger.
 * This moves real money: it only ever runs from an explicit user confirmation.
 */
export default function TransferSheet({
  initialDirection,
  onClose,
}: {
  initialDirection: "DEPOSIT" | "WITHDRAW";
  onClose(): void;
}) {
  const { loggedIn, login, loginPending, balances, reloadAccount } = useSession();
  const [direction, setDirection] = useState(initialDirection);
  const [currency, setCurrency] = useState<LedgerCurrency>("USDT");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorView | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const deposit = direction === "DEPOSIT";
  // The perpetual balance is not exposed to this app; only the MemeBot side is known.
  const available = deposit
    ? null
    : (balances?.find((row) => row.currency === currency)?.available ?? null);
  const valid =
    /^\d+(?:\.\d+)?$/.test(amount) &&
    compareAmounts(amount, "0") > 0 &&
    (available === null || compareAmounts(amount, available) <= 0);
  const cycleCurrency = () =>
    setCurrency(currencies[(currencies.indexOf(currency) + 1) % currencies.length]!);
  const submit = async () => {
    setBusy(true);
    setError(null);
    setDone(null);
    const requestId = crypto.randomUUID();
    try {
      const result = deposit
        ? await memeAccountApi.deposit({
            requestId,
            sourceAccountType: "FUTURES_U",
            currency,
            amount,
          })
        : await memeAccountApi.withdraw({
            requestId,
            targetAccountType: "FUTURES_U",
            currency,
            amount,
          });
      if (result.status === "FAILED")
        setError({ message: "Transfer failed", code: result.failureCode ?? undefined });
      else {
        setDone(
          result.status === "CREDITED" || result.status === "COMPLETED"
            ? "Transfer complete"
            : "Transfer submitted",
        );
        setAmount("");
      }
      reloadAccount();
    } catch (cause) {
      setError(errorView(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet title="Transfer" onClose={onClose} testId="h5-transfer-sheet">
      <div className="h5-transfer-route">
        <div className="h5-kv">
          <span>From</span>
          <strong data-testid="h5-transfer-from">
            {deposit ? perpetual : memeBot} <ChevronRight size={14} />
          </strong>
        </div>
        <button
          type="button"
          className="h5-icon-button h5-swap"
          aria-label="Swap direction"
          data-testid="h5-transfer-swap"
          disabled={busy}
          onClick={() => setDirection(deposit ? "WITHDRAW" : "DEPOSIT")}
        >
          <SwapIcon size={16} />
        </button>
        <div className="h5-kv">
          <span>To</span>
          <strong data-testid="h5-transfer-to">
            {deposit ? memeBot : perpetual} <ChevronRight size={14} />
          </strong>
        </div>
      </div>
      <div className="h5-amount-box">
        <label>
          <span className="muted">Amount</span>
          <input
            inputMode="decimal"
            placeholder="0.00"
            value={amount}
            aria-label="Transfer amount"
            data-testid="h5-transfer-input"
            disabled={busy}
            onChange={(event) => setAmount(event.target.value.replace(/,/g, "").trim())}
          />
        </label>
        <button
          type="button"
          className="h5-unit"
          aria-label="Change currency"
          data-testid="h5-transfer-currency"
          onClick={cycleCurrency}
        >
          {currency}
        </button>
        <button
          type="button"
          className="h5-max"
          disabled={!available || busy}
          onClick={() => available && setAmount(available)}
        >
          Max
        </button>
      </div>
      <p className="h5-sheet-note muted" data-testid="h5-transfer-available">
        Available {available === null ? "—" : `${balance(available)} ${currency}`}
      </p>
      {error && (
        <p className="h5-error" role="alert" title={error.code}>
          {error.message}
        </p>
      )}
      {done && (
        <p className="h5-status" role="status">
          {done}
        </p>
      )}
      {loggedIn ? (
        <button
          type="button"
          className="h5-btn primary"
          data-testid="h5-transfer-confirm"
          disabled={!valid || busy}
          onClick={() => void submit()}
        >
          {busy ? "Processing…" : "Confirm transfer"}
        </button>
      ) : (
        <button
          type="button"
          className="h5-btn primary"
          disabled={loginPending}
          onClick={() => void login()}
        >
          Log in
        </button>
      )}
    </Sheet>
  );
}
