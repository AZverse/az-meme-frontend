import { useCallback, useEffect, useState } from "react";

export type HomeTab = "discover" | "smart-money" | "positions";
export type Route =
  | { screen: "home"; tab: HomeTab }
  | { screen: "search" }
  | { screen: "token"; address: string }
  | { screen: "wallet"; address: string };

const address = /^0x[0-9a-fA-F]{40}$/;

export function parseRoute(hash: string): Route {
  const [first, second] = hash.replace(/^#\/?/, "").split("/");
  if (first === "search") return { screen: "search" };
  if (first === "token" && second && address.test(second))
    return { screen: "token", address: second };
  if (first === "wallet" && second && address.test(second))
    return { screen: "wallet", address: second };
  if (first === "smart-money" || first === "positions") return { screen: "home", tab: first };
  return { screen: "home", tab: "discover" };
}

export function routeHash(route: Route): string {
  switch (route.screen) {
    case "home":
      return route.tab === "discover" ? "#/" : `#/${route.tab}`;
    case "search":
      return "#/search";
    default:
      return `#/${route.screen}/${route.address}`;
  }
}

/** Hash routes keep deep links and the browser back button working without a router library. */
export function useHashRoute() {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  const [depth, setDepth] = useState(0);
  useEffect(() => {
    const sync = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const navigate = useCallback((next: Route, replace = false) => {
    const hash = routeHash(next);
    if (replace) window.history.replaceState(null, "", hash);
    else {
      window.history.pushState(null, "", hash);
      setDepth((value) => value + 1);
    }
    setRoute(parseRoute(hash));
  }, []);
  const back = useCallback(() => {
    if (depth > 0) {
      setDepth((value) => value - 1);
      window.history.back();
    } else navigate({ screen: "home", tab: "discover" }, true);
  }, [depth, navigate]);
  return { route, navigate, back };
}
