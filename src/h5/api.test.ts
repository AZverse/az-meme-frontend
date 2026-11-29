import { afterEach, describe, expect, it, vi } from "vitest";
import { memeApi } from "../api";
import type { WalletProfileData } from "../wallet-types";
import {
  activityQuery,
  listActivities,
  listCallouts,
  listMarkets,
  listTrades,
  marketQuery,
  positionPnlPct,
  positionTotals,
  type H5Position,
} from "./api";
import { MINUS } from "./format";
import { markerTimes } from "./TokenDetail";
import { shareOf, tradeProblem } from "./TradeSheet";
import { walletStats, xHandle } from "./WalletDetail";

function envelope(result: unknown) {
  return new Response(JSON.stringify({ rc: 0, mc: "SUCCESS", ma: [], result }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("market list requests", () => {
  it("adds the server sort only when a direction is chosen", () => {
    expect(marketQuery("hot", "1h", null)).toBe("tab=hot&interval=1h&limit=100");
    expect(marketQuery("new", "24h", "asc")).toBe(
      "tab=new&interval=24h&limit=100&sort=volume24hUsd&direction=asc",
    );
  });

  it("maps Trending to tab=hot with the window and volume sort", async () => {
    const fetch = vi.fn(async (_input: RequestInfo | URL) => envelope({ items: [], stale: false }));
    vi.stubGlobal("fetch", fetch);
    await listMarkets("hot", "1h", "desc");
    expect(String(fetch.mock.calls[0]![0])).toContain(
      "/sapi/v1/meme/markets?tab=hot&limit=100&interval=1h&sort=volume1hUsd&direction=desc",
    );
  });

  it("keeps the shared getMarkets default URL for existing callers", async () => {
    const fetch = vi.fn(async (_input: RequestInfo | URL) => envelope({ items: [], stale: false }));
    vi.stubGlobal("fetch", fetch);
    await memeApi.getMarkets();
    expect(String(fetch.mock.calls[0]![0])).toMatch(/\/sapi\/v1\/meme\/markets\?tab=hot&limit=50$/);
  });
});

describe("token tab requests", () => {
  it("keeps the callouts and older-trades URLs", async () => {
    const fetch = vi.fn(async (_input: RequestInfo | URL) =>
      envelope({ items: [], nextCursor: null }),
    );
    vi.stubGlobal("fetch", fetch);
    await listCallouts("0xabc", 4663, false);
    await listCallouts("0xabc", 4663, true);
    await listTrades("0xabc", "c1");
    const urls = fetch.mock.calls.map(([input]) => String(input));
    expect(urls[0]).toMatch(/\/sapi\/v1\/meme\/tokens\/0xabc\/callouts\?chainId=4663&limit=100$/);
    expect(urls[1]).toMatch(/\/tokens\/0xabc\/callouts\?chainId=4663&holders=1&limit=100$/);
    expect(urls[2]).toMatch(/\/sapi\/v1\/meme\/tokens\/0xabc\/trades\?limit=100&cursor=c1$/);
  });
});

describe("smart money filters", () => {
  it("turns filters into the activities query", () => {
    expect(activityQuery({ scope: "ALL", side: "ALL", minUsd: "ALL" })).toBe("scope=ALL&limit=100");
    expect(activityQuery({ scope: "KOL", side: "SELL", minUsd: "2000" })).toBe(
      "scope=KOL&side=SELL&minUsd=2000&limit=100",
    );
  });

  it("requests the filtered feed", async () => {
    const fetch = vi.fn(async (_input: RequestInfo | URL) =>
      envelope({ items: [], nextCursor: null }),
    );
    vi.stubGlobal("fetch", fetch);
    await listActivities({ scope: "ALL", side: "BUY", minUsd: "500" });
    expect(String(fetch.mock.calls[0]![0])).toContain(
      "/sapi/v1/meme/activities?scope=ALL&side=BUY&minUsd=500&limit=100",
    );
  });
});

describe("wallet stats mapping", () => {
  it("maps 7d PnL, win rate fraction and unrealized PnL", () => {
    const profile = {
      stats: { realizedPnlUsd: "15477.858386867927", winRate: "0.936147186147186147" },
      unrealizedPnlUsd: "-2450.11",
    } as unknown as WalletProfileData;
    expect(walletStats(profile)).toEqual({
      pnl: "+$15.5K",
      pnlTone: "up",
      winRate: "93.6%",
      unrealized: `${MINUS}$2.5K`,
      unrealizedTone: "down",
    });
  });

  it("shows unknown stats as a dash, never 0", () => {
    const stats = walletStats({ stats: null, unrealizedPnlUsd: null } as WalletProfileData);
    expect([stats.pnl, stats.winRate, stats.unrealized]).toEqual(["—", "—", "—"]);
  });

  it("reads the X handle from the profile URL", () => {
    expect(xHandle("https://x.com/spicyjay")).toBe("@spicyjay");
    expect(xHandle("https://twitter.com/@Some_One/status/1")).toBe("@Some_One");
    expect(xHandle("https://example.com/a")).toBeNull();
    expect(xHandle(null)).toBeNull();
  });
});

describe("positions summary", () => {
  const row = (valueUsd: string | null, unrealizedPnlUsd: string | null): H5Position => ({
    tokenAddress: "0x1",
    symbol: "A",
    available: "1",
    costUsd: "10",
    valueUsd,
    unrealizedPnlUsd,
  });

  it("sums position value and unrealized PnL", () => {
    expect(positionTotals([row("10.5", "-2"), row("4.25", "1.5")])).toEqual({
      valueUsd: 14.75,
      unrealizedPnlUsd: -0.5,
    });
    expect(positionTotals([])).toEqual({ valueUsd: 0, unrealizedPnlUsd: 0 });
  });

  it("makes the total unknown when one row is unknown", () => {
    expect(positionTotals([row("10", "1"), row(null, null)])).toEqual({
      valueUsd: null,
      unrealizedPnlUsd: null,
    });
  });

  it("derives PnL percent from cost when the server omits it", () => {
    expect(positionPnlPct(row("12", "2"))).toBe("20");
    expect(positionPnlPct({ ...row("12", null) })).toBeNull();
  });
});

describe("trade helpers", () => {
  it("validates the amount before submit", () => {
    const base = { side: "BUY" as const, available: "100", minBuy: "1", quotaRemaining: "50" };
    expect(tradeProblem({ ...base, amount: "" })).toBe("Enter an amount");
    expect(tradeProblem({ ...base, amount: "0.5" })).toBe("Minimum is 1 USDG");
    expect(tradeProblem({ ...base, amount: "101" })).toBe("Insufficient balance");
    expect(tradeProblem({ ...base, amount: "60" })).toBe("Above your remaining quota");
    expect(tradeProblem({ ...base, amount: "25" })).toBeNull();
    expect(tradeProblem({ ...base, amount: "5", available: null })).toBe("Balance unavailable");
  });

  it("splits a sell balance without float rounding", () => {
    expect(shareOf("6145", 25, 18)).toBe("1536.25");
    expect(shareOf("0.000000000000000003", 50, 18)).toBe("0.000000000000000001");
    expect(shareOf("10", 100, 0)).toBe("10");
  });

  it("buckets own fills into candle times", () => {
    expect(
      markerTimes(
        [
          { timestampMs: 1_795_930_846_000, side: "BUY" },
          { t: 1_795_930_000, kind: "SELL" },
          { side: "BUY" },
        ],
        "1h",
      ),
    ).toEqual([
      { time: 1_795_928_400, side: "BUY" },
      { time: 1_795_928_400, side: "SELL" },
    ]);
  });
});
