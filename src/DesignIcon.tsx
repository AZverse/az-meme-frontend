import type { ReactNode, SyntheticEvent } from "react";

// Figma 22708:17371 and 22450:37011 supply the fixed flame/brain/microphone assets.
export function DesignIcon({
  name,
  filled = false,
}: {
  name: "flame" | "star" | "bolt";
  filled?: boolean;
}) {
  if (name === "star" || name === "bolt")
    return (
      <svg className={`design-icon icon-${name}`} viewBox="0 0 16 16" aria-hidden="true">
        {name === "star" ? (
          <path
            d="m8 1.5 1.95 4.15 4.55.6-3.3 3.2.85 4.55L8 11.8 3.95 14l.85-4.55-3.3-3.2 4.55-.6Z"
            fill={filled ? "#f5b532" : "none"}
            stroke={filled ? "#f5b532" : "currentColor"}
            strokeWidth="1"
          />
        ) : (
          <path d="M9.3 1 3.5 9h4l-.8 6 5.8-8h-4Z" fill="#f5d35b" />
        )}
      </svg>
    );
  return (
    <img
      className={`design-icon icon-${name}`}
      src={`/icons/${name}.svg`}
      alt=""
      aria-hidden="true"
    />
  );
}

const paths = {
  copy: (
    <>
      <rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.5" />
      <path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" />
    </>
  ),
  transfer: (
    <>
      <path d="M2.5 5.5h10l-2.5-2.5" />
      <path d="M13.5 10.5h-10l2.5 2.5" />
    </>
  ),
  search: (
    <>
      <circle cx="7" cy="7" r="4.5" />
      <path d="m10.5 10.5 3 3" />
    </>
  ),
  close: <path d="m4 4 8 8M12 4l-8 8" />,
  edit: (
    <>
      <path d="m3 11.8-.5 2.2 2.2-.5 7.9-7.9-1.7-1.7Z" />
      <path d="m10.2 4.6 1.7 1.7" />
    </>
  ),
  info: (
    <>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 7.2v3.6M8 5.2v.1" />
    </>
  ),
  plus: (
    <>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 5.5v5M5.5 8h5" />
    </>
  ),
  chevron: <path d="m4.5 6.5 3.5 3.5 3.5-3.5" />,
  web: (
    <>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M2.5 8h11M8 2.5c1.6 1.6 2.3 3.5 2.3 5.5S9.6 11.9 8 13.5C6.4 11.9 5.7 10 5.7 8S6.4 4.1 8 2.5Z" />
    </>
  ),
  x: <path d="m3 3 10 10M13 3 3 13" />,
  bell: (
    <>
      <path d="M4 11V7.5a4 4 0 0 1 8 0V11l1 1.5H3Z" />
      <path d="M6.5 14h3" />
    </>
  ),
  globe: (
    <>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M3 6h10M3 10h10M8 2.5c-2 2.8-2 8.2 0 11M8 2.5c2 2.8 2 8.2 0 11" />
    </>
  ),
  settings: (
    <>
      <circle cx="8" cy="8" r="2" />
      <path d="M8 1.8 9.3 3l1.8-.3.6 1.7 1.7.6-.3 1.8L14.2 8 13 9.3l.3 1.8-1.7.6-.6 1.7-1.8-.3L8 14.2 6.7 13l-1.8.3-.6-1.7-1.7-.6.3-1.8L1.8 8 3 6.7l-.3-1.8 1.7-.6.6-1.7 1.8.3Z" />
    </>
  ),
  gift: (
    <>
      <rect x="2.5" y="6" width="11" height="3" rx="0.5" />
      <path d="M3.5 9v4.5h9V9M8 6v7.5M8 6C6.5 3 4 3.5 4.8 5.2 5.3 6 8 6 8 6Zm0 0c1.5-3 4-2.5 3.2-.8C10.7 6 8 6 8 6Z" />
    </>
  ),
  logout: (
    <>
      <path d="M6.5 2.5h-3v11h3" />
      <path d="M10 5l3 3-3 3M13 8H6" />
    </>
  ),
} as const;
type IconName = keyof typeof paths;
/** Line icons drawn on a 16px grid; colour follows the surrounding text. */
export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      className={`ui-icon ui-icon-${name}`}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}
/** Empty-state planet from the Watchlist frame. */
export function EmptyState({
  title = "No Data",
  children,
}: {
  title?: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty-data">
      <svg width="88" height="66" viewBox="0 0 88 66" fill="none" aria-hidden="true">
        <circle cx="44" cy="33" r="26" stroke="#2e3440" strokeWidth="3" />
        <path
          d="M14 40c-9 5-12 10-8 12 6 3 29-3 50-14S88 16 82 13c-3-2-9-1-16 2"
          stroke="#2e3440"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
      <span>{title}</span>
      {children}
    </div>
  );
}
/** A remote logo or avatar that fails to load is hidden, leaving the initial behind it. */
export function hideBrokenImage(event: SyntheticEvent<HTMLImageElement>) {
  event.currentTarget.style.display = "none";
}
