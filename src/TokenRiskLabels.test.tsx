import { cleanup, render, screen, within } from "@testing-library/react";
import * as matchers from "@testing-library/jest-dom/matchers";
import { afterEach, expect, it } from "vitest";
import { TokenRiskGrid } from "./TokenRiskLabels";
import type { Token } from "./types";
expect.extend(matchers);
const cleanScenario1 = cleanup;
afterEach(cleanScenario1);
const token = (security: Partial<Token["security"]>) => ({ security }) as Token;
const metric = (name: string) =>
  within(screen.getByText(name).closest(".risk-metric") as HTMLElement).getByRole("definition");
it("TokenRiskLabels: 3 related scenarios", async () => {
  // keeps known high risk visible when concentration is missing and distinguishes known zero
  await (async () => {
    render(
      <TokenRiskGrid
        token={token({ isHoneypot: true, top10HolderPct: null, devHoldingPct: "0" })}
      />,
    );
    expect(screen.queryByText("High risk")).toBeNull();
    expect(screen.queryByText(/Insufficient data/)).toBeNull();
    expect(screen.getByText(/Buying is disabled/)).toBeVisible();
    expect(metric("Dev")).toHaveTextContent("0%");
    expect(metric("Dev")).toHaveClass("security-safe");
    expect(metric("Top 10")).toHaveTextContent("—");
  })();
  await cleanScenario1();
  // applies every documented threshold including boundary values and boolean risk
  await (async () => {
    const expectTone = (security: Partial<Token["security"]>, label: string, tone: string) => {
      render(<TokenRiskGrid token={token(security)} />);
      expect(metric(label)).toHaveClass(`security-${tone}`);
      cleanup();
    };
    for (const [field, label, green, warning, red] of [
      ["top10HolderPct", "Top 10", "30", "45", "45.01"],
      ["devHoldingPct", "Dev", "5", "10", "10.01"],
      ["sniperHoldingPct", "Snipers", "15", "100", null],
      ["bundlerHoldingPct", "Bundlers", "10", "20", "20.01"],
      ["phishingHoldingPct", "Phishing", "10", "25", "25.01"],
      ["rugRatio", "Rug risk", "0.099", "0.3", "0.301"],
      ["sellTaxPct", "Sell tax", "0", "5", "5.001"],
    ] as const) {
      expectTone({ [field]: green }, label, "safe");
      expectTone({ [field]: warning }, label, "warning");
      if (red) expectTone({ [field]: red }, label, "danger");
    }
    expectTone({ rugRatio: "0.1" }, "Rug risk", "warning");
    expectTone({ isWashTrading: true }, "No wash", "danger");
    expectTone({ isOpenSource: false }, "Verified", "warning");
    expectTone({ isRenounced: false }, "Renounced", "warning");
  })();
  await cleanScenario1();
  // does not substitute volume fractions for holding risk and preserves unknown fields
  await (async () => {
    render(
      <TokenRiskGrid
        token={token({ ratVolumePct: "95", bundlerVolumePct: "40", phishingVolumePct: "30" })}
      />,
    );
    expect(metric("Rat")).toHaveTextContent("Unknown");
    expect(metric("Bundlers")).toHaveTextContent("—");
    expect(metric("Rat volume share")).toHaveTextContent("95%");
    expect(metric("Bundler volume share")).toHaveTextContent("40%");
    expect(screen.queryByText("Risk unknown")).toBeNull();
  })();
});
