import { describe, it, expect } from "vitest";
import type { ParsedCsv } from "./csv";
import { inferColumnType } from "./csv";
import { profileDataset, describeColumnProfile } from "./semanticProfiling";
import { buildSchemaDescription } from "./schema";

const csv: ParsedCsv = {
  fileName: "synthetic.csv",
  totalRows: 4,
  warnings: [],
  columns: [
    { name: "order_id", type: "string" },
    { name: "postal_code", type: "string" },
    { name: "revenue", type: "number" },
    { name: "margin", type: "number" },
    { name: "order_date", type: "date" },
    { name: "latitude", type: "number" },
    { name: "longitude", type: "number" },
    { name: "region", type: "string" },
  ],
  rows: [
    { order_id: "ORD-0001", postal_code: "001234", revenue: "₹1,200.50", margin: "12%", order_date: "2025-01-01", latitude: "28.6", longitude: "77.2", region: "Delhi" },
    { order_id: "ORD-0002", postal_code: "001235", revenue: "‚¹500", margin: "15%", order_date: "2025-01-02", latitude: "19.0", longitude: "72.8", region: "delhi" },
    { order_id: "ORD-0003", postal_code: "001236", revenue: "TBD", margin: "n/a", order_date: "2025-01-03", latitude: "13.0", longitude: "80.2", region: "Mumbai" },
    { order_id: "ORD-0004", postal_code: "", revenue: "", margin: "", order_date: "bad-date", latitude: "", longitude: "", region: "" },
  ],
};

describe("semantic profiling", () => {
  it("classifies semantic types without treating identifiers as measures", () => {
    const profile = profileDataset(csv);
    const byName = Object.fromEntries(profile.columns.map((c) => [c.name, c]));
    expect(byName.order_id.semanticType).toBe("identifier");
    expect(byName.postal_code.semanticType).toBe("identifier");
    expect(byName.postal_code.notes.join(" ")).toMatch(/leading zeros/i);
    expect(byName.revenue.semanticType).toBe("currency");
    expect(byName.revenue.normalizedNumeric).toBe(true);
    expect(byName.revenue.invalidCount).toBe(1);
    expect(byName.revenue.missingCount).toBe(1);
    expect(byName.margin.semanticType).toBe("percentage");
    expect(byName.order_date.semanticType).toBe("date");
    expect(byName.latitude.semanticType).toBe("latitude");
    expect(byName.longitude.semanticType).toBe("longitude");
    expect(byName.region.semanticType).toBe("geographic_candidate");
  });

  it("keeps numeric identifiers and mixed columns out of quantitative inference", () => {
    expect(inferColumnType(["00123", "00124"], "postal_code")).toBe("string");
    expect(inferColumnType(["9876543210", "9876543211"], "phone")).toBe("string");
    expect(inferColumnType(["1", "2", "not-a-number"], "value")).toBe("string");
    expect(inferColumnType(["₹100", "‚¹500", "TBD"], "revenue")).toBe("number");
    expect(inferColumnType(["₹100", "‚¹500"], "amount")).toBe("number");
  });

  it("exposes confidence and ambiguity metadata in schema descriptions", () => {
    const text = buildSchemaDescription(csv);
    expect(text).toContain("semantic=currency");
    expect(text).toContain("confidence=");
    expect(text).toContain("invalid=1");
    expect(text).toContain("normalized_numeric=true");
    expect(text).not.toContain("Delhi");
    expect(text).not.toContain("ORD-0001");
    expect(describeColumnProfile(profileDataset(csv).columns[2])).toContain("semantic=currency");
    expect(describeColumnProfile(profileDataset(csv).columns[2])).toContain("invalid=1");
  });
});
