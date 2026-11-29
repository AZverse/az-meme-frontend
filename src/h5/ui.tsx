import { useState, type ReactNode } from "react";
import { safeUrl } from "../display";
import { errorView } from "./errors";
import type { Remote } from "./hooks";
import { BackIcon, CloseIcon } from "./icons";
import { useSession } from "./session";

const gradients = [
  ["#FFB547", "#F7931A"],
  ["#F08A5D", "#B83B5E"],
  ["#3A7BD5", "#3AD5C8"],
  ["#11998E", "#38EF7D"],
  ["#C33764", "#7F5AF0"],
  ["#F857A6", "#FF5858"],
];

function gradientFor(seed: string): string {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  const [from, to] = gradients[Math.abs(hash) % gradients.length]!;
  return `linear-gradient(135deg, ${from}, ${to})`;
}

/** Round token logo or wallet avatar; a broken or missing image falls back to a gradient disc. */
export function Avatar({
  src,
  seed,
  size = 32,
  label,
}: {
  src?: string | null;
  seed: string;
  size?: number;
  label?: string;
}) {
  const [failed, setFailed] = useState(false);
  const url = safeUrl(src);
  return (
    <span
      className="h5-avatar"
      style={{ width: size, height: size, background: gradientFor(seed) }}
      aria-label={label}
      role={label ? "img" : undefined}
    >
      {url && !failed && (
        <img src={url} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      )}
    </span>
  );
}

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  className,
  testId,
}: {
  items: ReadonlyArray<{ value: T; label: ReactNode }>;
  value: T;
  onChange(value: NoInfer<T>): void;
  className?: string;
  testId?: string;
}) {
  return (
    <div className={`h5-tabs ${className ?? ""}`} role="tablist" data-testid={testId}>
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          role="tab"
          aria-selected={item.value === value}
          data-testid={testId ? `${testId}-${item.value}` : undefined}
          onClick={() => onChange(item.value)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export function Sheet({
  title,
  onClose,
  children,
  testId,
}: {
  title: ReactNode;
  onClose(): void;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <div className="h5-sheet-layer" role="presentation">
      <button type="button" className="h5-sheet-backdrop" aria-label="Close" onClick={onClose} />
      <section className="h5-sheet" role="dialog" aria-modal="true" data-testid={testId}>
        <span className="h5-sheet-handle" aria-hidden="true" />
        <header className="h5-sheet-head">
          <h2>{title}</h2>
          <button type="button" className="h5-icon-button" aria-label="Close" onClick={onClose}>
            <CloseIcon size={22} />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}

export function Empty({
  title,
  detail,
  icon,
  testId,
}: {
  title: string;
  detail?: string;
  icon?: ReactNode;
  testId?: string;
}) {
  return (
    <div className="h5-empty" data-testid={testId ?? "h5-empty"}>
      {icon}
      <strong>{title}</strong>
      {detail && <p>{detail}</p>}
    </div>
  );
}

export function ErrorLine({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const view = errorView(error);
  return (
    <p className="h5-error" role="alert" title={view.code} data-testid="h5-error">
      {view.message}
      {onRetry && (
        <button type="button" onClick={onRetry}>
          Retry
        </button>
      )}
    </p>
  );
}

/** One remote list: an error only when nothing is shown, the first load, the empty state, or the rows. */
export function RemoteList({
  remote,
  count,
  empty,
  children,
}: {
  remote: Remote<unknown>;
  count: number;
  empty: ReactNode;
  children: ReactNode;
}) {
  if (remote.error !== undefined && count === 0)
    return <ErrorLine error={remote.error} onRetry={remote.reload} />;
  if (remote.loading && !remote.data) return <Loading />;
  return count === 0 ? empty : children;
}

export function BackButton({ onClick }: { onClick(): void }) {
  return (
    <button type="button" className="h5-icon-button" aria-label="Back" onClick={onClick}>
      <BackIcon size={22} />
    </button>
  );
}

export function LoginButton({
  className = "h5-btn primary small",
  testId,
}: {
  className?: string;
  testId?: string;
}) {
  const { login, loginPending } = useSession();
  return (
    <button
      type="button"
      className={className}
      data-testid={testId}
      disabled={loginPending}
      onClick={() => void login()}
    >
      Log in
    </button>
  );
}

export function Loading() {
  return (
    <p className="h5-loading" role="status">
      Loading…
    </p>
  );
}

/** Label/value line used in stat cards and sheets. */
export function KV({
  label,
  children,
  testId,
  className,
}: {
  label: ReactNode;
  children: ReactNode;
  testId?: string;
  className?: string;
}) {
  return (
    <div className="h5-kv">
      <span>{label}</span>
      <strong className={className} data-testid={testId}>
        {children}
      </strong>
    </div>
  );
}
