import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type Student = { id: string; full_name: string; first_name: string | null; last_name: string | null; student_number: string | null; email: string | null; phone: string | null; notes: string | null };
export type Tool = { id: string; name: string; category: string | null; code: string | null; total_quantity: number; notes: string | null };
export type Loan = {
  id: string; student_id: string; tool_id: string; quantity: number; loaned_at: string;
  due_date: string; returned_at: string | null; notes: string | null;
  students?: Pick<Student, "id" | "full_name" | "first_name" | "last_name" | "student_number" | "email" | "phone"> | null;
  tools?: Pick<Tool, "id" | "name"> | null;
};

function must<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

export const studentsQuery = queryOptions({
  queryKey: ["students"],
  queryFn: async () => must(await supabase.from("students").select("*").order("last_name").order("first_name")) as Student[],
});

export const toolsQuery = queryOptions({
  queryKey: ["tools"],
  queryFn: async () => must(await supabase.from("tools").select("*").order("name")) as Tool[],
});

export const openLoansQuery = queryOptions({
  queryKey: ["loans", "open"],
  queryFn: async () =>
    must(
      await supabase
        .from("loans")
        .select("*, students(id, full_name, first_name, last_name, student_number, email, phone), tools(id, name)")
        .is("returned_at", null)
        .order("due_date"),
    ) as Loan[],
});

export const studentLoansQuery = (id: string) =>
  queryOptions({
    queryKey: ["loans", "student", id],
    queryFn: async () =>
      must(await supabase.from("loans").select("*, tools(id, name)").eq("student_id", id).order("loaned_at", { ascending: false })) as Loan[],
  });

/** Available units of a tool = total minus quantities currently out. */
export function availability(tool: Tool, openLoans: Pick<Loan, "tool_id" | "quantity">[]) {
  const out = openLoans.filter((l) => l.tool_id === tool.id).reduce((s, l) => s + l.quantity, 0);
  return tool.total_quantity - out;
}

export function isOverdue(dueDate: string, today = new Date()) {
  const t = today.toISOString().slice(0, 10);
  return dueDate < t;
}

export function fmtDate(d: string) {
  return new Date(d).toLocaleDateString("el-GR");
}

export function addDays(n: number) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Σημερινή ημερομηνία σε μορφή YYYY-MM-DD, τοπική ώρα του υπολογιστή. */
export function todayISO(today = new Date()) {
  const y = today.getFullYear();
  const m = String(today.getMonth() + 1).padStart(2, "0");
  const d = String(today.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Αριθμός μητρώου σπουδαστή: ar + 5 ψηφία, π.χ. ar12345. */
export function isValidStudentCode(code: string) {
  return /^ar\d{5}$/.test(code.trim());
}

/** Κωδικός εργαλείου: αριθμός με παύλα ή κωδικός μηχανής με αρχικό λατινικό κεφαλαίο, π.χ. 12-45 ή T150. */
export function isValidToolCode(code: string) {
  return /^(?:[0-9]+(?:-[0-9]+)*|[A-Z][0-9A-Z]*(?:-[0-9A-Z]+)*)$/.test(code.trim());
}

/** Preserve zero stock in Excel; reject invalid or fractional quantities. */
export function importQuantity(value: unknown): number | null {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const n = Number(String(value).trim().replace(",", "."));
  if (!Number.isSafeInteger(n) || n < 0) throw new Error("Η ποσότητα πρέπει να είναι ακέραιος αριθμός, τουλάχιστον 0.");
  return n;
}

/** Πρόταση επόμενου ελεύθερου αριθμητικού κωδικού εργαλείου. */
export function nextToolCode(tools: Pick<Tool, "code">[]) {
  const used = new Set(
    tools.map((t) => t.code).filter((c) => c !== null && /^\d+$/.test(c)) as string[],
  );
  for (let n = 1; n <= 999999; n++) {
    if (!used.has(String(n))) return String(n);
  }
  return "";
}

/** Ένας σπουδαστής διαγράφεται μόνο όταν δεν έχει κανέναν ενεργό δανεισμό. */
export function canDeleteStudent(loans: Pick<Loan, "returned_at">[]) {
  return loans.every((l) => l.returned_at !== null);
}

/** Ενεργοί δανεισμοί ενός σπουδαστή, κατά σειρά προθεσμίας. */
export function openLoansFor<T extends Pick<Loan, "student_id" | "returned_at" | "due_date">>(
  studentId: string | null | undefined,
  loans: T[],
) {
  if (!studentId) return [];
  return loans
    .filter((l) => l.student_id === studentId && l.returned_at === null)
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
}


/** Μέχρι τόσα διαφορετικά εργαλεία σε έναν δανεισμό. */
export const MAX_LOAN_ITEMS = 5;

/** Προσθήκη εργαλείου στη λίστα δανεισμού: όχι διπλό, όχι πάνω από 5 είδη. */
export function addLoanItem(items: { toolId: string; qty: number }[], toolId: string) {
  if (items.some((i) => i.toolId === toolId) || items.length >= MAX_LOAN_ITEMS) return items;
  return [...items, { toolId, qty: 1 }];
}

/** Μερική επιστροφή: πόσα τεμάχια μένουν δανεισμένα. */
export function remainingAfterReturn(quantity: number, returning: number) {
  if (!Number.isInteger(returning) || returning < 1 || returning > quantity) throw new Error(`Η επιστροφή πρέπει να είναι από 1 έως ${quantity} τεμάχια.`);
  return quantity - returning;
}
