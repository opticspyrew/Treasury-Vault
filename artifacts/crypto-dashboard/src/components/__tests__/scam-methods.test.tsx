import { afterEach, describe, it, expect } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { useState } from "react";
import {
  parseScammedVia,
  buildScammedViaLabel,
  scamBrand,
  SCAM_CHOICES,
} from "@/lib/scam-methods";
import ScamThumb from "../scam-thumbnail";
import ScamDetailPicker from "../scam-detail-picker";
afterEach(cleanup);
describe("exact scam recognition and preserved labels", () => {
  it("allows unusual free text beginning with an exact alias without losing the input", () => {
    function Form() {
      const [v, set] = useState("Unusual");
      return <ScamDetailPicker value={v} onChange={set} />;
    }
    render(<Form />);
    const input = screen.getByRole("textbox", { name: /Other scam method/ });
    fireEvent.change(input, { target: { value: "BTC" } });
    expect(screen.getByRole("textbox", { name: /Other scam method/ })).toBe(
      input,
    );
    fireEvent.change(input, { target: { value: "BTC unusual scheme" } });
    expect((input as HTMLInputElement).value).toBe("BTC unusual scheme");
    expect(screen.getByRole("img", { name: "Other scam method" })).toBeTruthy();
  });

  it("recognizes exact aliases and canonical labels", () => {
    for (const [label, brand] of [
      [" BTC ", "bitcoin"],
      ["Crypto: Tether (USDT)", "tether"],
      ["TRX", "tron"],
      ["cash app", "cashapp"],
      ["Apple", "apple"],
      ["Steam", "steam"],
    ])
      expect(scamBrand(label)).toBe(brand);
    expect(parseScammedVia("  payment firm:   CASHAPP ").detail).toBe(
      "CashApp",
    );
  });
  it("never guesses a brand from embedded tickers or punctuation", () => {
    for (const label of [
      "constructor",
      "__proto__",
      "toString",
      "Test Method",
      "bitcoin scam unrelated",
      "my BTC label",
      "cashapp!",
      "steamship",
      "Other: BTC",
      "",
      "   ",
      "Giftcard: Test Method",
    ]) {
      expect(scamBrand(label)).toBeNull();
      expect(parseScammedVia(label).raw).toBe(label);
    }
  });
  it("renders nonblank fallback and raw label", () => {
    render(<ScamThumb label="  Test Method (odd)!  " showLabel />);
    expect(
      screen.getByRole("img", { name: "Other scam method" }).textContent,
    ).toBe("◇");
    expect(screen.getByText("Test Method (odd)!")).toBeTruthy();
  });
  it("uses local bundled logos", () => {
    render(<ScamThumb label="USDT" />);
    expect(screen.getByRole("img").getAttribute("src")).toContain("tether.svg");
  });
  it("preserves inventories and unusual labels without rewriting on open", () => {
    const raw = "  Unusual admin label!?  ";
    function Form() {
      const [v, set] = useState(raw);
      return (
        <>
          <ScamDetailPicker value={v} onChange={set} />
          <output>{v}</output>
        </>
      );
    }
    render(<Form />);
    expect(
      (
        screen.getByRole("textbox", {
          name: /Other scam method/,
        }) as HTMLInputElement
      ).value,
    ).toBe(raw);
    fireEvent.change(screen.getByLabelText("Scam category"), {
      target: { value: "Crypto" },
    });
    const select = screen.getByLabelText(
      "Documented scam method",
    ) as HTMLSelectElement;
    expect(
      Array.from(select.options)
        .slice(1)
        .map((o) => o.value),
    ).toEqual(SCAM_CHOICES.Crypto);
    fireEvent.change(select, { target: { value: "Tron (TRX)" } });
    expect(screen.getByRole("status").textContent).toBe(
      buildScammedViaLabel("Crypto", "Tron (TRX)"),
    );
    expect(screen.getByRole("img", { name: "tron logo" })).toBeTruthy();
  });
});

const namedBrands = Object.entries(SCAM_CHOICES).flatMap(([category, choices]) =>
  choices.filter(value => value !== "Other").map(detail => buildScammedViaLabel(category, detail)),
);
it.each(namedBrands)("renders a bundled logo for %s", label => {
  const brand = scamBrand(label);
  expect(brand, label).toBeTruthy();
  const view = render(<ScamThumb label={label} />);
  expect(view.getByRole("img").getAttribute("src"), label).toContain(`${brand}.svg`);
});
