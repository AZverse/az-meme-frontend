import { useState } from "react";
import { memeApi } from "../api";
import type { AccountTransaction } from "../types";
import { positionPnlPct, positionTotals, type H5Position } from "./api";
import {
  ago,
  balance,
  compactUsd,
  signedPct,
  signedUsd,
  tokenAmount,
  tone,
  usdPrice,
} from "./format";
import { useRemote } from "./hooks";
import { ChevronRight } from "./icons";
import { usdgAvailable, useSession } from "./session";
import { Avatar, Empty, ErrorLine, KV, Loading, Tabs } from "./ui";

export type PortfolioTab = "assets" | "positions" | "orders";

export function PositionCard({
  position,
  onSell,
  onWithdraw,
}: {
  position: H5Position;
  onSell(): void;
  onWithdraw(): void;
}) {
  const pct = positionPnlPct(position);
  return (
    <article className="h5-card h5-position" data-testid="h5-position-card">
      <header>
        <Avatar src={position.logo} seed={position.tokenAddress} size={28} />
        <strong data-testid="h5-position-symbol">{position.symbol}</strong>
        <span
          className={`h5-push ${tone(position.unrealizedPnlUsd) ?? ""}`}
          data-testid="h5-position-pnl"
        >
          {signedUsd(position.unrealizedPnlUsd)}
          {pct !== null ? ` / ${signedPct(pct, 2).replace(/^\+/, "")}` : ""}
        </span>
      </header>
      <KV label="Amount" testId="h5-position-amount">
        {tokenAmount(position.quantity ?? position.available)}
      </KV>
      <KV label="Avg entry MC">{compactUsd(position.averageEntryMarketCapUsd)}</KV>
      <KV label="Value" testId="h5-position-value">
        {compactUsd(position.valueUsd)}
      </KV>
      <div className="h5-split">
        <button
          type="button"
          className="h5-btn dark sell"
          data-testid="h5-position-sell"
          onClick={onSell}
        >
          Sell
        </button>
        <button type="button" className="h5-btn dark" onClick={onWithdraw}>
          Withdraw
        </button>
      </div>
    </article>
  );
}

const statusText: Record<AccountTransaction["status"], string> = {
  FREEZING: "Processing",
  PENDING: "Processing",
  SUBMISSION_UNKNOWN: "Processing",
  CONFIRMED: "Filled",
  FAILED: "Failed",
};

function OrderRow({ row }: { row: AccountTransaction }) {
  const buy = row.side === "BUY";
  return (
    <div className="h5-list-row" data-testid="h5-order-row">
      <span className="h5-list-main">
        <strong>{row.tokenSymbol}</strong>
        <span className={buy ? "up" : "down"}>
          {buy ? "Buy" : "Sell"} · <span className="muted">{statusText[row.status]}</span>
        </span>
      </span>
      <span className="h5-list-end">
        <strong>
          {buy
            ? `${balance(row.amountIn)} ${row.settlementAsset}`
            : `${tokenAmount(row.amountIn)} ${row.tokenSymbol}`}
        </strong>
        <span className="muted">
          {row.settlement?.priceUsd ? `${usdPrice(row.settlement.priceUsd)} · ` : ""}
          {ago(row.createdAt)}
        </span>
      </span>
    </div>
  );
}

export default function Portfolio({
  openTransfer,
  sell,
  openToken,
  initialTab = "assets",
}: {
  openTransfer(direction: "DEPOSIT" | "WITHDRAW"): void;
  sell(position: H5Position): void;
  openToken(address: string): void;
  initialTab?: PortfolioTab;
}) {
  const { loggedIn, login, loginPending, loginError, balances, summary, accountError } =
    useSession();
  const [tab, setTab] = useState<PortfolioTab>(initialTab);
  const orders = useRemote(
    loggedIn && tab === "orders" ? "orders" : null,
    (signal) => memeApi.getAccountTransactions(signal),
    15_000,
  );
  if (!loggedIn)
    return (
      <section className="h5-portfolio" data-testid="h5-portfolio">
        <Empty title="Log in to view positions and orders" testId="h5-portfolio-logged-out" />
        <div className="h5-center">
          <button
            type="button"
            className="h5-btn primary small"
            data-testid="h5-login"
            disabled={loginPending}
            onClick={() => void login()}
          >
            Log in
          </button>
        </div>
        {loginError && (
          <p className="h5-error" title={loginError.code}>
            {loginError.message}
          </p>
        )}
      </section>
    );
  const positions = summary?.positions ?? [];
  const totals = summary ? positionTotals(positions) : null;
  const usdg = usdgAvailable(balances);
  const assets = (balances ?? []).filter((row) => Number(row.total) > 0);
  return (
    <section className="h5-portfolio" data-testid="h5-portfolio">
      <div className="h5-card h5-summary">
        <div className="h5-summary-top">
          <div>
            <span className="muted">Available funds</span>
            <strong className="h5-summary-big" data-testid="h5-po-available">
              {usdg === null ? "—" : `${balance(usdg)} USDG`}
            </strong>
          </div>
          <button
            type="button"
            className="h5-btn dark"
            data-testid="h5-po-transfer"
            onClick={() => openTransfer("DEPOSIT")}
          >
            Transfer
          </button>
        </div>
        <div className="h5-summary-bottom">
          <div>
            <span className="muted">Position value</span>
            <strong data-testid="h5-po-position-value">
              {totals ? compactUsd(totals.valueUsd) : "—"}
            </strong>
          </div>
          <div className="num">
            <span className="muted">Unrealized PnL</span>
            <strong className={tone(totals?.unrealizedPnlUsd)} data-testid="h5-po-unrealized">
              {totals ? signedUsd(totals.unrealizedPnlUsd) : "—"}
            </strong>
          </div>
        </div>
      </div>
      {accountError !== undefined && !summary && <ErrorLine error={accountError} />}
      <Tabs
        className="h5-subtabs"
        items={[
          { value: "assets", label: "Assets" },
          { value: "positions", label: "Positions" },
          { value: "orders", label: "Order History" },
        ]}
        value={tab}
        onChange={setTab}
        testId="h5-po-tab"
      />
      {tab === "assets" &&
        (!balances ? (
          <Loading />
        ) : assets.length === 0 ? (
          <Empty title="No assets yet" testId="h5-po-assets-empty" />
        ) : (
          assets.map((row) => (
            <button
              key={row.currency}
              type="button"
              className="h5-list-row"
              data-testid="h5-asset-row"
              onClick={() => openTransfer("WITHDRAW")}
            >
              <Avatar seed={row.currency} />
              <span className="h5-list-main">
                <strong>{row.currency}</strong>
                <span className="muted">{balance(row.total)}</span>
              </span>
              <strong className="h5-list-end">${balance(row.total)}</strong>
              <ChevronRight size={16} className="muted" />
            </button>
          ))
        ))}
      {tab === "positions" &&
        (!summary ? (
          <Loading />
        ) : positions.length === 0 ? (
          <Empty title="No positions yet" testId="h5-po-positions-empty" />
        ) : (
          positions.map((position) => (
            <div
              key={position.tokenAddress}
              role="link"
              tabIndex={0}
              onClick={(event) => {
                if (!(event.target instanceof HTMLButtonElement)) openToken(position.tokenAddress);
              }}
              onKeyDown={(event) => event.key === "Enter" && openToken(position.tokenAddress)}
            >
              <PositionCard
                position={position}
                onSell={() => sell(position)}
                onWithdraw={() => openTransfer("WITHDRAW")}
              />
            </div>
          ))
        ))}
      {tab === "orders" &&
        (orders.error !== undefined && !orders.data ? (
          <ErrorLine error={orders.error} onRetry={orders.reload} />
        ) : !orders.data ? (
          <Loading />
        ) : orders.data.items.length === 0 ? (
          <Empty
            title="No orders yet"
            detail="Filled and canceled orders appear here."
            testId="h5-po-orders-empty"
          />
        ) : (
          orders.data.items.map((row) => <OrderRow key={row.executionId} row={row} />)
        ))}
    </section>
  );
}
