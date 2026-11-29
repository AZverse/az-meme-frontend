import { useEffect, useState } from "react";
import type { Token } from "../types";
import { latestActivity, type H5Position } from "./api";
import Discover, { type TokenActions } from "./Discover";
import { balance, compactUsd, tokenSymbol } from "./format";
import { useRemote } from "./hooks";
import {
  BackIcon,
  BrowserIcon,
  ChevronDown,
  ChevronRight,
  HomeIcon,
  MarketIcon,
  PortfolioIcon,
  SearchIcon,
  WalletIcon,
} from "./icons";
import Portfolio, { type PortfolioTab } from "./Portfolio";
import QuickBuySettings from "./QuickBuySettings";
import { routeHash, useHashRoute, type HomeTab } from "./router";
import Search from "./Search";
import {
  PrivateStateProvider,
  QuickBuyProvider,
  SessionProvider,
  usdgAvailable,
  useQuickBuy,
  useSession,
} from "./session";
import SmartMoney, { activityVerb, walletDisplayName } from "./SmartMoney";
import TokenDetail from "./TokenDetail";
import TradeSheet, { type TradeTarget } from "./TradeSheet";
import TransferSheet from "./TransferSheet";
import { Tabs } from "./ui";
import WalletDetail from "./WalletDetail";

type SheetState =
  | { kind: "trade"; target: TradeTarget; side: "BUY" | "SELL" }
  | { kind: "quick"; target: TradeTarget }
  | { kind: "quick-settings" }
  | { kind: "transfer"; direction: "DEPOSIT" | "WITHDRAW" };

const homeTabs: ReadonlyArray<{ value: HomeTab; label: string }> = [
  { value: "discover", label: "Discover" },
  { value: "smart-money", label: "Smart Money" },
  { value: "positions", label: "Positions & Orders" },
];

function targetOf(token: Pick<Token, "tokenAddress" | "symbol" | "decimals">): TradeTarget {
  return {
    tokenAddress: token.tokenAddress,
    symbol: tokenSymbol(token),
    decimals: token.decimals,
  };
}

function ChainRow({ openFunds }: { openFunds(): void }) {
  const { loggedIn, login, loginPending, loginError, balances, config } = useSession();
  const usdg = usdgAvailable(balances);
  return (
    <>
      <div className="h5-chain-row">
        <span className="h5-chain">
          <i className="h5-dot" aria-hidden="true" />
          {config?.chainName ?? "Robinhood Chain"}
          <ChevronDown size={12} />
        </span>
        {loggedIn ? (
          <button
            type="button"
            className="h5-balance"
            data-testid="h5-header-balance"
            onClick={openFunds}
          >
            <WalletIcon size={16} />
            {usdg === null ? "—" : `${balance(usdg)} USDG`}
            <ChevronRight size={14} />
          </button>
        ) : (
          <button
            type="button"
            className="h5-btn primary tiny"
            data-testid="h5-login"
            disabled={loginPending}
            onClick={() => void login()}
          >
            {loginPending ? "Logging in…" : "Log in"}
          </button>
        )}
      </div>
      {loginError && (
        <p className="h5-error h5-pad" title={loginError.code} data-testid="h5-login-error">
          {loginError.message}
        </p>
      )}
    </>
  );
}

function LiveRibbon({ onOpen }: { onOpen(): void }) {
  const live = useRemote("live", (signal) => latestActivity(signal), 15_000);
  const row = live.data;
  if (!row) return null;
  const verb = activityVerb(row.kind);
  return (
    <button type="button" className="h5-live" data-testid="h5-live-ribbon" onClick={onOpen}>
      <i className="h5-dot" aria-hidden="true" />
      <b className="up">Live</b>
      <strong>{walletDisplayName(row)}</strong>
      <span className="muted">{verb.text.toLowerCase()}</span>
      <strong>{row.tokenSymbol || "—"}</strong>
      <span className="muted">{compactUsd(row.amountUsd)}</span>
      <ChevronRight size={14} className="h5-push muted" />
    </button>
  );
}

function HostNav() {
  const items = [
    { label: "Home", icon: <HomeIcon size={22} /> },
    { label: "Market", icon: <MarketIcon size={22} />, active: true },
    { label: "Browser", icon: <BrowserIcon size={22} /> },
    { label: "Portfolio", icon: <PortfolioIcon size={22} /> },
  ];
  return (
    <nav className="h5-hostnav" aria-label="App">
      {items.map((item) => (
        <span
          key={item.label}
          className={item.active ? "active" : undefined}
          aria-current={item.active ? "page" : undefined}
        >
          {item.icon}
          {item.label}
        </span>
      ))}
    </nav>
  );
}

function Shell() {
  const { route, navigate, back } = useHashRoute();
  const quick = useQuickBuy();
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [portfolioTab, setPortfolioTab] = useState<PortfolioTab>("assets");
  const routeKey = routeHash(route);
  // Sheets belong to the screen that opened them.
  useEffect(() => setSheet(null), [routeKey]);
  const openToken = (address: string) => navigate({ screen: "token", address });
  const openWallet = (address: string) => navigate({ screen: "wallet", address });
  const openHome = (tab: HomeTab) => navigate({ screen: "home", tab }, true);
  const actions: TokenActions = {
    openToken: (token) => openToken(token.tokenAddress),
    buy: (token) => setSheet({ kind: "trade", target: targetOf(token), side: "BUY" }),
    quickBuy: (token) => setSheet({ kind: "quick", target: targetOf(token) }),
  };
  const sellPosition = (position: H5Position) =>
    setSheet({
      kind: "trade",
      side: "SELL",
      target: { tokenAddress: position.tokenAddress, symbol: position.symbol },
    });
  const openTransfer = (direction: "DEPOSIT" | "WITHDRAW") =>
    setSheet({ kind: "transfer", direction });

  let screen;
  if (route.screen === "search") screen = <Search actions={actions} onCancel={back} />;
  else if (route.screen === "token")
    screen = (
      <TokenDetail
        key={route.address}
        address={route.address}
        actions={{
          back,
          buy: actions.buy,
          quickBuy: actions.quickBuy,
          sell: (token) => setSheet({ kind: "trade", target: targetOf(token), side: "SELL" }),
          openWallet,
          openTransfer,
          openOrders: () => {
            setPortfolioTab("orders");
            navigate({ screen: "home", tab: "positions" });
          },
        }}
      />
    );
  else if (route.screen === "wallet")
    screen = (
      <WalletDetail key={route.address} address={route.address} back={back} openToken={openToken} />
    );
  else
    screen = (
      <>
        <div className="h5-scroll">
          <header className="h5-topbar">
            <button
              type="button"
              className="h5-icon-button"
              aria-label="Back"
              onClick={() => window.history.back()}
            >
              <BackIcon size={22} />
            </button>
            <h1>Meme</h1>
            <button
              type="button"
              className="h5-icon-button h5-push"
              aria-label="Search"
              data-testid="h5-open-search"
              onClick={() => navigate({ screen: "search" })}
            >
              <SearchIcon size={22} />
            </button>
          </header>
          <ChainRow
            openFunds={() => {
              setPortfolioTab("assets");
              openHome("positions");
            }}
          />
          <LiveRibbon onOpen={() => openHome("smart-money")} />
          <Tabs
            className="h5-maintabs"
            items={homeTabs}
            value={route.tab}
            onChange={openHome}
            testId="h5-main-tab"
          />
          {route.tab === "discover" && (
            <Discover
              actions={actions}
              openQuickSettings={() => setSheet({ kind: "quick-settings" })}
            />
          )}
          {route.tab === "smart-money" && <SmartMoney openWallet={openWallet} />}
          {route.tab === "positions" && (
            <Portfolio
              key={portfolioTab}
              initialTab={portfolioTab}
              openTransfer={openTransfer}
              sell={sellPosition}
              openToken={openToken}
            />
          )}
        </div>
        <HostNav />
      </>
    );

  return (
    <div className="h5-app" data-testid="h5-app">
      {screen}
      {sheet?.kind === "trade" && (
        <TradeSheet
          key={`${sheet.side}:${sheet.target.tokenAddress}`}
          target={sheet.target}
          side={sheet.side}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === "quick" && (
        <TradeSheet
          key={`quick:${sheet.target.tokenAddress}`}
          target={sheet.target}
          side="BUY"
          quickAmount={quick.amount}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === "quick-settings" && <QuickBuySettings onClose={() => setSheet(null)} />}
      {sheet?.kind === "transfer" && (
        <TransferSheet initialDirection={sheet.direction} onClose={() => setSheet(null)} />
      )}
    </div>
  );
}

export default function H5App() {
  return (
    <SessionProvider>
      <PrivateStateProvider>
        <QuickBuyProvider>
          <Shell />
        </QuickBuyProvider>
      </PrivateStateProvider>
    </SessionProvider>
  );
}
