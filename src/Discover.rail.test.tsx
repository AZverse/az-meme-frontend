import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import Discover from "./Discover";
vi.mock("./user-state", () => ({
  useUserState: () => ({ watchlist: new Set(), authenticated: false, quickBuyAmounts: ["10"] }),
}));
vi.mock("./api", () => ({
  request: vi.fn(),
  requestPublicMarket: vi.fn().mockResolvedValue({
    items: [
      {
        tokenAddress: "0x1234",
        symbol: "TEST",
        priceUsd: "0.001",
        marketCapUsd: "7670000",
        change1h: "6.07738",
        change24h: "100",
        volume1hUsd: "1",
      },
    ],
    stale: false,
  }),
  memeApi: { getWsTicket: vi.fn().mockRejectedValue(new Error("offline test")) },
  wsBaseUrl: "ws://localhost",
}));
afterEach(cleanup);
it("uses actual 1h change and compact MC in the detail rail", async () => {
  render(<Discover compact onToken={vi.fn()} onQuickBuy={vi.fn()} onConnect={vi.fn()} />);
  expect(await screen.findByText("$7.67M", { exact: false })).toHaveAttribute("title", "7670000");
  expect(screen.getByText("+6.1%", { exact: false })).toHaveTextContent("1h");
  expect(screen.queryByText("100%", { exact: false })).toBeNull();
});

it("renders New lifecycle in its own status column", async () => {
  render(<Discover onToken={vi.fn()} onQuickBuy={vi.fn()} onConnect={vi.fn()} />);
  await screen.findByText("TEST");
  fireEvent.click(screen.getByRole("button", { name: "New" }));
  expect(await screen.findByRole("columnheader", { name: "Status" })).toBeVisible();
  await screen.findByText("TEST");
  expect(screen.getAllByRole("row")[1].children).toHaveLength(11);
});

it("uses the reference controls for watchlist, interval and quick buy", async () => {
  render(<Discover onToken={vi.fn()} onQuickBuy={vi.fn()} onConnect={vi.fn()} />);
  await screen.findByText("TEST");
  expect(
    screen.getByRole("button", { name: "Watchlist" }).querySelector(".icon-star"),
  ).not.toBeNull();
  const interval = screen.getByLabelText("Market interval");
  expect(interval).toHaveClass("interval-control");
  expect(interval.querySelectorAll("button")).toHaveLength(2);
  const quickBuy = screen.getByLabelText("Quick buy amount");
  expect(quickBuy.closest(".quick-presets")?.querySelector(".icon-bolt")).not.toBeNull();
  expect(quickBuy).toHaveValue("10");
});

it("splits each row into a quick-buy chip and a Buy button that opens the token", async () => {
  const onQuickBuy = vi.fn();
  const onToken = vi.fn();
  render(<Discover query="" onToken={onToken} onQuickBuy={onQuickBuy} onConnect={vi.fn()} />);
  await screen.findByText("TEST");
  expect(screen.queryByLabelText("Search token name or address")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Quick buy TEST with 10 USDG" }));
  expect(onQuickBuy).toHaveBeenCalledWith(expect.objectContaining({ symbol: "TEST" }), "10");
  fireEvent.click(screen.getByRole("button", { name: "Buy" }));
  expect(onToken).toHaveBeenCalledWith(expect.objectContaining({ symbol: "TEST" }));
  expect(screen.getByTestId("market-row")).toHaveTextContent("+6.1%");
});

it("shows the empty watchlist with a connect action for guests", async () => {
  const onConnect = vi.fn();
  render(<Discover onToken={vi.fn()} onQuickBuy={vi.fn()} onConnect={onConnect} />);
  await screen.findByText("TEST");
  fireEvent.click(screen.getByRole("button", { name: "Watchlist" }));
  expect(screen.getByText("No Data")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Connect wallet" }));
  expect(onConnect).toHaveBeenCalledOnce();
});
