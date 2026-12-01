import { describe, expect, it } from "vitest";
import { availability, canDeleteStudent, importQuantity, isOverdue, isValidStudentCode, isValidToolCode, nextToolCode, openLoansFor, todayISO } from "./workshop";


describe("todayISO", () => {
  it("formats the day of entry as YYYY-MM-DD with padded month and day", () => {
    expect(todayISO(new Date(2026, 11, 1))).toBe("2026-12-01");
    expect(todayISO(new Date(2026, 0, 5))).toBe("2026-01-05");
  });
});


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

describe("tool import rules", () => {
  it("preserves zero stock rather than replacing it with one", () => {
    expect(importQuantity(0)).toBe(0);
    expect(importQuantity("0")).toBe(0);
    expect(importQuantity("")).toBeNull();
  });
  it("rejects negative or fractional tool counts", () => {
    expect(() => importQuantity(-1)).toThrow();
    expect(() => importQuantity("1,5")).toThrow();
  });
  it("suggests a code that is not already used", () => {
    expect(nextToolCode([{ code: "1" }, { code: "2" }, { code: "5-1" }])).toBe("3");
  });
});

describe("code formats", () => {
  it("tool codes are numbers with optional hyphens or machine codes with an initial capital", () => {
    expect(isValidToolCode("123")).toBe(true);
    expect(isValidToolCode("12-45")).toBe(true);
    expect(isValidToolCode("T150")).toBe(true);
    expect(isValidToolCode("D100-2")).toBe(true);
    expect(isValidToolCode("ar12345")).toBe(false);
    expect(isValidToolCode("t150")).toBe(false);
    expect(isValidToolCode("12-")).toBe(false);
  });
  it("student AM is ar followed by exactly five digits", () => {
    expect(isValidStudentCode("ar12345")).toBe(true);
    expect(isValidStudentCode("ar1234")).toBe(false);
    expect(isValidStudentCode("12345")).toBe(false);
  });
});

describe("student deletion", () => {
  it("allows deleting a student with no loans", () => {
    expect(canDeleteStudent([])).toBe(true);
  });
  it("allows deleting a student whose loans were all returned", () => {
    expect(canDeleteStudent([{ returned_at: "2026-10-01T10:00:00Z" }])).toBe(true);
  });
  it("blocks deleting a student with a loan still out", () => {
    expect(canDeleteStudent([{ returned_at: "2026-10-01T10:00:00Z" }, { returned_at: null }])).toBe(false);
  });
});

describe("loans shown on the lending card", () => {
  const loans = [
    { student_id: "s1", returned_at: null, due_date: "2026-10-20" },
    { student_id: "s2", returned_at: null, due_date: "2026-10-18" },
    { student_id: "s1", returned_at: null, due_date: "2026-10-17" },
    { student_id: "s1", returned_at: "2026-10-10T10:00:00Z", due_date: "2026-10-09" },
  ];
  it("lists only that student's open loans, soonest due first", () => {
    expect(openLoansFor("s1", loans)).toEqual([
      { student_id: "s1", returned_at: null, due_date: "2026-10-17" },
      { student_id: "s1", returned_at: null, due_date: "2026-10-20" },
    ]);
  });
  it("shows nothing for a student that is not selected yet", () => {
    expect(openLoansFor(null, loans)).toEqual([]);
  });
});


import { addLoanItem, remainingAfterReturn } from "./workshop";

describe("multi-tool loans", () => {
  it("allows up to 5 different tools", () => {
    let items: { toolId: string; qty: number }[] = [];
    for (const id of ["a", "b", "c", "d", "e", "f"]) items = addLoanItem(items, id);
    expect(items.map((i) => i.toolId)).toEqual(["a", "b", "c", "d", "e"]);
  });
  it("does not add the same tool twice", () => {
    expect(addLoanItem([{ toolId: "a", qty: 2 }], "a")).toEqual([{ toolId: "a", qty: 2 }]);
  });
});

describe("partial return", () => {
  it("keeps the rest on loan", () => {
    expect(remainingAfterReturn(3, 1)).toBe(2);
    expect(remainingAfterReturn(3, 3)).toBe(0);
  });
  it("rejects returning more than borrowed or zero", () => {
    expect(() => remainingAfterReturn(2, 3)).toThrow();
    expect(() => remainingAfterReturn(2, 0)).toThrow();
  });
});
