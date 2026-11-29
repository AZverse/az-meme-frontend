import { useMemo, useState } from "react";
import { memeApi } from "../api";
import { age } from "../display";
import { mergeSnapshots, INTERVAL_SECONDS, tokenApi } from "../token-api";
import type { Interval, Token } from "../types";
import { accountMarkers, type AccountMarker } from "./api";
import { errorView } from "./errors";
import {
  compactUsd,
  count,
  lifecycleBadge,
  shortAddr,
  signedPct,
  tokenSymbol,
  tone,
  usdPrice,
} from "./format";
import { useRemote } from "./hooks";
import { BackIcon, BoltIcon, CopyIcon, StarIcon } from "./icons";
import { usePrivateState, useQuickBuy, useSession } from "./session";
import TokenChart, { type ChartMarker } from "./TokenChart";
import {
  HoldersTab,
  PositionsTab,
  SafetyTab,
  TradesTab,
  ViewsTab,
  tokenTabs,
  type TokenTab,
} from "./TokenTabs";
import { Avatar, ErrorLine, KV, Loading, Tabs } from "./ui";

const intervals: Interval[] = ["1m", "5m", "15m", "1h", "4h"];

export function markerTimes(items: readonly AccountMarker[], interval: Interval): ChartMarker[] {
  const step = INTERVAL_SECONDS[interval];
  return items.flatMap((item) => {
    const raw = item.timestampMs ?? item.t;
    if (raw === undefined || !Number.isFinite(raw)) return [];
    const seconds = Math.floor((raw > 1e12 ? raw / 1000 : raw) / step) * step;
    const side = item.side ?? (item.kind === "SELL" ? "SELL" : "BUY");
    return [{ time: seconds, side }];
  });
}

interface TokenScreenActions {
  back(): void;
  buy(token: Token): void;
  sell(token: Token): void;
  quickBuy(token: Token): void;
  openWallet(address: string): void;
  openTransfer(direction: "DEPOSIT" | "WITHDRAW"): void;
  openOrders(): void;
}

export default function TokenDetail({
  address,
  actions,
}: {
  address: string;
  actions: TokenScreenActions;
}) {
  const { loggedIn, walletSignedIn, login } = useSession();
  const { watchlist, toggleWatchlist } = usePrivateState();
  const quick = useQuickBuy();
  const [interval, setChartInterval] = useState<Interval>("1h");
  const [tab, setTab] = useState<TokenTab>("views");
  const [copied, setCopied] = useState(false);
  const [starError, setStarError] = useState<string | null>(null);
  const detail = useRemote(
    `token:${address}`,
    (signal) => tokenApi.detail(address, signal),
    15_000,
  );
  const candles = useRemote(
    `candles:${address}:${interval}`,
    async (signal) =>
      mergeSnapshots(null, await memeApi.getCandles(address, interval, { limit: 300, signal })),
    15_000,
  );
  const bars = useMemo(() => candles.data?.items ?? [], [candles.data]);
  const fromMs = bars.length ? bars[0]!.t * 1000 : null;
  const fills = useRemote(
    loggedIn && fromMs !== null ? `markers:${address}:${interval}:${fromMs}` : null,
    (signal) => accountMarkers(address, fromMs ?? 0, Date.now(), signal),
    30_000,
  );
  const markers = useMemo(
    () => markerTimes(fills.data?.items ?? [], interval),
    [fills.data, interval],
  );
  const token = detail.data;
  if (!token)
    return (
      <section className="h5-token" data-testid="h5-token">
        <header className="h5-topbar">
          <button type="button" className="h5-icon-button" aria-label="Back" onClick={actions.back}>
            <BackIcon size={22} />
          </button>
        </header>
        {detail.error !== undefined ? (
          <ErrorLine error={detail.error} onRetry={detail.reload} />
        ) : (
          <Loading />
        )}
      </section>
    );
  const symbol = tokenSymbol(token);
  const starred = watchlist.has(token.tokenAddress.toLowerCase());
  const badge = lifecycleBadge(token);
  const toggleStar = async () => {
    setStarError(null);
    if (!walletSignedIn) return void login();
    try {
      await toggleWatchlist(token.tokenAddress);
    } catch (cause) {
      setStarError(errorView(cause).message);
    }
  };
  return (
    <section className="h5-token" data-testid="h5-token">
      <div className="h5-scroll">
        <header className="h5-topbar">
          <button type="button" className="h5-icon-button" aria-label="Back" onClick={actions.back}>
            <BackIcon size={22} />
          </button>
          <h1 data-testid="h5-token-symbol">{symbol}</h1>
          <button
            type="button"
            className={`h5-icon-button h5-push${starred ? " h5-star-on" : ""}`}
            aria-label={starred ? "Remove from watchlist" : "Add to watchlist"}
            aria-pressed={starred}
            data-testid="h5-token-star"
            onClick={() => void toggleStar()}
          >
            <StarIcon size={22} filled={starred} />
          </button>
        </header>
        {starError && <p className="h5-error">{starError}</p>}
        <div className="h5-token-identity">
          <Avatar src={token.logo} seed={token.tokenAddress} size={40} />
          <div>
            <strong data-testid="h5-token-name">{token.name || symbol}</strong>
            <span className="muted">
              {shortAddr(token.tokenAddress)} · {age(token.ageSeconds)}
            </span>
          </div>
          <button
            type="button"
            className="h5-icon-button"
            aria-label={copied ? "Copied" : "Copy address"}
            title={copied ? "Copied" : "Copy address"}
            onClick={() => {
              void navigator.clipboard?.writeText(token.tokenAddress).then(() => setCopied(true));
            }}
          >
            <CopyIcon size={18} />
          </button>
          {badge && (
            <span className={`h5-badge h5-push${badge === "Graduating soon" ? " warn" : ""}`}>
              {badge}
            </span>
          )}
        </div>
        <div className="h5-token-price">
          <strong data-testid="h5-token-price">{usdPrice(token.priceUsd)}</strong>
          <span className={tone(token.change1h)} data-testid="h5-token-change">
            {signedPct(token.change1h)} 1h
          </span>
        </div>
        <div className="h5-intervals" role="group" aria-label="Chart interval">
          {intervals.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={value === interval}
              onClick={() => setChartInterval(value)}
            >
              {value}
            </button>
          ))}
        </div>
        <div className="h5-chart-box">
          {bars.length > 0 ? (
            <TokenChart candles={bars} markers={markers} />
          ) : candles.error !== undefined ? (
            <ErrorLine error={candles.error} onRetry={candles.reload} />
          ) : candles.loading ? (
            <Loading />
          ) : (
            <p className="h5-chart-empty muted">No chart data yet</p>
          )}
        </div>
        <div className="h5-card h5-stats">
          <KV label="Market cap" testId="h5-token-stat-mcap">
            {compactUsd(token.marketCapUsd)}
          </KV>
          <KV label="1h volume" testId="h5-token-stat-volume">
            {compactUsd(token.volume1hUsd)}
          </KV>
          <KV label="Liquidity" testId="h5-token-stat-liquidity">
            {compactUsd(token.liquidityUsd)}
          </KV>
          <KV label="Holders" testId="h5-token-stat-holders">
            {count(token.holders)}
          </KV>
          <KV label="Smart Money / KOL" testId="h5-token-stat-smart">
            {count(token.smartMoneyCount)} / {count(token.kolCount)}
          </KV>
        </div>
        <Tabs
          className="h5-token-tabs"
          items={tokenTabs}
          value={tab}
          onChange={setTab}
          testId="h5-token-tab"
        />
        <div className="h5-token-panel">
          {tab === "views" && <ViewsTab token={token} />}
          {tab === "trades" && <TradesTab token={token} openWallet={actions.openWallet} />}
          {tab === "holders" && <HoldersTab token={token} openWallet={actions.openWallet} />}
          {tab === "safety" && <SafetyTab token={token} />}
          {tab === "positions" && (
            <PositionsTab
              token={token}
              sell={() => actions.sell(token)}
              withdraw={() => actions.openTransfer("WITHDRAW")}
              openOrders={actions.openOrders}
            />
          )}
        </div>
      </div>
      <footer className="h5-bottom-bar">
        <button
          type="button"
          className="h5-btn buy"
          data-testid="h5-token-buy"
          onClick={() => actions.buy(token)}
        >
          Buy
        </button>
        <button
          type="button"
          className="h5-btn quick"
          data-testid="h5-token-quickbuy"
          onClick={() => actions.quickBuy(token)}
        >
          <BoltIcon size={16} /> {quick.amount} USDG
        </button>
      </footer>
    </section>
  );
}
