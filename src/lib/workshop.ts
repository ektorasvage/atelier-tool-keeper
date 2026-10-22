import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type Student = { id: string; full_name: string; student_number: string | null; email: string | null; phone: string | null; notes: string | null };
export type Tool = { id: string; name: string; category: string | null; code: string | null; total_quantity: number; notes: string | null };
export type Loan = {
  id: string; student_id: string; tool_id: string; quantity: number; loaned_at: string;
  due_date: string; returned_at: string | null; notes: string | null;
  students?: Pick<Student, "id" | "full_name" | "student_number" | "email" | "phone"> | null;
  tools?: Pick<Tool, "id" | "name"> | null;
};

function must<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

export const studentsQuery = queryOptions({
  queryKey: ["students"],
  queryFn: async () => must(await supabase.from("students").select("*").order("full_name")) as Student[],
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
        .select("*, students(id, full_name, student_number, email, phone), tools(id, name)")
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

/** School tool code format: ar + 5 digits, e.g. ar12345. */
export function isValidToolCode(code: string) {
  return /^ar\d{5}$/.test(code.trim());
}

/** Preserve zero stock in Excel; reject invalid or fractional quantities. */
export function importQuantity(value: unknown): number | null {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const n = Number(String(value).trim().replace(",", "."));
  if (!Number.isSafeInteger(n) || n < 0) throw new Error("Η ποσότητα πρέπει να είναι ακέραιος αριθμός, τουλάχιστον 0.");
  return n;
}

/** Next free code suggestion (ar + 5 digits). */
export function nextToolCode(tools: Pick<Tool, "code">[]) {
  const used = new Set(tools.map((t) => t.code).filter(Boolean) as string[]);
  for (let n = 1; n <= 99999; n++) {
    const code = `ar${String(n).padStart(5, "0")}`;
    if (!used.has(code)) return code;
  }
  return "";
}
