import { useState } from "react";
import { errorView, type ErrorView } from "./errors";
import { decimalPattern } from "./format";
import { useQuickBuy } from "./session";
import { Sheet } from "./ui";

export default function QuickBuySettings({ onClose }: { onClose(): void }) {
  const quick = useQuickBuy();
  const [amount, setAmount] = useState(quick.amount);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ErrorView | null>(null);
  const valid = decimalPattern.test(amount) && Number(amount) > 0;
  return (
    <Sheet title="Quick buy" onClose={onClose} testId="h5-quickbuy-settings">
      <p className="h5-sheet-label muted">Preset amount</p>
      <div className="h5-amount-box">
        <label>
          <span className="muted">Preset amount</span>
          <input
            inputMode="decimal"
            value={amount}
            aria-label="Preset amount"
            data-testid="h5-quickbuy-input"
            onChange={(event) => setAmount(event.target.value.replace(/,/g, "").trim())}
          />
        </label>
        <span className="muted">USDG</span>
      </div>
      <button
        type="button"
        className="h5-btn dark"
        data-testid="h5-quickbuy-standard"
        onClick={() => {
          quick.disable();
          onClose();
        }}
      >
        Use standard Buy buttons
      </button>
      {error && (
        <p className="h5-error" title={error.code}>
          {error.message}
        </p>
      )}
      <button
        type="button"
        className="h5-btn primary"
        data-testid="h5-quickbuy-apply"
        disabled={!valid || saving}
        onClick={async () => {
          setSaving(true);
          setError(null);
          try {
            await quick.apply(amount);
            onClose();
          } catch (cause) {
            setError(errorView(cause));
          } finally {
            setSaving(false);
          }
        }}
      >
        Apply {valid ? amount : "—"} USDG
      </button>
    </Sheet>
  );
}
