import { useState } from "react";
import type { WalletActivity } from "../wallet-types";
import {
  listActivities,
  type ActivityFilters,
  type ActivityMinUsd,
  type ActivityScope,
  type ActivitySide,
} from "./api";
import { ago, compactUsd, count, shortAddr } from "./format";
import { useRemote } from "./hooks";
import { ChevronRight } from "./icons";
import { useSession } from "./session";
import { Avatar, Empty, ErrorLine, Loading, Sheet, Tabs } from "./ui";

const sideText: Record<ActivitySide, string> = { ALL: "All", BUY: "Buys", SELL: "Sells" };
const amountText: Record<ActivityMinUsd, string> = { ALL: "All", "500": "≥ $500", "2000": "≥ $2K" };
// Numeric-like object keys always iterate first, so the design order is spelled out.
const amountOrder: readonly ActivityMinUsd[] = ["ALL", "500", "2000"];

export function activityVerb(kind: WalletActivity["kind"]): { text: string; up: boolean } {
  switch (kind) {
    case "BUY":
      return { text: "Bought", up: true };
    case "SELL":
      return { text: "Sold", up: false };
    case "TRANSFER_IN":
      return { text: "Received", up: true };
    default:
      return { text: "Sent", up: false };
  }
}

export function walletDisplayName(row: Pick<WalletActivity, "walletName" | "address">): string {
  return row.walletName || shortAddr(row.address);
}

function FilterSheet({
  side,
  minUsd,
  onApply,
  onClose,
}: {
  side: ActivitySide;
  minUsd: ActivityMinUsd;
  onApply(side: ActivitySide, minUsd: ActivityMinUsd): void;
  onClose(): void;
}) {
  const [draftSide, setDraftSide] = useState(side);
  const [draftMin, setDraftMin] = useState(minUsd);
  return (
    <Sheet title="Filter activity" onClose={onClose} testId="h5-sm-filters">
      <p className="h5-sheet-label muted">Side</p>
      <div className="h5-presets three">
        {(Object.keys(sideText) as ActivitySide[]).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={draftSide === value}
            data-testid={`h5-filter-side-${value}`}
            onClick={() => setDraftSide(value)}
          >
            {sideText[value]}
          </button>
        ))}
      </div>
      <p className="h5-sheet-label muted">Trade amount</p>
      <div className="h5-presets three">
        {amountOrder.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={draftMin === value}
            data-testid={`h5-filter-amount-${value}`}
            onClick={() => setDraftMin(value)}
          >
            {amountText[value]}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="h5-btn primary"
        data-testid="h5-filter-apply"
        onClick={() => onApply(draftSide, draftMin)}
      >
        Apply filters
      </button>
    </Sheet>
  );
}

export function ActivityRow({
  row,
  onOpen,
  showWallet = true,
}: {
  row: WalletActivity;
  onOpen(): void;
  showWallet?: boolean;
}) {
  const verb = activityVerb(row.kind);
  return (
    <button type="button" className="h5-list-row" data-testid="h5-sm-row" onClick={onOpen}>
      <Avatar
        src={showWallet ? row.walletAvatarUrl : row.tokenLogo}
        seed={showWallet ? row.address : row.token}
      />
      <span className="h5-list-main">
        <strong data-testid="h5-sm-name">
          {showWallet ? walletDisplayName(row) : row.tokenSymbol || shortAddr(row.token)}
        </strong>
        <span>
          <span className={verb.up ? "up" : "down"}>{verb.text}</span>{" "}
          <span className="muted">
            {showWallet
              ? row.tokenSymbol || shortAddr(row.token)
              : row.kind === "SELL" && row.realizedPnlUsd != null
                ? `PnL ${compactUsd(row.realizedPnlUsd)}`
                : ""}
          </span>
        </span>
      </span>
      <span className="h5-list-end">
        <strong data-testid="h5-sm-row-amount">{compactUsd(row.amountUsd)}</strong>
        <span className="muted">{ago(row.timestampMs)}</span>
      </span>
      <ChevronRight size={16} className="muted" />
    </button>
  );
}

export default function SmartMoney({ openWallet }: { openWallet(address: string): void }) {
  const { walletSignedIn, login, loginPending } = useSession();
  const [filters, setFilters] = useState<ActivityFilters>({
    scope: "ALL",
    side: "ALL",
    minUsd: "ALL",
  });
  const [sheet, setSheet] = useState(false);
  const blocked = filters.scope === "FOLLOWING" && !walletSignedIn;
  const feed = useRemote(
    blocked ? null : `activities:${filters.scope}:${filters.side}:${filters.minUsd}`,
    (signal) => listActivities(filters, signal),
    15_000,
  );
  const items = feed.data?.items ?? [];
  return (
    <section className="h5-smart" data-testid="h5-smart-money">
      <Tabs
        className="h5-subtabs"
        items={[
          { value: "ALL" as ActivityScope, label: "All" },
          { value: "FOLLOWING" as ActivityScope, label: "Following" },
          { value: "KOL" as ActivityScope, label: "KOL" },
        ]}
        value={filters.scope}
        onChange={(scope) => setFilters((current) => ({ ...current, scope }))}
        testId="h5-sm-tab"
      />
      <div className="h5-filter-row">
        <button type="button" data-testid="h5-sm-side" onClick={() => setSheet(true)}>
          Side: {sideText[filters.side]}
        </button>
        <button type="button" data-testid="h5-sm-amount" onClick={() => setSheet(true)}>
          Amount: {amountText[filters.minUsd]}
        </button>
      </div>
      {blocked ? (
        <>
          <Empty title="Log in to see wallets you follow" testId="h5-sm-following-login" />
          <div className="h5-center">
            <button
              type="button"
              className="h5-btn primary small"
              disabled={loginPending}
              onClick={() => void login()}
            >
              Log in
            </button>
          </div>
        </>
      ) : feed.error !== undefined && !items.length ? (
        <ErrorLine error={feed.error} onRetry={feed.reload} />
      ) : feed.loading && !feed.data ? (
        <Loading />
      ) : (
        <>
          <p className="h5-count muted" data-testid="h5-sm-count">
            {count(items.length)} trades
          </p>
          {items.length === 0 ? (
            <Empty title="No trades yet" testId="h5-sm-empty" />
          ) : (
            items.map((row) => (
              <ActivityRow key={row.eventId} row={row} onOpen={() => openWallet(row.address)} />
            ))
          )}
        </>
      )}
      {sheet && (
        <FilterSheet
          side={filters.side}
          minUsd={filters.minUsd}
          onClose={() => setSheet(false)}
          onApply={(side, minUsd) => {
            setFilters((current) => ({ ...current, side, minUsd }));
            setSheet(false);
          }}
        />
      )}
    </section>
  );
}
