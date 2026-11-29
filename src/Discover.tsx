import { DesignIcon, EmptyState, Icon } from "./DesignIcon";
import { mergeLiveToken } from "./discovery";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { errorSummary, request, requestPublicMarket, memeApi, wsBaseUrl } from "./api";
import { useUserState } from "./user-state";
import { age, change, compactMoney, count, money, shortAddress } from "./display";
import { lifecycleLabel, orderMarkets, reconcileMarkets, type MarketSort } from "./discovery";
import type { Token } from "./types";

export default function Discover({
  onToken,
  onQuickBuy,
  onQuickAmountChange,
  onConnect,
  pendingToken,
  compact = false,
  query: sharedQuery,
  activeToken,
}: {
  onToken: (token: Token) => void;
  onQuickBuy: (token: Token, amount: string) => void;
  onQuickAmountChange?: (amount: string) => void;
  onConnect: () => void;
  pendingToken?: string;
  compact?: boolean;
  /** Search text owned by the page header; without it the list shows its own search box. */
  query?: string;
  activeToken?: string;
}) {
  const user = useUserState();
  const [tab, setTab] = useState<"hot" | "new" | "watchlist">("hot");
  const [period, setPeriod] = useState<"1h" | "24h">("1h");
  const [stage, setStage] = useState("ALL");
  const [ownQuery, setQuery] = useState("");
  const query = sharedQuery ?? ownQuery;
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<{ field: MarketSort; direction: "asc" | "desc" }>({
    field: "volume1hUsd",
    direction: "desc",
  });
  const [items, setItems] = useState<Token[]>([]);
  const [visible, setVisible] = useState<Token[]>([]);
  const [error, setError] = useState<string>();
  const [errorTitle, setErrorTitle] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [stale, setStale] = useState(false);
  const [retry, setRetry] = useState(0);
  const [scrolled, setScrolled] = useState(false);
  const [hover, setHover] = useState(false);
  const [selectedAmount, setSelectedAmount] = useState<string>();
  const [actionError, setActionError] = useState<string>();
  const list = useRef<HTMLDivElement>(null);
  // Price pushes received while a list request is in flight; its older snapshot must not undo them.
  const liveDuringLoad = useRef<Map<string, Token> | null>(null);
  const frozen = scrolled || hover;
  const quickAmount =
    selectedAmount && user.quickBuyAmounts.includes(selectedAmount)
      ? selectedAmount
      : (user.quickBuyAmounts[0] ?? "");
  useEffect(() => {
    onQuickAmountChange?.(quickAmount);
  }, [onQuickAmountChange, quickAmount]);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 120 || (list.current?.scrollTop ?? 0) > 0);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  const watchKey = [...user.watchlist].sort().join(",");
  const feedKey = `${tab}:${period}:${search}:${watchKey}`;
  const previousFeed = useRef(feedKey);
  useEffect(() => {
    const controller = new AbortController();
    let running = false;
    if (previousFeed.current !== feedKey) {
      setItems([]);
      setVisible([]);
      setScrolled(false);
      setHover(false);
      previousFeed.current = feedKey;
    }
    setError(undefined);
    setLoading(true);
    const refresh = async () => {
      if (running) return;
      if (tab === "watchlist" && (!user.authenticated || !watchKey)) {
        setLoading(false);
        return;
      }
      running = true;
      const live = new Map<string, Token>();
      liveDuringLoad.current = live;
      try {
        const params = new URLSearchParams({ tab, interval: period, limit: "100" });
        if (search) params.set("query", search);
        const read = () =>
          (tab === "watchlist" ? request : requestPublicMarket)<{
            items: Token[];
            stale: boolean;
            nextCursor: string | null;
          }>(`/sapi/v1/meme/markets?${params}`, { signal: controller.signal });
        const page = await read();
        // Only the watchlist is paged. Read every page so more than 100 saved tokens are shown.
        while (tab === "watchlist" && page.nextCursor) {
          params.set("after", page.nextCursor);
          const next = await read();
          page.items.push(...next.items);
          page.stale ||= next.stale;
          page.nextCursor = next.nextCursor;
        }
        if (controller.signal.aborted) return;
        const rows =
          tab === "watchlist"
            ? page.items.filter((t) => user.watchlist.has(t.tokenAddress.toLowerCase()))
            : page.items;
        setItems(
          rows.map((row) => {
            const pushed = live.get(row.tokenAddress.toLowerCase());
            return pushed ? mergeLiveToken(row, pushed) : row;
          }),
        );
        setStale(page.stale);
        setError(undefined);
      } catch (cause) {
        if (!controller.signal.aborted) {
          const summary = errorSummary(cause, "Markets unavailable");
          setError(summary.text);
          setErrorTitle(summary.title);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
        if (liveDuringLoad.current === live) liveDuringLoad.current = null;
        running = false;
      }
    };
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void refresh();
    }, 900_000);
    const resume = () => {
      if (document.visibilityState !== "hidden") void refresh();
    };
    document.addEventListener("visibilitychange", resume);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
    };
    // A fresh set has the same semantics; only its stable contents change the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feedKey, retry, user.authenticated]);

  useEffect(() => {
    if (typeof WebSocket === "undefined") return;
    let disposed = false,
      socket: WebSocket | null = null,
      timer: number | undefined;
    const connect = async () => {
      try {
        const ticket = await memeApi.getWsTicket(undefined, true);
        if (disposed) return;
        const url = new URL(wsBaseUrl);
        url.searchParams.set("ticket", ticket.ticket);
        socket = new WebSocket(url);
        socket.onopen = () =>
          socket?.send(JSON.stringify({ op: "subscribe", channels: ["markets:live"] }));
        socket.onmessage = (event) => {
          let message: { channel: string; data: { items?: Token[] } };
          try {
            message = JSON.parse(String(event.data));
          } catch {
            return;
          }
          if (message.channel !== "markets:live" || !Array.isArray(message.data?.items)) return;
          const incoming = new Map(
            message.data.items.map((t) => [t.tokenAddress.toLowerCase(), t]),
          );
          const loading = liveDuringLoad.current;
          if (loading)
            for (const [key, pushed] of incoming) {
              const earlier = loading.get(key);
              loading.set(key, earlier ? mergeLiveToken(earlier, pushed) : pushed);
            }
          setItems((current) =>
            current.map((t) => {
              const updated = incoming.get(t.tokenAddress.toLowerCase());
              return updated ? mergeLiveToken(t, updated) : t;
            }),
          );
        };
        socket.onclose = () => {
          if (!disposed)
            timer = window.setTimeout(() => {
              setRetry((n) => n + 1);
              void connect();
            }, 3000);
        };
        socket.onerror = () => socket?.close();
      } catch {
        if (!disposed) timer = window.setTimeout(() => void connect(), 5000);
      }
    };
    void connect();
    return () => {
      disposed = true;
      clearTimeout(timer);
      socket?.close();
    };
  }, []);
  const filtered = useMemo(
    () =>
      orderMarkets(
        items.filter((t) => stage === "ALL" || t.lifecycle?.state === stage),
        sort.field,
        sort.direction,
      ),
    [items, stage, sort],
  );
  const stageCounts = useMemo(() => {
    const counts = { ALL: items.length, CURVE: 0, NEAR_GRADUATION: 0, GRADUATED: 0 };
    for (const token of items) {
      const state = token.lifecycle?.state;
      if (state === "CURVE" || state === "NEAR_GRADUATION" || state === "GRADUATED")
        counts[state] += 1;
    }
    return counts;
  }, [items]);
  useEffect(
    () => setVisible((current) => reconcileMarkets(current, filtered, frozen).items),
    [filtered, frozen],
  );
  const added = reconcileMarkets(visible, filtered, true).added;
  const column = (title: string, field: MarketSort) => (
    <button
      className="column-sort"
      onClick={() =>
        setSort((current) => ({
          field,
          direction: current.field === field && current.direction === "desc" ? "asc" : "desc",
        }))
      }
    >
      {title}
      {sort.field === field ? (sort.direction === "desc" ? " ↓" : " ↑") : ""}
    </button>
  );
  const changeTab = (value: typeof tab) => {
    setTab(value);
    setStage("ALL");
    setSort({
      field: value === "new" ? "ageSeconds" : period === "1h" ? "volume1hUsd" : "volume24hUsd",
      direction: value === "new" ? "asc" : "desc",
    });
  };
  const watch = useCallback(
    (token: Token) => {
      if (!user.authenticated) {
        onConnect();
        return;
      }
      setActionError(undefined);
      void user
        .setWatchlist(token.tokenAddress, !user.watchlist.has(token.tokenAddress.toLowerCase()))
        .catch((cause) =>
          setActionError(cause instanceof Error ? cause.message : "Watchlist failed"),
        );
    },
    [user, onConnect],
  );
  const tokenAvatar = (token: Token) => (
    <span className="token-avatar">
      {token.symbol?.slice(0, 1) || "?"}
      {token.logo && (
        <img
          src={token.logo}
          alt=""
          onError={(event) => {
            event.currentTarget.style.display = "none";
          }}
        />
      )}
    </span>
  );
  const tabButtons = (
    <>
      {(
        [
          ["hot", "Trending"],
          ["new", "New"],
          ["watchlist", "Watchlist"],
        ] as const
      ).map(([value, label]) => (
        <button
          key={value}
          aria-label={label}
          aria-pressed={tab === value}
          data-testid={`discover-tab-${value}`}
          onClick={() => changeTab(value)}
        >
          {value === "hot" && <DesignIcon name="flame" />}
          {value === "watchlist" && <DesignIcon name="star" />}
          {label}
        </button>
      ))}
    </>
  );
  const watchlistEmpty = (
    <EmptyState>
      {user.authenticated ? (
        <p className="empty-hint">
          Tap <DesignIcon name="star" /> to add tokens
        </p>
      ) : (
        <button className="primary" onClick={onConnect}>
          Connect wallet
        </button>
      )}
    </EmptyState>
  );
  if (compact)
    return (
      <aside className="market-rail" aria-label="Token list">
        <div className="tabs underline-tabs" aria-label="Discover token list">
          {tabButtons}
        </div>
        <div className="market-rail-list">
          {loading && !visible.length && <p role="status">Loading tokens…</p>}
          {error && (
            <p role="alert">
              {error}
              <button onClick={() => setRetry((n) => n + 1)}>Retry</button>
            </p>
          )}
          {!loading &&
            !error &&
            !visible.length &&
            (tab === "watchlist" ? watchlistEmpty : <EmptyState />)}
          {visible.map((token) => (
            <button
              className="market-rail-token"
              data-token-address={token.tokenAddress}
              data-testid="rail-token"
              aria-current={
                activeToken && token.tokenAddress.toLowerCase() === activeToken ? "true" : undefined
              }
              key={token.tokenAddress}
              onClick={() => onToken(token)}
            >
              {tokenAvatar(token)}
              <span>
                <strong>{token.symbol || shortAddress(token.tokenAddress)}</strong>
                <small>{money(token.priceUsd)}</small>
              </span>
              <span>
                <strong title={token.marketCapUsd ?? undefined}>
                  {compactMoney(token.marketCapUsd)} <span className="muted">MC</span>
                </strong>
                <small className={Number(token.change1h) < 0 ? "negative" : "positive"}>
                  {change(token.change1h)} <span className="muted">1h</span>
                </small>
              </span>
            </button>
          ))}
        </div>
      </aside>
    );
  const changeValue = (token: Token) => (period === "1h" ? token.change1h : token.change24h);
  return (
    <section className="discover">
      <div className="toolbar discover-toolbar">
        <div className="tabs underline-tabs" aria-label="Discover list">
          {tabButtons}
        </div>
        <div className="toolbar-right">
          <label className="quick-presets">
            <DesignIcon name="bolt" />
            Quick buy{" "}
            <select
              disabled={!user.quickBuyAmounts.length}
              aria-label="Quick buy amount"
              value={quickAmount}
              onChange={(e) => setSelectedAmount(e.target.value)}
            >
              {user.quickBuyAmounts.map((value) => (
                <option key={value} value={value}>
                  {value} USDG
                </option>
              ))}
            </select>
          </label>
          <div className="tabs segmented interval-control" aria-label="Market interval">
            {(["1h", "24h"] as const).map((value) => (
              <button
                key={value}
                aria-pressed={period === value}
                onClick={() => {
                  setPeriod(value);
                  if (tab !== "new")
                    setSort({
                      field: value === "1h" ? "volume1hUsd" : "volume24hUsd",
                      direction: "desc",
                    });
                }}
              >
                {value}
              </button>
            ))}
          </div>
          {sharedQuery === undefined && (
            <label className="search-box">
              <Icon name="search" size={14} />
              <input
                aria-label="Search token name or address"
                placeholder="Search token name or paste contract"
                value={ownQuery}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
          )}
        </div>
      </div>
      {tab === "new" && (
        <div className="chip-row lifecycle-filters" aria-label="Token lifecycle">
          {[
            ["ALL", "All"],
            ["CURVE", "On curve"],
            ["NEAR_GRADUATION", "Graduating soon"],
            ["GRADUATED", "Graduated"],
          ].map(([value, label]) => (
            <button
              key={value}
              aria-label={label}
              aria-pressed={stage === value}
              data-testid={`lifecycle-${value}`}
              onClick={() => setStage(value)}
            >
              {label}{" "}
              <span className="chip-count">{stageCounts[value as keyof typeof stageCounts]}</span>
            </button>
          ))}
        </div>
      )}
      {(stale || frozen) && (
        <div className="notice list-notice">
          {stale && <span>Data delayed</span>}
          {frozen && (
            <button
              onClick={() => {
                window.scrollTo({ top: 0 });
                if (list.current) list.current.scrollTop = 0;
                setScrolled(false);
                setHover(false);
              }}
            >
              {added ? `${added} new tokens · ` : "Live sorting paused · "}Return to top to update
            </button>
          )}
        </div>
      )}
      {(error || actionError) && (
        <p role="alert" className="error" title={error ? errorTitle : undefined}>
          {error || actionError} <button onClick={() => setRetry((n) => n + 1)}>Retry</button>
        </p>
      )}
      {tab === "watchlist" && (!user.authenticated || (!loading && !visible.length && !error)) ? (
        watchlistEmpty
      ) : loading && visible.length === 0 ? (
        <p className="empty-state" role="status">
          Loading markets…
        </p>
      ) : (
        <div
          className="table-scroll"
          ref={list}
          onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 0 || window.scrollY > 120)}
        >
          <table className="data-table market-table" data-testid="market-table">
            <thead>
              <tr>
                <th>Token</th>
                {tab === "new" && <th>Status</th>}
                <th>{column("Age", "ageSeconds")}</th>
                {tab === "new" && <th>{column("Market cap", "marketCapUsd")}</th>}
                <th>{column("Price", "priceUsd")}</th>
                <th>{column(`${period} change`, period === "1h" ? "change1h" : "change24h")}</th>
                {tab !== "new" && <th>{column("Market cap", "marketCapUsd")}</th>}
                <th>
                  {column(`${period} volume`, period === "1h" ? "volume1hUsd" : "volume24hUsd")}
                </th>
                <th>{column("Liquidity", "liquidityUsd")}</th>
                <th>{column("Holders", "holders")}</th>
                <th>
                  {column("Smart", "smartMoneyCount")} / {column("KOL", "kolCount")}
                </th>
                <th>
                  <span className="visually-hidden">Quick buy</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((token) => (
                <tr key={`${token.chainId}:${token.tokenAddress}`} data-testid="market-row">
                  <td className="market-token-cell">
                    <button
                      className="watch-button"
                      aria-label={`Watch ${token.symbol || token.tokenAddress}`}
                      aria-pressed={user.watchlist.has(token.tokenAddress.toLowerCase())}
                      onClick={() => watch(token)}
                    >
                      <DesignIcon
                        name="star"
                        filled={user.watchlist.has(token.tokenAddress.toLowerCase())}
                      />
                    </button>
                    <button
                      className="token-avatar-link"
                      tabIndex={-1}
                      aria-hidden="true"
                      onClick={() => onToken(token)}
                    >
                      {tokenAvatar(token)}
                    </button>
                    <span className="token-names">
                      <button className="token-link token-title" onClick={() => onToken(token)}>
                        <strong>{token.symbol || shortAddress(token.tokenAddress)}</strong>
                        <span className="token-name">{token.name || "—"}</span>
                      </button>
                      <span className="token-address-row">
                        <span title={token.tokenAddress} className="muted address">
                          {shortAddress(token.tokenAddress)}
                        </span>
                        <button
                          className="copy-button"
                          aria-label={`Copy ${token.symbol || "token"} address`}
                          onClick={() => void navigator.clipboard?.writeText(token.tokenAddress)}
                        >
                          <Icon name="copy" size={11} />
                        </button>
                      </span>
                    </span>
                  </td>
                  {tab === "new" && (
                    <td>
                      <span className={`lifecycle status-${token.lifecycle?.state ?? "unknown"}`}>
                        {lifecycleLabel(token)}
                      </span>
                    </td>
                  )}
                  <td>{age(token.ageSeconds)}</td>
                  {tab === "new" && (
                    <td title={token.marketCapUsd ?? undefined}>
                      {compactMoney(token.marketCapUsd)}
                    </td>
                  )}
                  <td className="market-price" title={token.priceUsd ?? undefined}>
                    {money(token.priceUsd)}
                  </td>
                  <td
                    className={
                      changeValue(token) == null
                        ? undefined
                        : Number(changeValue(token)) < 0
                          ? "negative"
                          : "positive"
                    }
                    title={changeValue(token) ?? undefined}
                  >
                    {change(changeValue(token))}
                  </td>
                  {tab !== "new" && (
                    <td title={token.marketCapUsd ?? undefined}>
                      {compactMoney(token.marketCapUsd)}
                    </td>
                  )}
                  <td
                    title={(period === "1h" ? token.volume1hUsd : token.volume24hUsd) ?? undefined}
                  >
                    {compactMoney(period === "1h" ? token.volume1hUsd : token.volume24hUsd)}
                  </td>
                  <td title={token.liquidityUsd ?? undefined}>
                    {compactMoney(token.liquidityUsd)}
                  </td>
                  <td>{count(token.holders)}</td>
                  <td className="smart-kol">
                    <span title="Smart Money">{count(token.smartMoneyCount)}</span>
                    <span className="muted"> / </span>
                    <span title="KOL">{count(token.kolCount)}</span>
                  </td>
                  <td className="quick-buy-cell">
                    <button
                      className="quick-chip"
                      aria-label={
                        quickAmount
                          ? `Quick buy ${token.symbol || token.tokenAddress} with ${quickAmount} USDG`
                          : "Set a quick-buy amount"
                      }
                      disabled={
                        !quickAmount ||
                        token.security?.isHoneypot === true ||
                        pendingToken === token.tokenAddress
                      }
                      title={
                        token.security?.isHoneypot === true
                          ? "Honeypot: buying disabled"
                          : undefined
                      }
                      onMouseEnter={() => setHover(true)}
                      onMouseLeave={() => setHover(false)}
                      onFocus={() => setHover(true)}
                      onBlur={() => setHover(false)}
                      onClick={() => onQuickBuy(token, quickAmount)}
                    >
                      <DesignIcon name="bolt" />
                      {pendingToken === token.tokenAddress
                        ? "Processing…"
                        : quickAmount
                          ? `${quickAmount} USDG`
                          : "Set amount"}
                    </button>
                    <button className="quick-buy-button" onClick={() => onToken(token)}>
                      Buy
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {visible.length === 0 && !error && <EmptyState />}
        </div>
      )}
    </section>
  );
}
