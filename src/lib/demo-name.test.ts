import { describe, expect, it } from "vitest";
import { DEMO_SHOP_NAME, demoNameFor } from "../../scripts/demo-shop.mjs";

describe("the rebuilt demo shop's name", () => {
  it("keeps a name typed in for a pitch", () => {
    expect(demoNameFor("Al Noor Jewellers")).toBe("Al Noor Jewellers");
    expect(demoNameFor("  Gold Line  ")).toBe("Gold Line");
  });
  it("replaces the old default name, or none, with Demo Store", () => {
    expect(DEMO_SHOP_NAME).toBe("Demo Store");
    expect(demoNameFor("Al Noor Jewellers (demo)")).toBe("Demo Store");
    expect(demoNameFor(null)).toBe("Demo Store");
    expect(demoNameFor("")).toBe("Demo Store");
  });
});
