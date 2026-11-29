import { useState } from "react";
import { searchMarkets } from "./api";
import { MarketRow, type TokenActions } from "./Discover";
import { useDebounced, useRemote } from "./hooks";
import { CloseIcon, SearchIcon } from "./icons";
import { Empty, ErrorLine, Loading } from "./ui";

export default function Search({ actions, onCancel }: { actions: TokenActions; onCancel(): void }) {
  const [text, setText] = useState("");
  const query = useDebounced(text.trim(), 300);
  const results = useRemote(query ? `search:${query}` : null, (signal) =>
    searchMarkets(query, signal),
  );
  const items = results.data?.items ?? [];
  return (
    <section className="h5-search" data-testid="h5-search">
      <div className="h5-search-bar">
        <label className="h5-search-input">
          <SearchIcon size={16} />
          <input
            autoFocus
            value={text}
            placeholder="Search token or paste address"
            aria-label="Search tokens"
            data-testid="h5-search-input"
            onChange={(event) => setText(event.target.value)}
          />
          {text && (
            <button type="button" aria-label="Clear" onClick={() => setText("")}>
              <CloseIcon size={16} />
            </button>
          )}
        </label>
        <button type="button" className="h5-link" onClick={onCancel}>
          Cancel
        </button>
      </div>
      {query && (
        <>
          <h3 className="h5-section-label">Tokens</h3>
          {results.error !== undefined && items.length === 0 ? (
            <ErrorLine error={results.error} onRetry={results.reload} />
          ) : results.loading && !results.data ? (
            <Loading />
          ) : items.length === 0 ? (
            <Empty title="No matching tokens" />
          ) : (
            <div className="h5-mlist">
              {items.map((token) => (
                <MarketRow key={token.tokenAddress} token={token} window="1h" actions={actions} />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
