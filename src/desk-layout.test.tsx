import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { change, compactMoney, signedMoney } from "./display";
import { preparationInput, type QuoteRequest, type ValidQuote } from "./quote-flow";
import { TradingPanel } from "./TradingPanel";
import { MemeAssets } from "./MemeFunds";
import { ApiError, memeAccountApi, memeApi, setAzToken } from "./api";
import { WalletProfile } from "./WalletProfile";
import { walletApi } from "./wallet-api";
import { UserStateProvider } from "./user-state";
import type { AccountSummary, Token } from "./types";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setAzToken(null);
});

describe("desktop number formats", () => {
  it("keeps compact money to four significant digits and two decimals", () => {
    expect(compactMoney("955620")).toBe("$955.6K");
    expect(compactMoney("7675000")).toBe("$7.68M");
    expect(compactMoney("9827")).toBe("$9.83K");
    expect(compactMoney(null)).toBe("—");
  });
  it("signs changes with one decimal and leaves unknown as a dash", () => {
    expect(change("6.07738")).toBe("+6.1%");
    expect(change("-8.8")).toBe("-8.8%");
    expect(change("0.01")).toBe("0.0%");
    expect(change(undefined)).toBe("—");
    expect(signedMoney("2000")).toBe("+$2K");
    expect(signedMoney("-14.6")).toBe("-$14.6");
  });
});

const wallet = `0x${"1".repeat(40)}`;
const token = {
  chainId: 4663,
  tokenAddress: `0x${"2".repeat(40)}`,
  symbol: "MEME",
  name: "Meme",
  decimals: 18,
  priceUsd: "1",
  marketCapUsd: null,
  volume24hUsd: null,
  change24h: null,
  holders: null,
  ageSeconds: null,
  security: { isHoneypot: false, buyTaxPct: null, sellTaxPct: null },
} as Token;
const account: AccountSummary = {
  fundingModel: "SHARED_TREASURY",
  treasury: { address: wallet, balances: [{ asset: "USDG", available: "1000", frozen: "0" }] },
  quoteBalances: [{ asset: "USDG", available: "100", frozen: "0" }],
  positions: [],
  quota: { enabled: true, limitUsd: "1000", remainingBuyUsd: "999" },
};

describe("trade panel slippage", () => {
  it("sends a fixed slippage as MANUAL bps and repeats the mode at preparation", async () => {
    const create = vi.spyOn(memeApi, "createQuote").mockRejectedValue(new Error("offline"));
    render(
      <TradingPanel
        token={token}
        account={account}
        walletAddress={wallet}
        quickBuyAmounts={["10"]}
        onAccountRefresh={vi.fn()}
      />,
    );
    expect(screen.getByTestId("trade-quota")).toHaveTextContent("999 USDG");
    await waitFor(() =>
      expect(create).toHaveBeenLastCalledWith(
        expect.not.objectContaining({ slippageMode: "MANUAL" }),
        expect.any(AbortSignal),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: /Slippage limit Auto/ }));
    fireEvent.click(screen.getByRole("button", { name: "10%" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(screen.queryByRole("dialog", { name: "Slippage" })).toBeNull();
    await waitFor(() =>
      expect(create).toHaveBeenLastCalledWith(
        expect.objectContaining({ purpose: "ESTIMATE", slippageMode: "MANUAL", slippageBps: 1000 }),
        expect.any(AbortSignal),
      ),
    );
    const request: QuoteRequest = {
      side: "BUY",
      tokenAddress: token.tokenAddress,
      settlementAsset: "USDG",
      amountIn: "10",
      purpose: "ESTIMATE",
      slippageMode: "MANUAL",
      slippageBps: 1000,
    };
    const estimate = {
      ...request,
      quoteId: "q",
      expiresAt: Date.now() + 60_000,
      minOut: "9",
      slippageBps: 1000,
      feeConfigVersion: "1",
    } as unknown as ValidQuote;
    expect(preparationInput(request, estimate)).toMatchObject({
      purpose: "PREPARE_EXECUTION",
      slippageMode: "MANUAL",
      slippageBps: 1000,
    });
  });

  it("rejects a custom slippage outside 0–99.99%", () => {
    render(
      <TradingPanel
        token={token}
        account={account}
        walletAddress={wallet}
        onAccountRefresh={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Slippage limit/ }));
    fireEvent.change(screen.getByLabelText("Custom slippage percent"), {
      target: { value: "120" },
    });
    expect(screen.getByRole("button", { name: "Confirm" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Custom slippage percent"), {
      target: { value: "2.5" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(screen.getByRole("button", { name: /Slippage limit 2.5%/ })).toBeVisible();
  });
});

describe("positions assets", () => {
  it("lists meme-account balances with trade and transfer actions", async () => {
    setAzToken("az");
    vi.spyOn(memeAccountApi, "balances").mockResolvedValue({
      balances: [
        {
          currency: "USDT",
          total: "671.69",
          available: "600",
          frozen: "71.69",
          tradeFrozen: "71.69",
          withdrawFrozen: "0",
        },
      ],
      quota: null,
    } as never);
    const onTrade = vi.fn();
    const onTransfer = vi.fn();
    render(<MemeAssets onTrade={onTrade} onTransfer={onTransfer} />);
    const row = await screen.findByTestId("asset-row");
    expect(row).toHaveTextContent("USDT671.69$1$671.69");
    fireEvent.click(screen.getByRole("button", { name: "Trade" }));
    fireEvent.click(screen.getByRole("button", { name: "Transfer" }));
    expect(onTrade).toHaveBeenCalledOnce();
    expect(onTransfer).toHaveBeenCalledOnce();
  });

  it("asks for the AZ login before showing balances", () => {
    const onConnect = vi.fn().mockResolvedValue(true);
    render(<MemeAssets onConnect={onConnect} />);
    fireEvent.click(screen.getByRole("button", { name: "Log in to AZ" }));
    expect(onConnect).toHaveBeenCalledOnce();
  });
});

describe("wallet panel errors", () => {
  it("shows one short line and keeps the server code in the title", async () => {
    vi.spyOn(walletApi, "profile").mockResolvedValue(null as never);
    vi.spyOn(walletApi, "activities").mockResolvedValue({ items: [], nextCursor: null });
    vi.spyOn(walletApi, "positions").mockRejectedValue(
      new ApiError("MEME_HOLDINGS_LIMIT", "持仓币种超过读取范围", 409),
    );
    render(
      <UserStateProvider userId={null}>
        <WalletProfile address={wallet} onClose={vi.fn()} onToken={vi.fn()} docked />
      </UserStateProvider>,
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Some wallet data is unavailable");
    expect(alert).not.toHaveTextContent("持仓");
    expect(alert).toHaveAttribute("title", "MEME_HOLDINGS_LIMIT: 持仓币种超过读取范围");
    expect(screen.getByRole("dialog", { name: "Wallet profile" })).not.toHaveAttribute(
      "aria-modal",
    );
  });
});
