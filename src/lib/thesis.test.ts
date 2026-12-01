import { describe, expect, it } from "vitest";
import {
  formatGroupNumber,
  groupStudentSortKey,
  isDigitalMachine,
  productionAvailability,
  remainingProductionUnits,
  studentGroupNumbers,
  validateGroupStudents,
  type ThesisGroup,
} from "./thesis";

const student = (id: string, lastName: string, firstName = "Όνομα") => ({
  id,
  full_name: `${lastName} ${firstName}`,
  first_name: firstName,
  last_name: lastName,
  student_number: null,
  email: null,
  phone: null,
  notes: null,
});

const group = (id: string, number: number, studentId: string, lastName = "Παπαδόπουλος"): ThesisGroup => ({
  id,
  group_number: number,
  created_at: "2026-12-01T10:00:00Z",
  members: [{ id: `${id}-member`, group_id: id, student_id: studentId, slot: 1, students: student(studentId, lastName) }],
});

describe("thesis group numbering", () => {
  it("displays group numbers with four digits", () => {
    expect(formatGroupNumber(1)).toBe("0001");
    expect(formatGroupNumber(12)).toBe("0012");
    expect(formatGroupNumber(12345)).toBe("12345");
  });
});

describe("thesis group members", () => {
  it("allows one to three different students", () => {
    expect(validateGroupStudents(["s1", null, null])).toEqual(["s1"]);
    expect(validateGroupStudents(["s1", "s2", "s3"])).toEqual(["s1", "s2", "s3"]);
    expect(() => validateGroupStudents([null, null, null])).toThrow();
    expect(() => validateGroupStudents(["s1", "s2", "s3", "s4"])).toThrow();
  });
  it("rejects the same student twice in one group", () => {
    expect(() => validateGroupStudents(["s1", "s1", null])).toThrow();
  });
  it("shows every other group a student belongs to, in numeric order", () => {
    const groups = [group("g10", 10, "s1"), group("g2", 2, "s1"), group("g3", 3, "s2")];
    expect(studentGroupNumbers(groups, "s1")).toEqual([2, 10]);
    expect(studentGroupNumbers(groups, "s1", "g2")).toEqual([10]);
  });
  it("sorts group names by surname and first name", () => {
    const alpha = group("g1", 1, "s1", "Αντωνίου");
    const beta = group("g2", 2, "s2", "Ζαφειρίου");
    expect(groupStudentSortKey(alpha).localeCompare(groupStudentSortKey(beta), "el")).toBeLessThan(0);
  });
});

describe("digital production machines", () => {
  it("only includes codes beginning with a capital Latin letter", () => {
    expect(isDigitalMachine({ code: "T150" })).toBe(true);
    expect(isDigitalMachine({ code: "D100" })).toBe(true);
    expect(isDigitalMachine({ code: "12-45" })).toBe(false);
    expect(isDigitalMachine({ code: "t150" })).toBe(false);
    expect(isDigitalMachine({ code: null })).toBe(false);
  });
  it("subtracts only active reservations for the same machine", () => {
    const tool = { id: "t1", name: "Laser", category: null, code: "T150", total_quantity: 4, notes: null };
    const appointments = [
      { tool_id: "t1", quantity: 2, completed_at: null },
      { tool_id: "t1", quantity: 1, completed_at: "2026-12-01T12:00:00Z" },
      { tool_id: "t2", quantity: 3, completed_at: null },
    ];
    expect(productionAvailability(tool, appointments)).toBe(2);
  });
  it("supports partial completion without completing the remaining machines", () => {
    expect(remainingProductionUnits(3, 1)).toBe(2);
    expect(remainingProductionUnits(3, 3)).toBe(0);
    expect(() => remainingProductionUnits(2, 3)).toThrow();
  });
});
