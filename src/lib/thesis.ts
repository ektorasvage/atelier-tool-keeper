import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Student, Tool } from "@/lib/workshop";

export type ThesisGroupMember = {
  id: string;
  group_id: string;
  student_id: string;
  slot: number;
  students: Student | null;
};

export type ThesisGroup = {
  id: string;
  group_number: number;
  created_at: string;
  members: ThesisGroupMember[];
};

export type ProductionAppointment = {
  id: string;
  group_id: string;
  tool_id: string;
  quantity: number;
  production_date: string;
  created_at: string;
  completed_at: string | null;
  notes: string | null;
  tools: Pick<Tool, "id" | "name" | "code"> | null;
};

function must<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data as T;
}

export const thesisGroupsQuery = queryOptions({
  queryKey: ["thesis-groups"],
  queryFn: async () => {
    const rows = must(
      await supabase
        .from("thesis_groups")
        .select("*, thesis_group_members(id, group_id, student_id, slot, students(*))")
        .order("group_number"),
    ) as unknown as (Omit<ThesisGroup, "members"> & { thesis_group_members: ThesisGroupMember[] })[];
    return rows.map(({ thesis_group_members, ...group }) => ({ ...group, members: thesis_group_members }));
  },
});

export const productionAppointmentsQuery = queryOptions({
  queryKey: ["production-appointments"],
  queryFn: async () =>
    must(
      await supabase
        .from("production_appointments")
        .select("*, tools(id, name, code)")
        .order("created_at", { ascending: false }),
    ) as ProductionAppointment[],
});

/** Μόνο οι ψηφιακές εργαλειομηχανές έχουν κωδικό με αρχικό λατινικό κεφαλαίο. */
export function isDigitalMachine(tool: Pick<Tool, "code">) {
  return /^[A-Z]/.test(tool.code ?? "");
}

/** Εμφάνιση αύξοντα αριθμού ομάδας με τέσσερα ψηφία. */
export function formatGroupNumber(groupNumber: number) {
  return String(groupNumber).padStart(4, "0");
}

export function membersBySlot(group: ThesisGroup) {
  return [...group.members].sort((a, b) => a.slot - b.slot);
}

/** Όλες οι ομάδες ενός σπουδαστή, ώστε να φαίνονται δίπλα από το όνομά του. */
export function studentGroupNumbers(groups: ThesisGroup[], studentId: string, excludeGroupId?: string) {
  return groups
    .filter((group) => group.id !== excludeGroupId && group.members.some((member) => member.student_id === studentId))
    .map((group) => group.group_number)
    .sort((a, b) => a - b);
}

/** Μία ομάδα έχει έναν έως τρεις διαφορετικούς σπουδαστές. */
export function validateGroupStudents(studentIds: (string | null)[]) {
  const ids = studentIds.filter((id): id is string => !!id);
  if (ids.length < 1) throw new Error("Επιλέξτε τουλάχιστον τον Σπουδαστή 1.");
  if (ids.length > 3) throw new Error("Μια ομάδα μπορεί να έχει έως 3 σπουδαστές.");
  if (new Set(ids).size !== ids.length) throw new Error("Ο ίδιος σπουδαστής δεν μπορεί να μπει δύο φορές στην ίδια ομάδα.");
  return ids;
}

/** Διαθέσιμες μονάδες μηχανής μετά από τα ενεργά ραντεβού παραγωγής. */
export function productionAvailability(tool: Tool, appointments: Pick<ProductionAppointment, "tool_id" | "quantity" | "completed_at">[]) {
  const reserved = appointments
    .filter((appointment) => appointment.tool_id === tool.id && appointment.completed_at === null)
    .reduce((sum, appointment) => sum + appointment.quantity, 0);
  return tool.total_quantity - reserved;
}

/** Μερική ολοκλήρωση: πόσες μονάδες παραγωγής μένουν ενεργές. */
export function remainingProductionUnits(quantity: number, completing: number) {
  if (!Number.isInteger(completing) || completing < 1 || completing > quantity) {
    throw new Error(`Η ολοκλήρωση πρέπει να είναι από 1 έως ${quantity} μονάδες.`);
  }
  return quantity - completing;
}

/** Αλφαβητικό κλειδί ομάδας από επώνυμο και όνομα όλων των μελών. */
export function groupStudentSortKey(group: ThesisGroup) {
  return group.members
    .map((member) => member.students)
    .filter((student): student is Student => !!student)
    .sort((a, b) =>
      (a.last_name ?? a.full_name).localeCompare(b.last_name ?? b.full_name, "el") ||
      (a.first_name ?? "").localeCompare(b.first_name ?? "", "el"),
    )
    .map((student) => `${student.last_name ?? student.full_name} ${student.first_name ?? ""}`)
    .join(" ");
}
