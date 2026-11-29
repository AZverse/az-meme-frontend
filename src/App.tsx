import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Discover from "./Discover";
import { errorSummary, memeApi } from "./api";
import { UserStateProvider, useUserState } from "./user-state";
import { ActivityFeed, ActivityRibbon } from "./ActivityFeed";
import { WalletProfile } from "./WalletProfile";
import { UserSettings } from "./UserSettings";
import { TokenDetails } from "./TokenDetails";
import { TradingPanel } from "./TradingPanel";
import { Portfolio } from "./Portfolio";
import { TransferDialog } from "./MemeFunds";
import { EmptyState, Icon } from "./DesignIcon";
import { compactMoney, price, shortAddress, signedMoney } from "./display";
import type { AccountSummary, Token } from "./types";
import "./styles.css";

interface AppProps {
  walletRequired?: boolean;
  walletAddress?: string;
  accountIdentity?: string;
  connectionPending?: boolean;
  connectionError?: string;
  onConnect?: () => Promise<boolean>;
  onLogout?: () => void;
}
type Page = "discover" | "activity" | "portfolio" | "settings" | "token" | "wallet";
function route(): { page: Page; address?: string } {
  const [page, address] = window.location.hash.slice(1).split("/");
  if ((page === "token" || page === "wallet") && /^0x[0-9a-f]{40}$/i.test(address ?? ""))
    return { page, address: address.toLowerCase() };
  return {
    page: (["activity", "portfolio", "settings"].includes(page) ? page : "discover") as Page,
  };
}
// The AZX host links are part of the frame but lead outside this app.
const PLATFORM_LINKS = [
  "Trade",
  "Swap",
  "Spot",
  "Markets",
  "Prediction",
  "Vault",
  "Strategies",
  "Portfolio",
  "Referral",
  "Market Intelligence",
  "More",
];
export default function App(props: AppProps) {
  const identity = props.accountIdentity ?? props.walletAddress?.toLowerCase() ?? null;
  return (
    <UserStateProvider key={identity ?? "guest"} userId={identity}>
      <Workspace {...props} />
    </UserStateProvider>
  );
}
function SearchBox({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <label className="search-box">
      <Icon name="search" size={14} />
      <input
        aria-label="Search token name or address"
        placeholder="Search token name or paste contract"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}
function Workspace({
  walletAddress,
  connectionPending,
  connectionError,
  onConnect,
  onLogout,
}: AppProps) {
  const user = useUserState();
  const [location, setLocation] = useState(route);
  const [token, setToken] = useState<Token | null>(null);
  const [tokenError, setTokenError] = useState<string>();
  const [tokenRetry, setTokenRetry] = useState(0);
  const [profile, setProfile] = useState<string>();
  const profileAddress = location.page === "wallet" ? location.address : profile;
  const [summary, setSummary] = useState<AccountSummary | null>(null);
  const [accountError, setAccountError] = useState<{ text: string; title?: string }>();
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState("");
  const [transferOpen, setTransferOpen] = useState(false);
  const [explorer, setExplorer] = useState(
    (import.meta.env.VITE_EXPLORER_BASE_URL as string | undefined) ||
      "https://robinhoodchain.blockscout.com",
  );
  const [tradingEnabled, setTradingEnabled] = useState(true);
  const [minBuyAmountUsd, setMinBuyAmountUsd] = useState<string>();
  const [quick, setQuick] = useState<{
    id: string;
    side: "BUY" | "SELL";
    amountIn?: string;
    tokenAddress: string;
  } | null>(null);
  const [activeQuickBuyAmount, setActiveQuickBuyAmount] = useState(
    () => user.quickBuyAmounts[0] ?? "",
  );
  const identity = useRef(walletAddress);
  identity.current = walletAddress;
  useEffect(() => {
    if (!user.quickBuyAmounts.includes(activeQuickBuyAmount))
      setActiveQuickBuyAmount(user.quickBuyAmounts[0] ?? "");
  }, [activeQuickBuyAmount, user.quickBuyAmounts]);
  useEffect(() => {
    const change = () => setLocation(route());
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    let active = true;
    void memeApi
      .getConfig()
      .then((config) => {
        if (active && config.explorerBaseUrl) setExplorer(config.explorerBaseUrl);
        if (active) setTradingEnabled(config.tradingEnabled !== false);
        if (active) setMinBuyAmountUsd(config.minBuyAmountUsd);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setSummary(null);
    setAccountError(undefined);
    if (walletAddress)
      void memeApi
        .getAccount(controller.signal)
        .then((value) => {
          if (!controller.signal.aborted) setSummary(value);
        })
        .catch((cause) => {
          if (!controller.signal.aborted) setAccountError(errorSummary(cause, "Try again shortly"));
        });
    return () => controller.abort();
  }, [walletAddress, revision]);
  useEffect(() => {
    if (location.page !== "token" || !location.address) return;
    let active = true;
    setToken((current) =>
      current?.tokenAddress.toLowerCase() === location.address ? current : null,
    );
    setTokenError(undefined);
    void memeApi
      .getToken(location.address)
      .then((value) => {
        if (active) setToken(value);
      })
      .catch((cause) => {
        if (active) setTokenError(cause instanceof Error ? cause.message : "Token unavailable");
      });
    return () => {
      active = false;
    };
  }, [location.address, location.page, tokenRetry]);
  const navigate = useCallback((page: Page, address?: string) => {
    window.location.hash = page === "token" ? `token/${address}` : page;
    setLocation({ page, address });
    window.scrollTo({ top: 0 });
  }, []);
  const openToken = useCallback(
    (value: Token | string) => {
      const address =
        typeof value === "string" ? value.toLowerCase() : value.tokenAddress.toLowerCase();
      if (typeof value !== "string") setToken(value);
      navigate("token", address);
    },
    [navigate],
  );
  const refreshAccount = useCallback(() => setRevision((n) => n + 1), []);
  // A repeat connect can add the AZ login to an existing wallet session; reload what it owns.
  const connect = useCallback(
    () =>
      (onConnect?.() ?? Promise.resolve(false)).then((connected) => {
        if (connected) refreshAccount();
        return connected;
      }),
    [onConnect, refreshAccount],
  );
  const onTokenUpdate = useCallback(
    (value: Token) =>
      setToken((current) =>
        current?.tokenAddress.toLowerCase() === value.tokenAddress.toLowerCase() ? value : current,
      ),
    [],
  );
  const consumeQuick = useCallback(
    (id: string) => setQuick((current) => (current?.id === id ? null : current)),
    [],
  );
  const trade = useCallback(
    (address: string, side: "BUY" | "SELL", amountIn?: string) => {
      openToken(address);
      setQuick({ id: crypto.randomUUID(), side, amountIn, tokenAddress: address.toLowerCase() });
      if (!identity.current) void connect();
    },
    [openToken, connect],
  );
  const openTransfer = useCallback(() => {
    if (!identity.current) {
      void connect();
      return;
    }
    setTransferOpen(true);
  }, [connect]);
  const search = useCallback(
    (value: string) => {
      setQuery(value);
      if (location.page !== "discover" && location.page !== "token") navigate("discover");
    },
    [location.page, navigate],
  );
  const held = useMemo(
    () => new Set(summary?.positions.map((position) => position.tokenAddress.toLowerCase())),
    [summary],
  );
  const positionValue =
    summary && summary.positions.every((position) => position.valueUsd != null)
      ? summary.positions.reduce((total, position) => total + Number(position.valueUsd), 0)
      : null;
  const unrealizedPnl =
    positionValue != null && summary?.positions.every((position) => position.costUsd != null)
      ? positionValue -
        summary.positions.reduce((total, position) => total + Number(position.costUsd), 0)
      : null;
  // The ledger holds USDT, USDC and USDG; all three count 1:1 as U.
  const availableUsdg = summary
    ? String(summary.quoteBalances.reduce((total, balance) => total + Number(balance.available), 0))
    : undefined;
  const totalAccountValue =
    availableUsdg != null && positionValue != null
      ? String(Number(availableUsdg) + positionValue)
      : null;
  const tokenPage = location.page === "token";
  const profilePanel = profileAddress && (
    <WalletProfile
      key={`${profileAddress}:${walletAddress ?? "guest"}`}
      address={profileAddress}
      docked={location.page === "activity" || location.page === "wallet"}
      onClose={() => {
        setProfile(undefined);
        if (location.page === "wallet") navigate("activity");
      }}
      onToken={openToken}
      onTrade={trade}
      quickBuyAmount={activeQuickBuyAmount}
    />
  );
  return (
    <div className={`app-shell page-${location.page}`}>
      <header className="platform-header">
        <button
          className="platform-brand"
          onClick={() => navigate("discover")}
          aria-label="AZX home"
        >
          <img className="azx-mark" src="/icons/azx-mark.png" alt="" />
          <span>AZX</span>
          <sup className="platform-beta">Beta</sup>
        </button>
        <nav className="platform-nav" aria-label="Platform navigation">
          {PLATFORM_LINKS.map((label) => (
            <span className="platform-nav-item" aria-disabled="true" key={label}>
              {label}
              {(label === "Trade" || label === "More") && <Icon name="chevron" size={12} />}
            </span>
          ))}
        </nav>
        <div className="platform-actions" data-testid="platform-actions">
          {walletAddress ? (
            <>
              <button
                className="platform-account"
                title={walletAddress}
                onClick={() => setProfile(walletAddress)}
              >
                {shortAddress(walletAddress)}
              </button>
              <button
                className="platform-icon"
                aria-label="Log out"
                title="Log out"
                onClick={onLogout}
              >
                <Icon name="logout" size={18} />
              </button>
            </>
          ) : (
            <button
              className="connect-button"
              disabled={connectionPending}
              onClick={() => void connect()}
            >
              {connectionPending ? "Connecting…" : "Connect"}
            </button>
          )}
          <span className="platform-icon gift" aria-hidden="true">
            <Icon name="gift" size={18} />
          </span>
          <span className="platform-icon" aria-hidden="true">
            <Icon name="bell" size={18} />
          </span>
          <span className="platform-icon" aria-hidden="true">
            <Icon name="globe" size={18} />
          </span>
          <button
            className="platform-icon"
            aria-label="Settings"
            aria-current={location.page === "settings" ? "page" : undefined}
            onClick={() => navigate("settings")}
          >
            <Icon name="settings" size={18} />
          </button>
        </div>
      </header>
      <header className="product-header">
        <div className="product-title-row">
          <button
            className="product-title"
            onClick={() => navigate("discover")}
            aria-label="Memebot home"
          >
            Meme
          </button>
          <span className="chain-chip">
            <span className="chain-dot" aria-hidden="true" />
            Robinhood Chain
            <span className="chip-caret" aria-hidden="true">
              ▾
            </span>
          </span>
        </div>
        {tokenPage && <SearchBox value={query} onChange={search} />}
        <div
          className="account-overview"
          data-testid="account-available"
          aria-label={
            walletAddress ? "Account overview" : "Connect wallet to view account overview"
          }
        >
          <span className="account-available">
            Available
            <strong title={availableUsdg}>
              {availableUsdg == null ? "—" : price(availableUsdg)} <small>USDG</small>
            </strong>
          </span>
          <button className="transfer-button" onClick={openTransfer}>
            <Icon name="transfer" size={14} />
            Transfer
          </button>
        </div>
      </header>
      {!tokenPage && (
        <>
          <ActivityRibbon
            onWallet={setProfile}
            onToken={openToken}
            onSmartMoney={() => navigate("activity")}
          />
          <div className="product-tabs-row">
            <nav className="product-tabs" aria-label="Memebot navigation">
              {(
                [
                  ["discover", "Discover"],
                  ["activity", "Smart Money"],
                  ["portfolio", "Positions & Orders"],
                ] as const
              ).map(([page, label]) => (
                <button
                  key={page}
                  data-testid={`main-tab-${page}`}
                  aria-current={
                    location.page === page || (location.page === "wallet" && page === "activity")
                      ? "page"
                      : undefined
                  }
                  onClick={() => navigate(page)}
                >
                  {label}
                  {page === "portfolio" && summary && (
                    <span className="product-tab-count">({held.size})</span>
                  )}
                </button>
              ))}
            </nav>
            <SearchBox value={query} onChange={search} />
          </div>
        </>
      )}
      <main>
        {connectionError && <p className="notice">{connectionError}</p>}
        {accountError && (
          <p className="notice" title={accountError.title}>
            Account unavailable: {accountError.text} <button onClick={refreshAccount}>Retry</button>
          </p>
        )}
        {location.page === "discover" && (
          <Discover
            query={query}
            onToken={openToken}
            onQuickBuy={(value, amountIn) => {
              setToken(value);
              trade(value.tokenAddress, "BUY", amountIn);
            }}
            onQuickAmountChange={setActiveQuickBuyAmount}
            onConnect={() => void connect()}
          />
        )}
        {(location.page === "activity" || location.page === "wallet") && (
          <div className={`activity-layout${profileAddress ? " with-profile" : ""}`}>
            <ActivityFeed
              onWallet={setProfile}
              onToken={openToken}
              explorerBaseUrl={explorer}
              onTrade={(address, side, amountIn) => trade(address, side, amountIn)}
              onQuickAmountChange={setActiveQuickBuyAmount}
              heldTokens={held}
            />
            {profilePanel}
          </div>
        )}
        {location.page === "settings" && <UserSettings onWallet={setProfile} onToken={openToken} />}
        {location.page === "portfolio" && (
          <section className="portfolio-page">
            <dl className="portfolio-summary" aria-label="Account overview">
              <div data-testid="summary-available">
                <dt>Available funds</dt>
                <dd title={availableUsdg}>{compactMoney(availableUsdg)}</dd>
                <button
                  className="summary-transfer"
                  aria-label="Transfer funds"
                  onClick={openTransfer}
                >
                  <Icon name="transfer" size={14} />
                </button>
              </div>
              <div data-testid="summary-position-value">
                <dt>Position value</dt>
                <dd>{compactMoney(positionValue)}</dd>
              </div>
              <div data-testid="summary-unrealized">
                <dt>Unrealized PnL</dt>
                <dd
                  className={
                    !unrealizedPnl ? undefined : unrealizedPnl < 0 ? "negative" : "positive"
                  }
                >
                  {signedMoney(unrealizedPnl)}
                </dd>
              </div>
              <div data-testid="summary-total">
                <dt>Total</dt>
                <dd>{compactMoney(totalAccountValue)}</dd>
              </div>
            </dl>
            {walletAddress ? (
              <Portfolio
                walletAddress={walletAddress}
                explorerBaseUrl={explorer}
                onSell={(address) => trade(address, "SELL")}
                onToken={openToken}
                onDiscover={() => navigate("discover")}
                onTransfer={openTransfer}
                refreshKey={revision}
                onConnect={connect}
                onFundsChange={refreshAccount}
              />
            ) : (
              <EmptyState>
                <button className="primary" onClick={() => void connect()}>
                  Connect wallet
                </button>
              </EmptyState>
            )}
          </section>
        )}
        {tokenPage && (
          <>
            {tokenError && (
              <p role="alert" className="error">
                {tokenError} <button onClick={() => setTokenRetry((n) => n + 1)}>Retry</button>
              </p>
            )}
            {token && token.tokenAddress.toLowerCase() === location.address ? (
              <div className="trading-screen">
                <Discover
                  compact
                  query={query}
                  activeToken={location.address}
                  onToken={openToken}
                  onQuickBuy={(value, amountIn) => trade(value.tokenAddress, "BUY", amountIn)}
                  onQuickAmountChange={setActiveQuickBuyAmount}
                  onConnect={() => void connect()}
                />
                <TokenDetails
                  key={token.tokenAddress.toLowerCase()}
                  token={token}
                  walletAddress={walletAddress}
                  follows={[...user.followed]}
                  onProfile={setProfile}
                  watched={user.watchlist.has(token.tokenAddress.toLowerCase())}
                  onWatch={() => {
                    if (!user.authenticated) {
                      void connect();
                      return;
                    }
                    void user
                      .setWatchlist(
                        token.tokenAddress,
                        !user.watchlist.has(token.tokenAddress.toLowerCase()),
                      )
                      .catch((cause) =>
                        setTokenError(cause instanceof Error ? cause.message : "Watchlist failed"),
                      );
                  }}
                  onTokenUpdate={onTokenUpdate}
                  explorerBaseUrl={explorer}
                  onSell={(address) => trade(address, "SELL")}
                  accountRevision={revision}
                  positionCount={
                    summary
                      ? summary.positions.filter(
                          (position) =>
                            position.tokenAddress.toLowerCase() ===
                            token.tokenAddress.toLowerCase(),
                        ).length
                      : undefined
                  }
                >
                  <TradingPanel
                    key={`${walletAddress ?? "guest"}:${token.tokenAddress}`}
                    token={token}
                    account={summary}
                    walletAddress={walletAddress}
                    onConnect={connect}
                    onTransfer={openTransfer}
                    quickBuyAmounts={user.quickBuyAmounts}
                    onAccountRefresh={refreshAccount}
                    quickRequest={
                      quick?.tokenAddress === token.tokenAddress.toLowerCase() ? quick : null
                    }
                    onQuickRequestConsumed={consumeQuick}
                    onExecutionChange={refreshAccount}
                    tradingEnabled={tradingEnabled}
                    minBuyAmountUsd={minBuyAmountUsd}
                  />
                </TokenDetails>
              </div>
            ) : (
              !tokenError && (
                <p role="status" className="empty-state">
                  Loading token…
                </p>
              )
            )}
          </>
        )}
      </main>
      {location.page !== "activity" && location.page !== "wallet" && profilePanel}
      {transferOpen && (
        <TransferDialog
          refreshKey={revision}
          onConnect={connect}
          onChange={refreshAccount}
          onClose={() => setTransferOpen(false)}
        />
      )}
    </div>
  );
}
