import { useState } from "react";
import { walletApi } from "../wallet-api";
import type { WalletProfileData } from "../wallet-types";
import { walletActivities } from "./api";
import { errorView } from "./errors";
import { compactUsd, plainPct, shortAddr, signedUsd, tone } from "./format";
import { useRemote } from "./hooks";
import { BackIcon, ChevronRight, StarIcon } from "./icons";
import { usePrivateState, useSession } from "./session";
import { ActivityRow } from "./SmartMoney";
import { walletLabel } from "./TokenTabs";
import { Avatar, Empty, ErrorLine, Loading, Tabs } from "./ui";

/** "https://x.com/spicyjay" → "@spicyjay". */
export function xHandle(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = /(?:x|twitter)\.com\/(?:#!\/)?@?([A-Za-z0-9_]{1,30})/i.exec(url);
  return match ? `@${match[1]}` : null;
}

export interface WalletStatsView {
  pnl: string;
  pnlTone: "up" | "down" | undefined;
  winRate: string;
  unrealized: string;
  unrealizedTone: "up" | "down" | undefined;
}

export function walletStats(profile: WalletProfileData | undefined): WalletStatsView {
  const stats = profile?.stats ?? null;
  const rate = stats?.winRate == null ? null : Number(stats.winRate) * 100;
  return {
    pnl: signedUsd(stats?.realizedPnlUsd),
    pnlTone: tone(stats?.realizedPnlUsd),
    winRate: rate === null || !Number.isFinite(rate) ? "—" : plainPct(rate, 1),
    unrealized: signedUsd(profile?.unrealizedPnlUsd),
    unrealizedTone: tone(profile?.unrealizedPnlUsd),
  };
}

export default function WalletDetail({
  address,
  back,
  openToken,
}: {
  address: string;
  back(): void;
  openToken(address: string): void;
}) {
  const { walletSignedIn, login } = useSession();
  const { followed, toggleFollow } = usePrivateState();
  const [tab, setTab] = useState<"holdings" | "trades">("holdings");
  const [followError, setFollowError] = useState<string | null>(null);
  const profile = useRemote(`wallet:${address}`, (signal) => walletApi.profile(address, signal));
  const positions = useRemote(tab === "holdings" ? `wallet-positions:${address}` : null, (signal) =>
    walletApi.positions(address, undefined, signal),
  );
  const activities = useRemote(tab === "trades" ? `wallet-trades:${address}` : null, (signal) =>
    walletActivities(address, signal),
  );
  const data = profile.data;
  const stats = walletStats(data);
  const label = walletLabel(data?.labels);
  const handle = xHandle(data?.xUrl);
  const following = followed.has(address.toLowerCase());
  const holdings = (positions.data?.items ?? []).filter(
    (row) => row.quantityAtomic !== "0" && row.observedNetAtomic !== "0",
  );
  return (
    <section className="h5-wallet" data-testid="h5-wallet">
      <header className="h5-topbar">
        <button type="button" className="h5-icon-button" aria-label="Back" onClick={back}>
          <BackIcon size={22} />
        </button>
        <h1>Wallet</h1>
        <button
          type="button"
          className={`h5-icon-button h5-push${following ? " h5-star-on" : ""}`}
          aria-label={following ? "Unfollow" : "Follow"}
          aria-pressed={following}
          data-testid="h5-wallet-follow"
          onClick={async () => {
            setFollowError(null);
            if (!walletSignedIn) return void login();
            try {
              await toggleFollow(address);
            } catch (cause) {
              setFollowError(errorView(cause).message);
            }
          }}
        >
          <StarIcon size={22} filled={following} />
        </button>
      </header>
      {followError && <p className="h5-error">{followError}</p>}
      {profile.error !== undefined && !data && (
        <ErrorLine error={profile.error} onRetry={profile.reload} />
      )}
      <div className="h5-wallet-identity">
        <Avatar src={data?.avatarUrl} seed={address} size={48} />
        <div>
          <strong data-testid="h5-wallet-name">
            {data?.name || shortAddr(address)}
            {label && ` · ${label}`}
          </strong>
          <span className="muted">
            {shortAddr(address)}
            {handle && ` · ${handle}`}
          </span>
        </div>
      </div>
      <div className="h5-card h5-wallet-stats">
        <div>
          <span className="muted">7d PnL</span>
          <strong className={stats.pnlTone} data-testid="h5-wallet-pnl">
            {stats.pnl}
          </strong>
        </div>
        <div>
          <span className="muted">7d win rate</span>
          <strong data-testid="h5-wallet-winrate">{stats.winRate}</strong>
        </div>
        <div>
          <span className="muted">Unrealized PnL</span>
          <strong className={stats.unrealizedTone} data-testid="h5-wallet-unrealized">
            {stats.unrealized}
          </strong>
        </div>
      </div>
      <Tabs
        className="h5-subtabs"
        items={[
          { value: "holdings" as const, label: "Holdings" },
          { value: "trades" as const, label: "Trades" },
        ]}
        value={tab}
        onChange={setTab}
        testId="h5-wallet-tab"
      />
      {tab === "holdings" &&
        (positions.error !== undefined && !positions.data ? (
          <ErrorLine error={positions.error} onRetry={positions.reload} />
        ) : !positions.data ? (
          <Loading />
        ) : holdings.length === 0 ? (
          <Empty title="No holdings" />
        ) : (
          holdings.map((row) => (
            <button
              key={row.token}
              type="button"
              className="h5-list-row"
              data-testid="h5-wallet-holding"
              onClick={() => openToken(row.token)}
            >
              <Avatar src={row.logo} seed={row.token} />
              <span className="h5-list-main">
                <strong>{row.symbol || shortAddr(row.token)}</strong>
                <span>
                  <span className="down">Holding</span>{" "}
                  <span className="muted">{row.name || ""}</span>
                </span>
              </span>
              <strong className="h5-list-end">{compactUsd(row.valueUsd)}</strong>
              <ChevronRight size={16} className="muted" />
            </button>
          ))
        ))}
      {tab === "trades" &&
        (activities.error !== undefined && !activities.data ? (
          <ErrorLine error={activities.error} onRetry={activities.reload} />
        ) : !activities.data ? (
          <Loading />
        ) : activities.data.items.length === 0 ? (
          <Empty title="No trades yet" />
        ) : (
          activities.data.items.map((row) => (
            <ActivityRow
              key={row.eventId}
              row={row}
              showWallet={false}
              onOpen={() => openToken(row.token)}
            />
          ))
        ))}
    </section>
  );
}
