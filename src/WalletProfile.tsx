import { useEffect, useRef, useState } from "react";
import { formatUnits } from "viem";
import { ApiError } from "./api";
import { DesignIcon, EmptyState, Icon } from "./DesignIcon";
import {
  amount,
  change,
  compactMoney,
  money,
  relativeTime,
  safeUrl,
  shortAddress,
  signedMoney,
} from "./display";
import { WalletExplorerLink } from "./WalletExplorerLink";
import { walletApi } from "./wallet-api";
import { useUserState } from "./user-state";
import type {
  ActivityCursor,
  WalletActivity,
  WalletPosition,
  WalletProfileData,
} from "./wallet-types";

export interface WalletProfileProps {
  address: string;
  onClose: () => void;
  onToken: (address: string) => void;
  onTrade?: (token: string, side: "BUY" | "SELL", amountIn?: string) => void;
  quickBuyAmount?: string;
  /** Docked beside the Smart Money list instead of floating over the page. */
  docked?: boolean;
}
function xHandle(url: string): string {
  const handle = new URL(url).pathname.split("/").filter(Boolean)[0];
  return handle ? `@${handle}` : "Profile";
}
function displayedQuantity(position: WalletPosition): string | null | undefined {
  return !position.quantityComplete || position.quantityAtomic === null
    ? position.observedNetAtomic
    : position.quantityAtomic;
}
export function WalletProfile(props: WalletProfileProps) {
  return (
    <ProfileContent
      key={props.address.toLowerCase()}
      {...props}
      address={props.address.toLowerCase()}
    />
  );
}
function ProfileContent({
  address,
  onClose,
  onToken,
  onTrade,
  quickBuyAmount = "",
  docked = false,
}: WalletProfileProps) {
  const [profile, setProfile] = useState<WalletProfileData | null>(null);
  const [positions, setPositions] = useState<WalletPosition[]>([]);
  const [partialHoldings, setPartialHoldings] = useState(false);
  const [activities, setActivities] = useState<WalletActivity[]>([]);
  const [positionCursor, setPositionCursor] = useState<string | null>(null);
  const [activityCursor, setActivityCursor] = useState<ActivityCursor | null>(null);
  const [loading, setLoading] = useState(true);
  const [paging, setPaging] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [addressCopied, setAddressCopied] = useState(false);
  const [revision, setRevision] = useState(0);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(null);
    void Promise.allSettled([
      walletApi.profile(address, controller.signal),
      walletApi.positions(address, undefined, controller.signal),
      walletApi.activities(address, undefined, controller.signal),
    ]).then(([profileResult, positionsResult, activitiesResult]) => {
      if (controller.signal.aborted) return;
      if (profileResult.status === "fulfilled") setProfile(profileResult.value);
      if (positionsResult.status === "fulfilled") {
        setPositions(positionsResult.value.items);
        setPartialHoldings(
          positionsResult.value.projectionCoverage === "PARTIAL_LEGACY_UNCONFIRMED",
        );
        setPositionCursor(positionsResult.value.nextCursor);
      }
      if (activitiesResult.status === "fulfilled") {
        setActivities(activitiesResult.value.items);
        setActivityCursor(activitiesResult.value.nextCursor);
      }
      const failed = [profileResult, positionsResult, activitiesResult].find(
        (result) => result.status === "rejected",
      );
      if (failed?.status === "rejected") setError(failed.reason);
      setLoading(false);
    });
    return () => controller.abort();
  }, [address, revision]);
  function morePositions() {
    if (!positionCursor || paging) return;
    const signal = request.current!.signal;
    setPaging("positions");
    void walletApi
      .positions(address, positionCursor, signal)
      .then((page) => {
        if (signal.aborted) return;
        setPositions((previous) => [...previous, ...page.items]);
        setPositionCursor(page.nextCursor);
        if (page.projectionCoverage === "PARTIAL_LEGACY_UNCONFIRMED") setPartialHoldings(true);
      })
      .catch((cause: unknown) => {
        if (!signal.aborted) setError(cause);
      })
      .finally(() => {
        if (!signal.aborted) setPaging(null);
      });
  }
  function moreActivities() {
    if (!activityCursor || paging) return;
    const signal = request.current!.signal;
    setPaging("activities");
    void walletApi
      .activities(address, activityCursor, signal)
      .then((page) => {
        if (signal.aborted) return;
        setActivities((previous) => [...previous, ...page.items]);
        setActivityCursor(page.nextCursor);
      })
      .catch((cause: unknown) => {
        if (!signal.aborted) setError(cause);
      })
      .finally(() => {
        if (!signal.aborted) setPaging(null);
      });
  }
  const stats = profile?.stats;
  const tradeCounts =
    stats && Number.isFinite(stats.buyCount) && Number.isFinite(stats.sellCount)
      ? `${stats.buyCount} / ${stats.sellCount}`
      : null;
  const winRate = stats?.winRate == null ? "—" : `${(Number(stats.winRate) * 100).toFixed(1)}%`;
  const xUrl = safeUrl(profile?.xUrl);
  const avatar = safeUrl(profile?.avatarUrl);
  const holdings = positions.filter(
    (position) => !(position.quantityComplete && position.quantityAtomic === "0"),
  );
  return (
    <aside
      className={`profile-drawer${docked ? " docked" : ""}`}
      role="dialog"
      aria-modal={docked ? undefined : "true"}
      aria-label="Wallet profile"
      data-testid="wallet-profile"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <button
        type="button"
        className="profile-close icon-button"
        onClick={onClose}
        aria-label="Close wallet profile"
      >
        <Icon name="close" />
      </button>
      <div className="profile-identity">
        <span className="wallet-avatar" aria-hidden="true">
          {(profile?.name || address.slice(2, 3)).slice(0, 1).toUpperCase()}
          {avatar && (
            <img
              src={avatar}
              alt=""
              onError={(event) => {
                event.currentTarget.style.display = "none";
              }}
            />
          )}
        </span>
        <div className="profile-copy">
          <div className="profile-name-row">
            <h3>{profile?.name || shortAddress(address)}</h3>
            {profile?.labels.map((label) => (
              <span className="badge" key={label}>
                {label === "SMART_MONEY" ? "Smart money" : "KOL"}
              </span>
            ))}
            <PrivateProfile
              address={address}
              onFollowChanged={() => setRevision((value) => value + 1)}
            />
          </div>
          <div className="profile-address-row">
            <button
              type="button"
              className="wallet-address-button"
              title={address}
              aria-label={`Copy wallet address ${address}`}
              onClick={() => {
                void navigator.clipboard.writeText(address).then(
                  () => setAddressCopied(true),
                  () => setAddressCopied(false),
                );
              }}
            >
              <code>{shortAddress(address)}</code>
              <Icon name="copy" size={12} />
              {addressCopied && <span className="visually-hidden">Address copied</span>}
            </button>
            <WalletExplorerLink chainId={profile?.chainId} kind="address" value={address}>
              Explorer
            </WalletExplorerLink>
          </div>
          {xUrl && (
            <div className="profile-meta">
              <a href={xUrl} target="_blank" rel="noreferrer">
                𝕏 {xHandle(xUrl)}
              </a>
            </div>
          )}
        </div>
      </div>
      {loading && (
        <p className="profile-loading" role="status">
          Loading wallet…
        </p>
      )}
      {error != null && (
        <p
          className="profile-error"
          role="alert"
          title={error instanceof ApiError ? `${error.code}: ${error.message}` : undefined}
        >
          {/* Server codes stay in the title; the panel shows one short line. */}
          {error instanceof ApiError
            ? "Some wallet data is unavailable"
            : error instanceof Error
              ? error.message
              : "Wallet unavailable"}{" "}
          <button type="button" onClick={() => setRevision((value) => value + 1)}>
            Retry
          </button>
        </p>
      )}
      <div className="stat-grid" aria-busy={loading}>
        <div
          className={
            stats?.realizedPnlUsd == null
              ? undefined
              : Number(stats.realizedPnlUsd) < 0
                ? "negative"
                : "positive"
          }
        >
          <span title="7d realized PnL" aria-label="7d realized PnL">
            7d PnL
          </span>
          <strong>
            {loading ? (
              <span className="stat-value-loading" aria-hidden="true" />
            ) : stats?.realizedPnlUsd == null ? (
              "—"
            ) : (
              signedMoney(stats.realizedPnlUsd)
            )}
          </strong>
        </div>
        <div>
          <span>7d win rate</span>
          <strong>
            {loading ? <span className="stat-value-loading" aria-hidden="true" /> : winRate}
          </strong>
        </div>
        <div>
          <span>7d buys / sells</span>
          <strong aria-label="7d buys / sells">
            {loading ? (
              <span className="stat-value-loading" aria-hidden="true" />
            ) : (
              (tradeCounts ?? "—")
            )}
          </strong>
          {!loading && tradeCounts !== null && profile?.windowComplete === false && (
            <small>Incomplete history</small>
          )}
        </div>
        <div
          className={
            profile?.unrealizedPnlUsd == null
              ? undefined
              : Number(profile.unrealizedPnlUsd) < 0
                ? "negative"
                : "positive"
          }
        >
          <span>Unrealized PnL</span>
          <strong aria-label="Unrealized PnL">
            {loading ? (
              <span className="stat-value-loading" aria-hidden="true" />
            ) : profile?.unrealizedPnlUsd == null ? (
              "—"
            ) : (
              signedMoney(profile.unrealizedPnlUsd)
            )}
          </strong>
        </div>
      </div>
      <h3 className="profile-section-title">Holding</h3>
      {partialHoldings && <p role="status">Some historical holdings cannot be verified.</p>}
      <div className="table-scroll wallet-holdings-scroll">
        <table className="wallet-holdings-table">
          <thead>
            <tr>
              <th>Token</th>
              <th>Value</th>
              <th>PnL%</th>
              <th>Quick buy</th>
            </tr>
          </thead>
          <tbody>
            {holdings.map((position) => {
              const incomplete = !position.quantityComplete || position.quantityAtomic === null;
              const quantity = displayedQuantity(position);
              // Without the token's decimals the raw integer cannot be turned into a token quantity.
              const decimalsUnknown = position.valuationReason === "DECIMALS_UNAVAILABLE";
              const exactQuantity =
                quantity == null || decimalsUnknown
                  ? null
                  : formatUnits(BigInt(quantity), position.decimals);
              const tokenName = position.symbol || position.name || shortAddress(position.token);
              const pnlPercent =
                position.quantityComplete &&
                position.costUsd != null &&
                Number(position.costUsd) > 0 &&
                position.unrealizedPnlUsd != null
                  ? (Number(position.unrealizedPnlUsd) / Number(position.costUsd)) * 100
                  : null;
              const displayedPnlPercent =
                pnlPercent == null
                  ? null
                  : Math.abs(pnlPercent) < 0.05
                    ? "0.0%"
                    : `${pnlPercent.toFixed(1)}%`;
              const pnlDescription =
                position.unrealizedPnlUsd == null
                  ? "PnL unavailable: cost basis or value is missing"
                  : displayedPnlPercent == null
                    ? `Unrealized PnL ${money(position.unrealizedPnlUsd)}; percentage unavailable: cost basis is incomplete or zero`
                    : `Unrealized PnL ${money(position.unrealizedPnlUsd)} (${displayedPnlPercent} of cost)`;
              return (
                <tr key={position.token} className={incomplete ? "holding-incomplete" : undefined}>
                  <td className="holding-token">
                    <div className="holding-token-main">
                      <button
                        type="button"
                        className="text-button wallet-token-identity"
                        title={position.token}
                        onClick={() => onToken(position.token)}
                      >
                        {safeUrl(position.logo) && (
                          <img
                            src={safeUrl(position.logo)}
                            alt=""
                            width={24}
                            height={24}
                            onError={(event) => {
                              event.currentTarget.style.display = "none";
                            }}
                          />
                        )}
                        {tokenName}
                      </button>
                      {!incomplete && exactQuantity !== null && (
                        <details className="wallet-quantity">
                          <summary
                            title={`Exact quantity: ${exactQuantity} ${tokenName}`}
                            aria-label={`Exact holding quantity for ${tokenName}: ${exactQuantity} ${tokenName}`}
                          >
                            Qty
                          </summary>
                          <div className="wallet-quantity-panel" role="note">
                            <span>Exact quantity</span>
                            <code>
                              {exactQuantity} {tokenName}
                            </code>
                          </div>
                        </details>
                      )}
                    </div>
                    {decimalsUnknown && quantity != null ? (
                      <small title="Token decimals are unavailable; this is the raw on-chain integer, not a token quantity">
                        Quantity precision unknown · {quantity} smallest units
                      </small>
                    ) : incomplete ? (
                      <small title="On-chain net movement; position attribution is incomplete">
                        {quantity != null
                          ? amount(formatUnits(BigInt(quantity), position.decimals))
                          : "—"}
                        {quantity != null && " observed net · incomplete"}
                      </small>
                    ) : null}
                  </td>
                  <td
                    className="holding-value"
                    title={
                      position.valueUsd == null
                        ? "Value unavailable: price or complete quantity is missing"
                        : undefined
                    }
                  >
                    {compactMoney(position.valueUsd)}
                  </td>
                  <td
                    className={`holding-pnl ${
                      position.unrealizedPnlUsd == null
                        ? ""
                        : Number(position.unrealizedPnlUsd) >= 0
                          ? "positive"
                          : "negative"
                    }`}
                    title={pnlDescription}
                    aria-label={pnlDescription}
                  >
                    {pnlPercent == null ? "—" : change(pnlPercent)}
                  </td>
                  <td className="holding-action">
                    {onTrade && (
                      <button
                        type="button"
                        className="profile-token-buy"
                        aria-label={
                          quickBuyAmount
                            ? `Buy ${tokenName} with ${quickBuyAmount} USDG`
                            : "Set a quick-buy amount"
                        }
                        disabled={!quickBuyAmount}
                        onClick={() => onTrade(position.token, "BUY", quickBuyAmount)}
                      >
                        <DesignIcon name="bolt" />
                        {quickBuyAmount ? `${quickBuyAmount} USDG` : "Set amount"}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!loading && !holdings.length && <EmptyState title="No positions" />}
      {positionCursor && (
        <button
          type="button"
          className="profile-load-more"
          disabled={paging !== null}
          onClick={morePositions}
        >
          Load more positions
        </button>
      )}
      <h3 className="profile-section-title">Trades</h3>
      <div className="table-scroll">
        <table className="wallet-trades-table">
          <thead>
            <tr>
              <th>Time</th>
              <th>Side</th>
              <th>Token</th>
              <th>Trade value</th>
            </tr>
          </thead>
          <tbody>
            {activities.map((activity) => (
              <tr key={activity.eventId}>
                <td
                  className="wallet-trade-time"
                  title={new Date(activity.timestampMs).toLocaleString()}
                >
                  <WalletExplorerLink chainId={activity.chainId} kind="tx" value={activity.txHash}>
                    {relativeTime(activity.timestampMs)}
                  </WalletExplorerLink>
                </td>
                <td className={`wallet-trade-side trade-side-${activity.kind}`}>
                  {
                    {
                      BUY: "Buy",
                      SELL: "Sell",
                      TRANSFER_IN: "Transfer in",
                      TRANSFER_OUT: "Transfer out",
                    }[activity.kind]
                  }
                </td>
                <td className="wallet-trade-token">
                  <button
                    type="button"
                    className="text-button wallet-token-identity"
                    title={activity.tokenName || activity.token}
                    onClick={() => onToken(activity.token)}
                  >
                    {safeUrl(activity.tokenLogo) && (
                      <img
                        src={safeUrl(activity.tokenLogo)}
                        alt=""
                        width={20}
                        height={20}
                        onError={(event) => {
                          event.currentTarget.style.display = "none";
                        }}
                      />
                    )}
                    {activity.tokenSymbol || activity.tokenName || shortAddress(activity.token)}
                  </button>
                </td>
                <td
                  className="wallet-trade-amount"
                  title={
                    activity.marketCapUsd == null
                      ? undefined
                      : `Fill MC ${money(activity.marketCapUsd)}`
                  }
                >
                  {compactMoney(activity.amountUsd)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!loading && !activities.length && <EmptyState title="No activity" />}
      {activityCursor && (
        <button
          type="button"
          className="profile-load-more"
          disabled={paging !== null}
          onClick={moreActivities}
        >
          Load more trades
        </button>
      )}
    </aside>
  );
}
function PrivateProfile({
  address,
  onFollowChanged,
}: {
  address: string;
  onFollowChanged: () => void;
}) {
  const state = useUserState();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  return (
    <section className="private-profile">
      {!state.authenticated ? null : (
        <>
          <div className="private-profile-actions">
            <button
              type="button"
              className="private-follow-button"
              title={state.followed.has(address) ? "Unfollow wallet" : "Follow wallet"}
              aria-label={state.followed.has(address) ? "Unfollow wallet" : "Follow wallet"}
              aria-pressed={state.followed.has(address)}
              disabled={pending || state.loading || Boolean(state.error)}
              onClick={() => {
                setPending(true);
                setError(null);
                void state
                  .setFollow(address, !state.followed.has(address))
                  .then(onFollowChanged)
                  .catch((cause: unknown) =>
                    setError(cause instanceof Error ? cause.message : "Follow failed"),
                  )
                  .finally(() => setPending(false));
              }}
            >
              <DesignIcon name="star" filled={state.followed.has(address)} />
            </button>
            <button
              type="button"
              className="private-note-toggle"
              title="Private note"
              aria-label="Private note"
              aria-expanded={noteOpen}
              disabled={state.loading || Boolean(state.error)}
              onClick={() => setNoteOpen((value) => !value)}
            >
              <Icon name="edit" size={14} />
            </button>
          </div>
          {noteOpen && !state.loading && !state.error && (
            <div className="private-note-popover">
              <PrivateNote
                key={`${address}:${state.notes[address] ?? ""}`}
                address={address}
                initialValue={state.notes[address] ?? ""}
              />
            </div>
          )}
          {(error || state.error) && (
            <p className="private-profile-error" role="alert">
              {error ?? state.error}
            </p>
          )}
        </>
      )}
    </section>
  );
}
function PrivateNote({ address, initialValue }: { address: string; initialValue: string }) {
  const state = useUserState();
  const [note, setNote] = useState(initialValue);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        setPending(true);
        setError(null);
        void state
          .saveNote(address, note)
          .catch((cause: unknown) =>
            setError(cause instanceof Error ? cause.message : "Note failed to save"),
          )
          .finally(() => setPending(false));
      }}
    >
      <label>
        Private note
        <textarea
          value={note}
          maxLength={1000}
          onChange={(event) => setNote(event.target.value)}
          disabled={pending}
        />
      </label>
      <button type="submit" disabled={pending || note === initialValue}>
        Save note
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
