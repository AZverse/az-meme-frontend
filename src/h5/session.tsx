import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  authenticateAz,
  authenticateWallet,
  hasAzToken,
  hasSessionToken,
  memeAccountApi,
  memeApi,
  type LedgerCurrency,
  type MemeBalance,
  type MemeQuota,
  type WalletProvider,
} from "../api";
import { walletApi } from "../wallet-api";
import type { UserStateKind, UserStateRow, UserStateValue } from "../wallet-types";
import { errorView, type ErrorView } from "./errors";
import { decimalPattern } from "./format";
import { AUTH_EVENT, notifyAuthChanged, REFRESH_MS, useRemote } from "./hooks";
import type { H5Position } from "./api";
import type { AccountSummary } from "../types";

declare global {
  interface Window {
    ethereum?: WalletProvider;
  }
}

type Config = Awaited<ReturnType<typeof memeApi.getConfig>>;

interface SessionState {
  /** AZ login: balances, quotes, trades and transfers. */
  loggedIn: boolean;
  /** Wallet sign-in: watchlist, follows and saved settings. */
  walletSignedIn: boolean;
  loginPending: boolean;
  loginError: ErrorView | null;
  login(): Promise<void>;
  config: Config | undefined;
  userId: string | undefined;
  balances: MemeBalance[] | undefined;
  quota: MemeQuota | undefined;
  summary: (AccountSummary & { positions: H5Position[] }) | undefined;
  accountError: unknown;
  reloadAccount(): void;
}

const SessionContext = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [loggedIn, setLoggedIn] = useState(hasAzToken);
  const [walletSignedIn, setWalletSignedIn] = useState(hasSessionToken);
  const [loginPending, setLoginPending] = useState(false);
  const [loginError, setLoginError] = useState<ErrorView | null>(null);

  useEffect(() => {
    const sync = () => {
      setLoggedIn(hasAzToken());
      setWalletSignedIn(hasSessionToken());
    };
    window.addEventListener(AUTH_EVENT, sync);
    return () => window.removeEventListener(AUTH_EVENT, sync);
  }, []);

  const login = useCallback(async () => {
    const provider = window.ethereum;
    if (!provider) {
      setLoginError({ message: "No wallet found" });
      return;
    }
    setLoginPending(true);
    setLoginError(null);
    try {
      const accounts = await provider.request({ method: "eth_requestAccounts" });
      const address =
        Array.isArray(accounts) && typeof accounts[0] === "string" ? accounts[0] : null;
      if (!address) throw new Error("Wallet did not return an account");
      await authenticateAz(address, provider);
      // Private lists need the wallet session too; the AZ login alone still trades.
      await authenticateWallet(address, provider).catch(() => undefined);
    } catch (cause) {
      setLoginError(errorView(cause));
    } finally {
      setLoginPending(false);
      notifyAuthChanged();
    }
  }, []);

  const config = useRemote("config", () => memeApi.getConfig()).data;
  const balances = useRemote(
    loggedIn ? "balances" : null,
    () => memeAccountApi.balances(),
    REFRESH_MS,
  );
  const summary = useRemote<SessionState["summary"]>(
    loggedIn ? "summary" : null,
    (signal) => memeApi.getAccount(signal),
    REFRESH_MS,
  );
  const reloadBalances = balances.reload;
  const reloadSummary = summary.reload;
  const reloadAccount = useCallback(() => {
    reloadBalances();
    reloadSummary();
  }, [reloadBalances, reloadSummary]);

  const value: SessionState = {
    loggedIn,
    walletSignedIn,
    loginPending,
    loginError,
    login,
    config,
    userId: loggedIn ? balances.data?.userId : undefined,
    balances: loggedIn ? balances.data?.balances : undefined,
    quota: loggedIn ? balances.data?.quota : undefined,
    summary: loggedIn ? summary.data : undefined,
    accountError: balances.error ?? summary.error,
    reloadAccount,
  };
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionState {
  const value = useContext(SessionContext);
  if (!value) throw new Error("SessionProvider is required");
  return value;
}

export function availableBalance(
  balances: MemeBalance[] | undefined,
  currency: LedgerCurrency = "USDG",
): string | null {
  return balances?.find((row) => row.currency === currency)?.available ?? null;
}

interface PrivateState {
  watchlist: ReadonlySet<string>;
  followed: ReadonlySet<string>;
  settings: UserStateValue | null;
  toggleWatchlist(address: string): Promise<void>;
  toggleFollow(address: string): Promise<void>;
  saveSettings(value: UserStateValue): Promise<void>;
}

const PrivateContext = createContext<PrivateState | null>(null);
type Rows = Partial<Record<UserStateKind, UserStateRow[]>>;

async function loadKind(kind: UserStateKind, signal: AbortSignal): Promise<UserStateRow[]> {
  const rows: UserStateRow[] = [];
  let after: string | undefined;
  do {
    const page = await walletApi.state(kind, after, signal);
    rows.push(...page.items);
    after = page.nextCursor ?? undefined;
  } while (after && !signal.aborted);
  return rows;
}

export function PrivateStateProvider({ children }: { children: ReactNode }) {
  const { walletSignedIn } = useSession();
  const remote = useRemote<Rows>(walletSignedIn ? "private" : null, async (signal) => {
    const [watch, follow, settings] = await Promise.all(
      (["WATCHLIST", "FOLLOW", "SETTINGS"] as const).map((kind) => loadKind(kind, signal)),
    );
    return { WATCHLIST: watch, FOLLOW: follow, SETTINGS: settings };
  });
  const [local, setLocal] = useState<Rows | null>(null);
  const [localFor, setLocalFor] = useState<Rows | undefined>(undefined);
  // Local edits apply on top of the last server snapshot they were made against.
  const rows = useMemo<Rows | undefined>(
    () => (walletSignedIn ? (local && localFor === remote.data ? local : remote.data) : {}),
    [walletSignedIn, local, localFor, remote.data],
  );

  const value = useMemo<PrivateState>(() => {
    const save = async (kind: UserStateKind, target: string, next: UserStateValue | null) => {
      if (!walletSignedIn) throw new Error("Log in to continue");
      const normalized = target.toLowerCase();
      if (next === null) await walletApi.deleteState(kind, normalized);
      else await walletApi.saveState(kind, normalized, next);
      const base = rows ?? {};
      setLocalFor(remote.data);
      setLocal({
        ...base,
        [kind]: [
          ...(base[kind] ?? []).filter((row) => row.target !== normalized),
          ...(next === null ? [] : [{ target: normalized, value: next, updatedAt: Date.now() }]),
        ],
      });
    };
    const set = (kind: UserStateKind) =>
      new Set((rows?.[kind] ?? []).map((row) => row.target.toLowerCase()));
    const watchlist = set("WATCHLIST");
    const followed = set("FOLLOW");
    return {
      watchlist,
      followed,
      settings: rows?.SETTINGS?.find((row) => row.target === "preferences")?.value ?? null,
      toggleWatchlist: (address) =>
        save("WATCHLIST", address, watchlist.has(address.toLowerCase()) ? null : {}),
      toggleFollow: (address) =>
        save("FOLLOW", address, followed.has(address.toLowerCase()) ? null : {}),
      saveSettings: (next) => save("SETTINGS", "preferences", next),
    };
  }, [rows, remote.data, walletSignedIn]);
  return <PrivateContext.Provider value={value}>{children}</PrivateContext.Provider>;
}

export function usePrivateState(): PrivateState {
  const value = useContext(PrivateContext);
  if (!value) throw new Error("PrivateStateProvider is required");
  return value;
}

const quickBuyKey = "az:meme:h5:quick-buy";
interface StoredQuickBuy {
  amount: string;
  enabled: boolean;
}
function readQuickBuy(): StoredQuickBuy {
  try {
    const parsed = JSON.parse(localStorage.getItem(quickBuyKey) ?? "null") as unknown;
    if (parsed && typeof parsed === "object") {
      const { amount, enabled } = parsed as Partial<StoredQuickBuy>;
      return {
        amount: typeof amount === "string" && decimalPattern.test(amount) ? amount : "50",
        enabled: enabled === true,
      };
    }
  } catch {
    // Corrupt storage falls back to the default preset.
  }
  return { amount: "50", enabled: false };
}

interface QuickBuyState {
  amount: string;
  enabled: boolean;
  apply(amount: string): Promise<void>;
  disable(): void;
}
const QuickBuyContext = createContext<QuickBuyState | null>(null);

export function QuickBuyProvider({ children }: { children: ReactNode }) {
  const { walletSignedIn } = useSession();
  const { settings, saveSettings } = usePrivateState();
  const [stored, setStored] = useState(readQuickBuy);
  const saved = walletSignedIn ? settings?.quickBuyAmounts?.[0] : undefined;
  const amount = saved ?? stored.amount;
  const write = (next: StoredQuickBuy) => {
    localStorage.setItem(quickBuyKey, JSON.stringify(next));
    setStored(next);
  };
  const value: QuickBuyState = {
    amount,
    enabled: stored.enabled,
    apply: async (next) => {
      write({ amount: next, enabled: true });
      if (walletSignedIn) {
        // The first saved amount is also the desktop app's default buy amount.
        const rest = (settings?.quickBuyAmounts ?? []).filter((value) => value !== next);
        await saveSettings({ ...settings, quickBuyAmounts: [next, ...rest].slice(0, 3) });
      }
    },
    disable: () => write({ amount, enabled: false }),
  };
  return <QuickBuyContext.Provider value={value}>{children}</QuickBuyContext.Provider>;
}

export function useQuickBuy(): QuickBuyState {
  const value = useContext(QuickBuyContext);
  if (!value) throw new Error("QuickBuyProvider is required");
  return value;
}
