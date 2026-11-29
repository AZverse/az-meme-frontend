import { useState, type ReactNode } from "react";
import type { Token } from "../types";
import { listMarkets, type ChangeWindow, type MarketTab, type SortDirection } from "./api";
import { compactUsd, marketSubline, signedPct, tokenSymbol, tone, usdPrice } from "./format";
import { useRemote } from "./hooks";
import { BoltIcon, StarIcon } from "./icons";
import { useQuickBuy, useSession, usePrivateState } from "./session";
import { Avatar, Empty, ErrorLine, Loading, Tabs } from "./ui";

export interface TokenActions {
  openToken(token: Token): void;
  buy(token: Token): void;
  quickBuy(token: Token): void;
}

type SubTab = "trending" | "new" | "watchlist";
const subTabs: ReadonlyArray<{ value: SubTab; label: ReactNode }> = [
  { value: "trending", label: "Trending" },
  { value: "new", label: "New" },
  {
    value: "watchlist",
    label: (
      <>
        <StarIcon size={15} /> Watchlist
      </>
    ),
  },
];
const tabParam: Record<SubTab, MarketTab> = { trending: "hot", new: "new", watchlist: "watchlist" };

export function changeFor(token: Token, window: ChangeWindow): string | null | undefined {
  return window === "1h" ? token.change1h : token.change24h;
}
export function volumeFor(token: Token, window: ChangeWindow): string | null | undefined {
  return window === "1h" ? token.volume1hUsd : token.volume24hUsd;
}

export function MarketRow({
  token,
  window,
  newTab = false,
  actions,
}: {
  token: Token;
  window: ChangeWindow;
  newTab?: boolean;
  actions: TokenActions;
}) {
  const quick = useQuickBuy();
  const { watchlist } = usePrivateState();
  const symbol = tokenSymbol(token);
  const sub = marketSubline(token, newTab);
  const change = changeFor(token, window);
  const priceText = usdPrice(token.priceUsd);
  return (
    <div className="h5-mrow" data-testid="h5-discover-row" data-token={token.tokenAddress}>
      <button type="button" className="h5-mrow-main" onClick={() => actions.openToken(token)}>
        <span className="h5-mrow-token">
          <Avatar key={token.logo ?? ""} src={token.logo} seed={token.tokenAddress} />
          <span className="h5-mrow-names">
            <span className="h5-mrow-symbol">
              <span data-testid="h5-row-symbol">{symbol}</span>
              {watchlist.has(token.tokenAddress.toLowerCase()) && (
                <StarIcon size={13} filled className="h5-star-on" aria-label="In watchlist" />
              )}
            </span>
            <span className={`h5-mrow-sub${sub.warn ? " warn" : ""}`} data-testid="h5-row-subline">
              {sub.text}
            </span>
          </span>
        </span>
        <span className="h5-mrow-price">
          <strong data-testid="h5-row-price" className={priceText.length > 10 ? "long" : undefined}>
            {priceText}
          </strong>
          <span className={tone(change)} data-testid="h5-row-change">
            {signedPct(change)}
          </span>
        </span>
        <span className="h5-mrow-vol" data-testid="h5-row-volume">
          {compactUsd(volumeFor(token, window))}
        </span>
      </button>
      {quick.enabled ? (
        <button
          type="button"
          className="h5-mrow-action quick"
          data-testid="h5-row-quickbuy"
          onClick={() => actions.quickBuy(token)}
        >
          <BoltIcon size={14} /> {quick.amount}
        </button>
      ) : (
        <button
          type="button"
          className="h5-mrow-action"
          data-testid="h5-row-buy"
          onClick={() => actions.buy(token)}
        >
          Buy
        </button>
      )}
    </div>
  );
}

export function QuickBuyChip({ onOpen }: { onOpen(): void }) {
  const quick = useQuickBuy();
  return (
    <button
      type="button"
      className={`h5-quick-chip${quick.enabled ? " on" : ""}`}
      data-testid="h5-quickbuy-chip"
      aria-pressed={quick.enabled}
      onClick={onOpen}
    >
      <BoltIcon size={16} /> Quick buy · {quick.amount} USDG
    </button>
  );
}

export default function Discover({
  actions,
  openQuickSettings,
}: {
  actions: TokenActions;
  openQuickSettings(): void;
}) {
  const { walletSignedIn, login, loginPending } = useSession();
  const [tab, setTab] = useState<SubTab>("trending");
  const [window, setWindow] = useState<ChangeWindow>("1h");
  const [direction, setDirection] = useState<SortDirection | null>(null);
  const blocked = tab === "watchlist" && !walletSignedIn;
  const markets = useRemote(
    blocked ? null : `${tab}:${window}:${direction ?? "-"}`,
    (signal) => listMarkets(tabParam[tab], window, direction, signal),
    15_000,
  );
  const items = markets.data?.items ?? [];
  const nextDirection = (): SortDirection | null =>
    direction === null ? "desc" : direction === "desc" ? "asc" : null;
  return (
    <section className="h5-discover" data-testid="h5-discover">
      <Tabs
        className="h5-subtabs"
        items={subTabs}
        value={tab}
        onChange={setTab}
        testId="h5-discover-tab"
      />
      <div className="h5-controls">
        <QuickBuyChip onOpen={openQuickSettings} />
        <div className="h5-segment" role="group" aria-label="Change window">
          {(["1h", "24h"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={window === value}
              data-testid={`h5-window-${value}`}
              onClick={() => setWindow(value)}
            >
              {value}
            </button>
          ))}
        </div>
      </div>
      {blocked ? (
        <Empty
          icon={<StarIcon size={34} className="h5-empty-icon" />}
          title="No saved tokens"
          detail="Tap the star beside a token to add it."
          testId="h5-watchlist-empty"
        />
      ) : (
        <>
          {items.length > 0 && (
            <div className="h5-mtable-head">
              <span>Token</span>
              <span className="num">Price / {window}</span>
              <button
                type="button"
                className="num"
                data-testid="h5-sort-volume"
                aria-label={`Sort by ${window} volume`}
                onClick={() => setDirection(nextDirection())}
              >
                {window} Vol{direction === "desc" ? " ↓" : direction === "asc" ? " ↑" : ""}
              </button>
              <span className="num">Action</span>
            </div>
          )}
          {markets.error !== undefined && items.length === 0 ? (
            <ErrorLine error={markets.error} onRetry={markets.reload} />
          ) : markets.loading && !markets.data ? (
            <Loading />
          ) : items.length === 0 ? (
            tab === "watchlist" ? (
              <Empty
                icon={<StarIcon size={34} className="h5-empty-icon" />}
                title="No saved tokens"
                detail="Tap the star beside a token to add it."
                testId="h5-watchlist-empty"
              />
            ) : (
              <Empty title="No tokens yet" />
            )
          ) : (
            <div className="h5-mlist" data-testid="h5-discover-list">
              {items.map((token) => (
                <MarketRow
                  key={token.tokenAddress}
                  token={token}
                  window={window}
                  newTab={tab === "new"}
                  actions={actions}
                />
              ))}
            </div>
          )}
        </>
      )}
      {blocked && (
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
      )}
    </section>
  );
}
