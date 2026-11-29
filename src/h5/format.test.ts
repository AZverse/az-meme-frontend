import { describe, expect, it } from "vitest";
import { ApiError } from "../api";
import { errorView } from "./errors";
import {
  balance,
  compactUsd,
  count,
  lifecycleBadge,
  marketSubline,
  MINUS,
  signedPct,
  signedUsd,
  tokenAmount,
  usdPrice,
} from "./format";
import type { Token } from "../types";

const life = (state: NonNullable<Token["lifecycle"]>["state"] | null) =>
  ({
    name: "Diamond Hand",
    ageSeconds: 7 * 60,
    lifecycle: state ? { state, progressPct: null, source: "LOCAL" } : undefined,
  }) as Pick<Token, "name" | "ageSeconds" | "lifecycle">;

describe("H5 number formatting", () => {
  it("keeps prices short: 4 significant digits below 1 and exponent for tiny values", () => {
    expect(usdPrice("0.0076841234567890123456789012345")).toBe("$0.007684");
    expect(usdPrice("0.000020846752630503391420396797274965")).toBe("$0.00002085");
    expect(usdPrice("0.0000000000000082")).toBe("$8.2e-15");
    expect(usdPrice("1234.5678")).toBe("$1,234.57");
    expect(usdPrice(null)).toBe("—");
    expect(usdPrice("not-a-number")).toBe("—");
  });

  it("compacts money and keeps the design's units", () => {
    expect(compactUsd("955634.12")).toBe("$955.6K");
    expect(compactUsd("7684321")).toBe("$7.68M");
    expect(compactUsd("904")).toBe("$904");
    expect(compactUsd("56.0912")).toBe("$56.09");
    expect(compactUsd("0.4")).toBe("$0.40");
    expect(compactUsd("0.0000005")).toBe("<$0.01");
    expect(compactUsd("0")).toBe("$0.00");
    expect(compactUsd(undefined)).toBe("—");
  });

  it("signs PnL and percent with the typographic minus", () => {
    expect(signedUsd("5.72")).toBe("+$5.72");
    expect(signedUsd("-2450")).toBe(`${MINUS}$2.5K`);
    expect(signedUsd("0")).toBe("$0.00");
    expect(signedPct("-8.8385168934113668447355653032018331")).toBe(`${MINUS}8.8%`);
    expect(signedPct("6.2")).toBe("+6.2%");
    expect(signedPct(null)).toBe("—");
  });

  it("formats counts, balances and token amounts without decimal tails", () => {
    expect(count(35578)).toBe("35,578");
    expect(count(null)).toBe("—");
    expect(balance("1280.5")).toBe("1,280.50");
    expect(tokenAmount("56090.123456789")).toBe("56.09K");
    expect(tokenAmount("6145")).toBe("6,145");
    expect(tokenAmount("0.000412345678901234567890")).toBe("0.0004123");
  });
});

describe("market row subline", () => {
  it("shows name and age outside the New tab", () => {
    expect(marketSubline(life("CURVE"), false)).toEqual({
      text: "Diamond Hand · 7m",
      warn: false,
    });
  });

  it("shows the launch lifecycle on the New tab", () => {
    expect(marketSubline(life("CURVE"), true).text).toBe("On curve · 7m");
    expect(marketSubline(life("NEAR_GRADUATION"), true)).toEqual({
      text: "Graduating soon",
      warn: true,
    });
    expect(marketSubline(life("GRADUATED"), true).text).toBe("Graduated");
    expect(marketSubline(life("NOT_APPLICABLE"), true).text).toBe("Graduated");
    expect(marketSubline(life("UNKNOWN"), true).text).toBe("Diamond Hand · 7m");
    expect(marketSubline(life(null), true).text).toBe("Diamond Hand · 7m");
  });

  it("labels the token page badge only for known launch states", () => {
    expect(lifecycleBadge(life("NEAR_GRADUATION"))).toBe("Graduating soon");
    expect(lifecycleBadge(life("NOT_APPLICABLE"))).toBeNull();
  });
});

describe("error messages", () => {
  it("maps internal codes to one short line and keeps the code", () => {
    expect(errorView(new ApiError("MEME_TRADING_DISABLED", "orders disabled", 403))).toEqual({
      message: "Trading is not open yet",
      code: "MEME_TRADING_DISABLED",
    });
    expect(errorView(new ApiError("MEME_SOMETHING_NEW", "raw internal text", 400))).toEqual({
      message: "Request failed. Try again",
      code: "MEME_SOMETHING_NEW",
    });
    expect(errorView(new ApiError("X", "y", 401)).message).toBe("Log in to continue");
    expect(errorView(new ApiError("MEME_REQUEST_FAILED", "Network", 0)).message).toBe(
      "Network error. Try again",
    );
    expect(errorView(new Error("x".repeat(200))).message).toBe("Something went wrong");
  });
});
