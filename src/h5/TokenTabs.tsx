import { useState } from "react";
import { tokenApi, type Holder, type HolderPage } from "../token-api";
import type { Token } from "../types";
import { listCallouts, listTrades, type H5Callout, type H5Trade } from "./api";
import {
  ago,
  compactUsd,
  count,
  plainPct,
  shortAddr,
  signedPct,
  signedUsd,
  tone,
  usdPrice,
} from "./format";
import { useRemote } from "./hooks";
import { PositionCard } from "./Portfolio";
import { useSession } from "./session";
import { Avatar, Empty, ErrorLine, KV, Loading } from "./ui";
import { requestPublicMarket } from "../api";

export type TokenTab = "views" | "trades" | "holders" | "safety" | "positions";
export const tokenTabs: ReadonlyArray<{ value: TokenTab; label: string }> = [
  { value: "views", label: "Views" },
  { value: "trades", label: "Trades" },
  { value: "holders", label: "Holders" },
  { value: "safety", label: "Safety" },
  { value: "positions", label: "Positions" },
];

const labelText: Record<string, string> = { KOL: "KOL", SMART_MONEY: "Smart Money" };
export function walletLabel(labels: readonly string[] | null | undefined): string | null {
  const first = labels?.find((label) => labelText[label]);
  return first ? labelText[first]! : null;
}

function Chips<T extends string>({
  items,
  value,
  onChange,
}: {
  items: ReadonlyArray<[T, string]>;
  value: T;
  onChange(value: NoInfer<T>): void;
}) {
  return (
    <div className="h5-chips">
      {items.map(([key, label]) => (
        <button key={key} type="button" aria-pressed={key === value} onClick={() => onChange(key)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function ViewsTab({ token }: { token: Token }) {
  const [holdersOnly, setHoldersOnly] = useState<"all" | "holders">("all");
  const callouts = useRemote(
    `callouts:${token.tokenAddress}:${holdersOnly}`,
    (signal) =>
      holdersOnly === "holders"
        ? requestPublicMarket<{ items: H5Callout[] }>(
            `/sapi/v1/meme/tokens/${token.tokenAddress}/callouts?chainId=${token.chainId}&holders=1&limit=100`,
            { signal },
          )
        : listCallouts(token.tokenAddress, token.chainId, signal),
    30_000,
  );
  const items = callouts.data?.items ?? [];
  return (
    <div data-testid="h5-token-views">
      <Chips
        items={[
          ["all", "All"],
          ["holders", "Holders only"],
        ]}
        value={holdersOnly}
        onChange={setHoldersOnly}
      />
      {callouts.error !== undefined && !items.length ? (
        <ErrorLine error={callouts.error} onRetry={callouts.reload} />
      ) : callouts.loading && !callouts.data ? (
        <Loading />
      ) : !items.length ? (
        <Empty title="No posts yet" />
      ) : (
        items.map((item) => <CalloutRow key={item.uid} item={item} />)
      )}
    </div>
  );
}

function CalloutRow({ item }: { item: H5Callout }) {
  const holding = item.holding?.usdValue != null && Number(item.holding.usdValue) > 0;
  const label = walletLabel(item.authorLabels);
  const [expanded, setExpanded] = useState(false);
  return (
    <article className="h5-callout" data-testid="h5-callout-row">
      <header>
        <Avatar src={item.author.avatar} seed={item.author.id ?? item.uid} size={24} />
        <strong>{item.author.name || shortAddr(item.author.wallet)}</strong>
        {label && <span className="h5-label">{label}</span>}
        {item.author.handle && <span className="muted">@{item.author.handle}</span>}
        <span className="muted h5-push">{ago(item.createdAtMs)}</span>
      </header>
      {item.content.text && (
        <p
          className={expanded ? undefined : "clamped"}
          data-testid="h5-callout-text"
          onClick={() => setExpanded((value) => !value)}
        >
          “{item.content.text}”
        </p>
      )}
      <footer className="muted">
        {holding
          ? `Hold ${compactUsd(item.holding.usdValue)} @ ${compactUsd(item.authorEntryMarketCapUsd)} MC`
          : `MC when posted ${compactUsd(item.mcapAtCallout)} · Not holding`}
        {item.priceChangeSincePostPct != null && (
          <span className={tone(item.priceChangeSincePostPct)}>
            {" "}
            {signedPct(item.priceChangeSincePostPct)}
          </span>
        )}
      </footer>
    </article>
  );
}

export function TradesTab({
  token,
  openWallet,
}: {
  token: Token;
  openWallet(address: string): void;
}) {
  const first = useRemote(
    `trades:${token.tokenAddress}`,
    (signal) => listTrades(token.tokenAddress, signal),
    10_000,
  );
  const [older, setOlder] = useState<{ items: H5Trade[]; cursor: string | null } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const firstItems = first.data?.items ?? [];
  const seen = new Set(firstItems.map((trade) => trade.tradeId));
  const items = [...firstItems, ...(older?.items ?? []).filter((t) => !seen.has(t.tradeId))];
  const cursor = older ? older.cursor : (first.data?.nextCursor ?? null);
  const loadMore = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const page = await tokenTradesPage(token.tokenAddress, cursor);
      setOlder((previous) => ({
        items: [...(previous?.items ?? []), ...page.items],
        cursor: page.nextCursor,
      }));
    } finally {
      setLoadingMore(false);
    }
  };
  return (
    <div data-testid="h5-token-trades">
      <h3 className="h5-block-title">Live trades</h3>
      {first.error !== undefined && !items.length ? (
        <ErrorLine error={first.error} onRetry={first.reload} />
      ) : first.loading && !first.data ? (
        <Loading />
      ) : !items.length ? (
        <Empty title="No trades yet" />
      ) : (
        <>
          {items.map((trade) => {
            const trades = (trade.traderBuyCount ?? 0) + (trade.traderSellCount ?? 0);
            const label = walletLabel(trade.labels ?? trade.wallets?.[0]?.labels);
            return (
              <button
                key={trade.tradeId}
                type="button"
                className="h5-card h5-trade"
                data-testid="h5-trade-row"
                disabled={!trade.trader}
                onClick={() => trade.trader && openWallet(trade.trader)}
              >
                <span className="h5-trade-line">
                  <strong>{shortAddr(trade.trader)}</strong>
                  {label && <span className="h5-label">{label}</span>}
                  <span className={trade.side === "BUY" ? "up" : "down"}>
                    {trade.side === "BUY" ? "Buy" : "Sell"}
                  </span>
                  <strong className="h5-push">
                    {compactUsd(trade.notionalUsd ?? trade.quoteAmount)}
                  </strong>
                </span>
                <span className="h5-trade-line muted">
                  <span>
                    {usdPrice(trade.priceUsd)}
                    {trades > 0 ? ` · ${count(trades)} ${trades === 1 ? "trade" : "trades"}` : ""}
                    {` · ${ago(trade.t * 1000)}`}
                  </span>
                  <span className="h5-push">MC {compactUsd(trade.marketCapUsd)}</span>
                </span>
              </button>
            );
          })}
          {cursor && (
            <button
              type="button"
              className="h5-btn ghost"
              disabled={loadingMore}
              onClick={() => void loadMore()}
            >
              {loadingMore ? "Loading…" : "Load more"}
            </button>
          )}
        </>
      )}
    </div>
  );
}

function tokenTradesPage(address: string, cursor: string) {
  return requestPublicMarket<{ items: H5Trade[]; nextCursor: string | null }>(
    `/sapi/v1/meme/tokens/${address}/trades?${new URLSearchParams({ limit: "100", cursor })}`,
  );
}

type HolderScope = "all" | "tracked" | "following";

async function trackedHolders(address: string, signal: AbortSignal): Promise<HolderPage> {
  const [smart, kol] = await Promise.all([
    tokenApi.localHolders(address, "SMART_MONEY", undefined, signal),
    tokenApi.localHolders(address, "KOL", undefined, signal),
  ]);
  const byAddress = new Map<string, Holder>();
  for (const holder of [...smart.items, ...kol.items]) byAddress.set(holder.address, holder);
  return {
    ...smart,
    items: [...byAddress.values()].sort(
      (a, b) => Number(b.valueUsd ?? 0) - Number(a.valueUsd ?? 0),
    ),
  };
}

export function HoldersTab({
  token,
  openWallet,
}: {
  token: Token;
  openWallet(address: string): void;
}) {
  const { walletSignedIn } = useSession();
  const [scope, setScope] = useState<HolderScope>("all");
  const [pages, setPages] = useState<{ key: string; items: Holder[]; cursor: string | null }>();
  const key = `holders:${token.tokenAddress}:${scope}`;
  const blocked = scope === "following" && !walletSignedIn;
  const holders = useRemote(blocked ? null : key, (signal) =>
    scope === "all"
      ? tokenApi.holders(token.tokenAddress, undefined, signal)
      : scope === "tracked"
        ? trackedHolders(token.tokenAddress, signal)
        : tokenApi.localHolders(token.tokenAddress, "FOLLOWING", undefined, signal),
  );
  const extra = pages?.key === key ? pages : null;
  const items = [...(holders.data?.items ?? []), ...(extra?.items ?? [])];
  const cursor = extra ? extra.cursor : (holders.data?.nextCursor ?? null);
  const loadMore = async () => {
    if (!cursor || scope !== "all") return;
    const page = await tokenApi.holders(token.tokenAddress, cursor);
    setPages({ key, items: [...(extra?.items ?? []), ...page.items], cursor: page.nextCursor });
  };
  return (
    <div data-testid="h5-token-holders">
      <Chips
        items={[
          ["all", "All"],
          ["tracked", "Smart Money · KOL"],
          ["following", "Following"],
        ]}
        value={scope}
        onChange={setScope}
      />
      {blocked ? (
        <Empty title="Log in to see wallets you follow" />
      ) : holders.error !== undefined && !items.length ? (
        <ErrorLine error={holders.error} onRetry={holders.reload} />
      ) : holders.loading && !holders.data ? (
        <Loading />
      ) : !items.length ? (
        <Empty title="No holders found" />
      ) : (
        <>
          {items.map((holder) => (
            <HolderCard key={holder.address} holder={holder} openWallet={openWallet} />
          ))}
          {cursor && scope === "all" && (
            <button type="button" className="h5-btn ghost" onClick={() => void loadMore()}>
              Load more
            </button>
          )}
        </>
      )}
    </div>
  );
}

function HolderCard({ holder, openWallet }: { holder: Holder; openWallet(address: string): void }) {
  const realized = holder.realizedPnlUsd == null ? null : Number(holder.realizedPnlUsd);
  const unrealized = holder.unrealizedPnlUsd == null ? null : Number(holder.unrealizedPnlUsd);
  const pnl = realized === null && unrealized === null ? null : (realized ?? 0) + (unrealized ?? 0);
  const bought = Number(holder.boughtUsd);
  const pnlPct = pnl !== null && bought > 0 ? (pnl / bought) * 100 : null;
  const label = walletLabel(holder.labels);
  return (
    <button
      type="button"
      className="h5-card h5-holder"
      data-testid="h5-holder-row"
      onClick={() => openWallet(holder.address)}
    >
      <span className="h5-holder-head">
        <strong>{holder.name || shortAddr(holder.address)}</strong>
        {label && <span className="h5-label">{label}</span>}
        <span className={`h5-push ${tone(pnl) ?? ""}`}>
          {signedUsd(pnl)}
          {pnlPct !== null ? ` ${signedPct(pnlPct)}` : ""}
        </span>
      </span>
      <KV label="Remaining">
        {compactUsd(holder.valueUsd)} · {plainPct(holder.supplyPct)}
      </KV>
      <KV label="Buy / avg MC">
        {compactUsd(holder.boughtUsd)} / {compactUsd(holder.averageBuyMarketCapUsd)}
      </KV>
      {Number(holder.soldUsd) > 0 && (
        <KV label="Sell / avg MC">
          {compactUsd(holder.soldUsd)} / {compactUsd(holder.averageSellMarketCapUsd)}
        </KV>
      )}
    </button>
  );
}

function yesNo(value: boolean | null | undefined): string {
  return value == null ? "—" : value ? "Yes" : "No";
}
function check(value: boolean | null | undefined): string {
  return value == null ? "—" : value ? "✓" : "✗";
}

/** Raw contract checks only; the product does not show an overall risk rating. */
export function SafetyTab({ token }: { token: Token }) {
  const security = token.safety?.data ?? token.security;
  if (!security) return <Empty title="No safety data" />;
  const pct = (value: string | null | undefined) => (value == null ? "—" : plainPct(value, 1));
  return (
    <div data-testid="h5-token-safety">
      <div className="h5-card h5-stats">
        <KV label="Honeypot" testId="h5-safety-honeypot">
          {yesNo(security.isHoneypot)}
        </KV>
        <KV label="Wash trading">{yesNo(security.isWashTrading)}</KV>
        <KV label="Verified">{check(security.isOpenSource)}</KV>
        <KV label="Renounced">{check(security.isRenounced)}</KV>
        <KV label="Buy tax">{pct(security.buyTaxPct)}</KV>
        <KV label="Sell tax">{pct(security.sellTaxPct)}</KV>
      </div>
      <div className="h5-card h5-stats">
        <KV label="Top 10 holders">{pct(security.top10HolderPct)}</KV>
        <KV label="Dev">{pct(security.devHoldingPct)}</KV>
        <KV label="Insiders">{pct(security.ratHoldingPct)}</KV>
        <KV label="Snipers">{pct(security.sniperHoldingPct)}</KV>
        <KV label="Bundlers">{pct(security.bundlerHoldingPct)}</KV>
        <KV label="Phishing">{pct(security.phishingHoldingPct)}</KV>
        <KV label="Rug ratio">
          {security.rugRatio == null ? "—" : Number(security.rugRatio).toFixed(2)}
        </KV>
      </div>
    </div>
  );
}

export function PositionsTab({
  token,
  sell,
  withdraw,
  openOrders,
}: {
  token: Token;
  sell(): void;
  withdraw(): void;
  openOrders(): void;
}) {
  const { loggedIn, login, loginPending, summary } = useSession();
  if (!loggedIn)
    return (
      <div className="h5-center" data-testid="h5-token-positions">
        <button
          type="button"
          className="h5-btn primary small"
          disabled={loginPending}
          onClick={() => void login()}
        >
          Log in
        </button>
      </div>
    );
  const position = summary?.positions.find(
    (row) => row.tokenAddress.toLowerCase() === token.tokenAddress.toLowerCase(),
  );
  return (
    <div data-testid="h5-token-positions">
      <div className="h5-row-actions">
        <button type="button" className="h5-btn ghost small" onClick={openOrders}>
          Order history ›
        </button>
      </div>
      {!summary ? (
        <Loading />
      ) : position ? (
        <PositionCard position={position} onSell={sell} onWithdraw={withdraw} />
      ) : (
        <Empty title="No position" />
      )}
    </div>
  );
}
