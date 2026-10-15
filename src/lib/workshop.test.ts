import { describe, expect, it } from "vitest";
import { availability, isOverdue } from "./workshop";

describe("availability", () => {
  it("subtracts quantities currently on loan", () => {
    const tool = { id: "t1", name: "Κοπίδι", category: null, code: null, total_quantity: 15, notes: null };
    expect(availability(tool, [{ tool_id: "t1", quantity: 3 }, { tool_id: "t2", quantity: 5 }, { tool_id: "t1", quantity: 2 }])).toBe(10);
  });
});

describe("isOverdue", () => {
  it("is overdue only after the due date", () => {
    const today = new Date("2026-10-15T10:00:00Z");
    expect(isOverdue("2026-10-14", today)).toBe(true);
    expect(isOverdue("2026-10-15", today)).toBe(false);
  });
});
