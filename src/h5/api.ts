import { memeApi, request, requestAz, requestPublicMarket } from "../api";
import type { CalloutItem } from "../Callout";
import type { AccountSummary, Token, Trade } from "../types";
import type { ActivityPage, WalletActivity } from "../wallet-types";

const root = "/sapi/v1/meme";

export type MarketTab = "hot" | "new" | "watchlist";
export type ChangeWindow = "1h" | "24h";
export type SortDirection = "desc" | "asc";

interface MarketPage {
  items: Token[];
  stale?: boolean;
  nextCursor?: string | null;
  lifecycleCounts?: Record<string, number>;
}

function volumeSortField(window: ChangeWindow): "volume1hUsd" | "volume24hUsd" {
  return window === "1h" ? "volume1hUsd" : "volume24hUsd";
}

/** Query string for one market tab; the volume order is applied by the server. */
export function marketQuery(
  tab: MarketTab,
  window: ChangeWindow,
  direction: SortDirection | null,
): string {
  const query = new URLSearchParams({ tab, interval: window, limit: "100" });
  if (direction) {
    query.set("sort", volumeSortField(window));
    query.set("direction", direction);
  }
  return query.toString();
}

export function listMarkets(
  tab: MarketTab,
  window: ChangeWindow,
  direction: SortDirection | null,
  signal?: AbortSignal,
): Promise<MarketPage> {
  if (tab === "watchlist")
    // The watchlist is private and needs the wallet sign-in session.
    return request<MarketPage>(`${root}/markets?${marketQuery(tab, window, direction)}`, {
      signal,
    });
  return memeApi.getMarkets(tab, {
    interval: window,
    limit: 100,
    signal,
    ...(direction ? { sort: volumeSortField(window), direction } : {}),
  });
}

export function searchMarkets(query: string, signal?: AbortSignal): Promise<MarketPage> {
  return requestPublicMarket<MarketPage>(
    `${root}/markets?${new URLSearchParams({ query, limit: "50" }).toString()}`,
    { signal },
  );
}

export type ActivityScope = "ALL" | "FOLLOWING" | "KOL";
export type ActivitySide = "ALL" | "BUY" | "SELL";
export type ActivityMinUsd = "ALL" | "500" | "2000";
export interface ActivityFilters {
  scope: ActivityScope;
  side: ActivitySide;
  minUsd: ActivityMinUsd;
}

export function activityQuery(filters: ActivityFilters, limit = 100): string {
  const query = new URLSearchParams({ scope: filters.scope });
  if (filters.side !== "ALL") query.set("side", filters.side);
  if (filters.minUsd !== "ALL") query.set("minUsd", filters.minUsd);
  query.set("limit", String(limit));
  return query.toString();
}

export function listActivities(
  filters: ActivityFilters,
  signal?: AbortSignal,
  limit = 100,
): Promise<ActivityPage> {
  const path = `${root}/activities?${activityQuery(filters, limit)}`;
  // Following is private to the signed-in wallet; other scopes are public market data.
  return (filters.scope === "FOLLOWING" ? request : requestPublicMarket)<ActivityPage>(path, {
    signal,
  });
}

export async function latestActivity(signal?: AbortSignal): Promise<WalletActivity | null> {
  const page = await listActivities({ scope: "ALL", side: "ALL", minUsd: "ALL" }, signal, 1);
  return page.items[0] ?? null;
}

export type H5Callout = CalloutItem & {
  authorLabels?: string[];
  authorEntryMarketCapUsd?: string | null;
  priceChangeSincePostPct?: string | null;
};

export function listCallouts(
  tokenAddress: string,
  chainId: number,
  holdersOnly: boolean,
  signal?: AbortSignal,
): Promise<{ items: H5Callout[]; available?: boolean }> {
  return requestPublicMarket(
    `${root}/tokens/${tokenAddress}/callouts?chainId=${chainId}${holdersOnly ? "&holders=1" : ""}&limit=100`,
    { signal },
  );
}

export type H5Trade = Trade & {
  labels?: string[];
  traderBuyCount?: number | null;
  traderSellCount?: number | null;
};

export function listTrades(
  tokenAddress: string,
  cursor?: string,
  signal?: AbortSignal,
): Promise<{ items: H5Trade[]; nextCursor: string | null }> {
  return memeApi.getTrades(tokenAddress, cursor, signal);
}

/** The signed-in user's own confirmed fills on one token, used as chart markers. */
export interface AccountMarker {
  t?: number;
  timestampMs?: number;
  side?: "BUY" | "SELL";
  kind?: string;
}

export function accountMarkers(
  tokenAddress: string,
  fromMs: number,
  toMs: number,
  signal?: AbortSignal,
): Promise<{ items: AccountMarker[] }> {
  const query = new URLSearchParams({
    token: tokenAddress,
    fromMs: String(fromMs),
    toMs: String(toMs),
  });
  return requestAz(`${root}/account/markers?${query.toString()}`, { signal });
}

/** Position rows carry more valuation facts than the shared type declares. */
export type H5Position = AccountSummary["positions"][number] & {
  name?: string | null;
  logo?: string | null;
  quantity?: string | null;
  unrealizedPnlUsd?: string | null;
  unrealizedPnlPct?: string | null;
  averageEntryMarketCapUsd?: string | null;
};

export function positionOf(
  positions: readonly H5Position[] | undefined,
  tokenAddress: string,
): H5Position | undefined {
  return positions?.find((row) => row.tokenAddress.toLowerCase() === tokenAddress.toLowerCase());
}

interface PositionTotals {
  valueUsd: number | null;
  unrealizedPnlUsd: number | null;
}

/** Sums position value and unrealized PnL; one unknown row makes the total unknown. */
export function positionTotals(positions: readonly H5Position[]): PositionTotals {
  const sum = (pick: (row: H5Position) => string | null | undefined): number | null => {
    let total = 0;
    for (const row of positions) {
      const value = pick(row);
      if (value === null || value === undefined || !Number.isFinite(Number(value))) return null;
      total += Number(value);
    }
    return total;
  };
  return {
    valueUsd: sum((row) => row.valueUsd),
    unrealizedPnlUsd: sum((row) => row.unrealizedPnlUsd),
  };
}

export function positionPnlPct(row: H5Position): string | null {
  if (row.unrealizedPnlPct != null) return row.unrealizedPnlPct;
  const pnl = Number(row.unrealizedPnlUsd);
  const cost = Number(row.costUsd);
  if (row.unrealizedPnlUsd == null || row.costUsd == null || !cost || !Number.isFinite(pnl))
    return null;
  return String((pnl / cost) * 100);
}

export function walletActivities(address: string, signal?: AbortSignal): Promise<ActivityPage> {
  return requestPublicMarket<ActivityPage>(
    `${root}/wallets/${encodeURIComponent(address)}/activities?limit=50`,
    { signal },
  );
}
