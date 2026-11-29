import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAzToken, setSessionToken } from "../api";
import type { Token } from "../types";
import H5App from "./H5App";
import { MINUS } from "./format";

vi.mock("./TokenChart", () => ({ default: () => <div data-testid="h5-token-chart" /> }));

const token = (over: Partial<Token>): Token =>
  ({
    chainId: 4663,
    tokenAddress: "0x869ccd10be49b353abd5ebd9d47950e705f04eb6",
    symbol: "PICKLE",
    name: "Pickle",
    logo: null,
    priceUsd: "0.000020846752630503391420396797274965",
    marketCapUsd: "20846.75",
    liquidityUsd: "9442.8",
    volume1hUsd: "6526.21848586",
    volume24hUsd: "16620.81841811",
    change1h: "32.149290325557177647644249939858098",
    change24h: "-604.92",
    holders: 80,
    ageSeconds: 9657,
    smartMoneyCount: null,
    kolCount: 5,
    lifecycle: { state: "CURVE", progressPct: "68", source: "LOCAL" },
    security: {
      isHoneypot: false,
      buyTaxPct: "0",
      sellTaxPct: "0",
      isRenounced: true,
      isOpenSource: true,
      top10HolderPct: "25.94",
    },
    ...over,
  }) as Token;

const markets = [
  token({}),
  token({
    tokenAddress: "0x0000000000000000000000000000000000000abc",
    symbol: "YOLO",
    name: "Options Degen",
    lifecycle: { state: "NEAR_GRADUATION", progressPct: "95", source: "LOCAL" },
  }),
  token({
    tokenAddress: "0x0000000000000000000000000000000000000def",
    symbol: "STONKFLY",
    lifecycle: { state: "GRADUATED", progressPct: "100", source: "LOCAL" },
  }),
];

const activity = {
  eventId: "e1",
  chainId: 4663,
  address: "0x79bf0000000000000000000000000000000015d0",
  token: "0x0000000000000000000000000000000000000abc",
  txHash: "0x1",
  blockNumber: 1,
  transactionIndex: 0,
  timestampMs: Date.now() - 36_000,
  kind: "BUY",
  quantityAtomic: "1",
  decimals: 18,
  amountUsd: "4100.5",
  realizedPnlUsd: null,
  cycleClosed: false,
  closedCyclePnlUsd: null,
  gap: null,
  source: "LOCAL_TRANSFERS",
  walletName: "Spicy Jay",
  tokenSymbol: "APIE",
};

type Handler = (url: URL, init?: RequestInit) => unknown;
let routes: Array<[RegExp, Handler]>;
let fetchMock: ReturnType<typeof vi.fn>;

function ok(result: unknown) {
  return new Response(JSON.stringify({ rc: 0, mc: "SUCCESS", ma: [], result }), { status: 200 });
}

function requested(pattern: RegExp): string[] {
  return fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => pattern.test(url));
}

beforeEach(() => {
  localStorage.clear();
  setAzToken(null);
  setSessionToken(null);
  window.location.hash = "";
  routes = [
    [/\/config$/, () => ({ chainId: 4663, chainName: "Robinhood Chain", minBuyAmountUsd: "1" })],
    [/\/markets\?/, () => ({ items: markets, stale: false })],
    [/\/activities\?/, () => ({ items: [activity], nextCursor: null })],
  ];
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const route = routes.find(([pattern]) => pattern.test(url.pathname + url.search));
    if (!route)
      return new Response(JSON.stringify({ rc: 404, mc: "MEME_NOT_FOUND", ma: [], result: null }), {
        status: 404,
      });
    return ok(route[1](url, init));
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setAzToken(null);
  setSessionToken(null);
});

describe("MemeBot H5 logged out", () => {
  it("renders public Discover rows, the live ribbon and a Log in button", async () => {
    render(<H5App />);
    const rows = await screen.findAllByTestId("h5-discover-row");
    expect(rows).toHaveLength(3);
    const first = within(rows[0]!);
    expect(first.getByTestId("h5-row-symbol")).toHaveTextContent("PICKLE");
    expect(first.getByTestId("h5-row-subline")).toHaveTextContent("Pickle · 2h");
    expect(first.getByTestId("h5-row-price")).toHaveTextContent("$0.00002085");
    expect(first.getByTestId("h5-row-change")).toHaveTextContent("+32.1%");
    expect(first.getByTestId("h5-row-volume")).toHaveTextContent("$6.5K");
    expect(screen.getByTestId("h5-login")).toHaveTextContent("Log in");
    expect(await screen.findByTestId("h5-live-ribbon")).toHaveTextContent(
      "LiveSpicy JayboughtAPIE$4.1K",
    );
    // Private account calls are never made without a login.
    expect(requested(/meme-account|\/account\//)).toEqual([]);
  });

  it("sends the server sort and the 24h window", async () => {
    render(<H5App />);
    await screen.findAllByTestId("h5-discover-row");
    fireEvent.click(screen.getByTestId("h5-sort-volume"));
    await waitFor(() =>
      expect(requested(/sort=volume1hUsd&direction=desc/).length).toBeGreaterThan(0),
    );
    fireEvent.click(screen.getByTestId("h5-window-24h"));
    await waitFor(() =>
      expect(requested(/interval=24h&sort=volume24hUsd&direction=desc/).length).toBeGreaterThan(0),
    );
    expect(screen.getByText("Price / 24h")).toBeInTheDocument();
  });

  it("shows launch lifecycle sublines on the New tab", async () => {
    render(<H5App />);
    await screen.findAllByTestId("h5-discover-row");
    fireEvent.click(screen.getByTestId("h5-discover-tab-new"));
    await waitFor(() => expect(requested(/tab=new/).length).toBeGreaterThan(0));
    await waitFor(() =>
      expect(screen.getAllByTestId("h5-row-subline").map((node) => node.textContent)).toEqual([
        "On curve · 2h",
        "Graduating soon",
        "Graduated",
      ]),
    );
  });

  it("shows the watchlist empty state without requesting private data", async () => {
    render(<H5App />);
    await screen.findAllByTestId("h5-discover-row");
    fireEvent.click(screen.getByTestId("h5-discover-tab-watchlist"));
    expect(screen.getByTestId("h5-watchlist-empty")).toHaveTextContent("No saved tokens");
    expect(requested(/tab=watchlist/)).toEqual([]);
  });

  it("applies Smart Money filters to the activities query", async () => {
    window.location.hash = "#/smart-money";
    render(<H5App />);
    expect(await screen.findByTestId("h5-sm-count")).toHaveTextContent("1 trades");
    const row = screen.getByTestId("h5-sm-row");
    expect(row).toHaveTextContent("Spicy Jay");
    expect(row).toHaveTextContent("Bought APIE");
    fireEvent.click(screen.getByTestId("h5-sm-side"));
    fireEvent.click(screen.getByTestId("h5-filter-side-SELL"));
    fireEvent.click(screen.getByTestId("h5-filter-amount-2000"));
    fireEvent.click(screen.getByTestId("h5-filter-apply"));
    await waitFor(() =>
      expect(requested(/scope=ALL&side=SELL&minUsd=2000&limit=100/).length).toBe(1),
    );
    expect(screen.getByTestId("h5-sm-side")).toHaveTextContent("Side: Sells");
    expect(screen.getByTestId("h5-sm-amount")).toHaveTextContent("Amount: ≥ $2K");
  });

  it("asks for a login on Positions & Orders", async () => {
    window.location.hash = "#/positions";
    render(<H5App />);
    expect(await screen.findByTestId("h5-portfolio-logged-out")).toBeInTheDocument();
  });
});

describe("MemeBot H5 logged in", () => {
  beforeEach(() => {
    setAzToken("test-az-token");
    routes.push(
      [
        /meme-account\/balances$/,
        () => ({
          userId: "1",
          balances: [
            { currency: "USDG", total: "1280.5", available: "1280.5", frozen: "0" },
            { currency: "USDT", total: "671.69", available: "671.69", frozen: "0" },
            { currency: "USDC", total: "0", available: "0", frozen: "0" },
          ],
          quota: { enabled: true, limitUsd: "1000", remainingBuyUsd: "1000" },
        }),
      ],
      [
        /\/account\/summary$/,
        () => ({
          quoteBalances: [],
          positions: [
            {
              tokenAddress: markets[0]!.tokenAddress,
              symbol: "PICKLE",
              available: "56090",
              costUsd: "10",
              valueUsd: "10.5",
              unrealizedPnlUsd: "-2",
            },
            {
              tokenAddress: markets[1]!.tokenAddress,
              symbol: "YOLO",
              available: "1",
              costUsd: "2",
              valueUsd: "4.25",
              unrealizedPnlUsd: "1.5",
            },
          ],
        }),
      ],
      [/\/account\/transactions\?/, () => ({ items: [] })],
    );
  });

  it("shows the USDG balance and the positions summary", async () => {
    window.location.hash = "#/positions";
    render(<H5App />);
    await waitFor(() =>
      expect(screen.getByTestId("h5-po-available")).toHaveTextContent("1,280.50 USDG"),
    );
    expect(screen.getByTestId("h5-header-balance")).toHaveTextContent("1,280.50 USDG");
    await waitFor(() =>
      expect(screen.getByTestId("h5-po-position-value")).toHaveTextContent("$14.75"),
    );
    expect(screen.getByTestId("h5-po-unrealized")).toHaveTextContent(`${MINUS}$0.50`);
    expect(screen.getAllByTestId("h5-asset-row").map((row) => row.textContent)).toEqual([
      "USDG1,280.50$1,280.50",
      "USDT671.69$671.69",
    ]);
    fireEvent.click(screen.getByTestId("h5-po-tab-positions"));
    const cards = screen.getAllByTestId("h5-position-card");
    expect(cards).toHaveLength(2);
    expect(within(cards[0]!).getByTestId("h5-position-amount")).toHaveTextContent("56.09K");
    fireEvent.click(screen.getByTestId("h5-po-tab-orders"));
    expect(await screen.findByTestId("h5-po-orders-empty")).toHaveTextContent(
      "No orders yetFilled and canceled orders appear here.",
    );
  });

  it("shows token stats with unknown values as a dash", async () => {
    routes.push(
      [/\/tokens\/0x[0-9a-f]+$/, () => markets[0]],
      [/\/candles\?/, () => ({ items: [], gaps: [], availability: "COMPLETE", coverage: {} })],
      [/\/callouts\?/, () => ({ items: [] })],
    );
    window.location.hash = `#/token/${markets[0]!.tokenAddress}`;
    render(<H5App />);
    expect(await screen.findByTestId("h5-token-symbol")).toHaveTextContent("PICKLE");
    expect(screen.getByTestId("h5-token-stat-mcap")).toHaveTextContent("$20.8K");
    expect(screen.getByTestId("h5-token-stat-holders")).toHaveTextContent("80");
    expect(screen.getByTestId("h5-token-stat-smart")).toHaveTextContent("— / 5");
    expect(await screen.findByText("No posts yet")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("h5-token-tab-safety"));
    expect(screen.getByTestId("h5-safety-honeypot")).toHaveTextContent("No");
    expect(screen.queryByText(/risk/i)).toBeNull();
  });

  it("estimates in the buy sheet and never submits on its own", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname.endsWith("/quotes"))
        return new Response(
          JSON.stringify({
            rc: 403,
            mc: "MEME_TRADING_DISABLED",
            ma: ["TRADING_ORDERS_ENABLED=false"],
            result: null,
          }),
          { status: 403 },
        );
      const route = routes.find(([pattern]) => pattern.test(url.pathname + url.search));
      return route ? ok(route[1](url, init)) : new Response("{}", { status: 404 });
    });
    render(<H5App />);
    const rows = await screen.findAllByTestId("h5-discover-row");
    await waitFor(() =>
      expect(screen.getByTestId("h5-header-balance")).toHaveTextContent("1,280.50 USDG"),
    );
    fireEvent.click(within(rows[0]!).getByTestId("h5-row-buy"));
    expect(await screen.findByTestId("h5-buy-sheet")).toBeInTheDocument();
    expect(screen.getByTestId("h5-trade-available")).toHaveTextContent("1,280.50 USDG");
    fireEvent.change(screen.getByTestId("h5-trade-input"), { target: { value: "25" } });
    const error = await screen.findByTestId("h5-trade-error", {}, { timeout: 2000 });
    expect(error).toHaveTextContent("Trading is not open yet");
    expect(error).toHaveAttribute("title", "MEME_TRADING_DISABLED");
    const quoteBodies = fetchMock.mock.calls
      .filter(([url]) => String(url).endsWith("/quotes"))
      .map(([, init]) => JSON.parse(String((init as RequestInit).body)) as { purpose: string });
    expect(quoteBodies.length).toBeGreaterThan(0);
    expect(quoteBodies.every((body) => body.purpose === "ESTIMATE")).toBe(true);
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(
      fetchMock.mock.calls.filter(
        ([url, init]) =>
          String(url).includes("/account/transactions") &&
          (init as RequestInit | undefined)?.method === "POST",
      ),
    ).toEqual([]);
  });
});
