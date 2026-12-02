import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner";
import * as XLSX from "xlsx";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { ExportButtons } from "@/components/ExportButtons";
import { Input } from "@/components/ui/input";
import { availability, importQuantity, isValidToolCode, openLoansQuery, toolsQuery, type Tool } from "@/lib/workshop";
import { productionAppointmentsQuery } from "@/lib/thesis";

export const Route = createFileRoute("/_authenticated/tools")({
  head: () => ({ meta: [
    { title: "Εργαλεία — Εργαστήριο Προπλασμάτων" },
    { name: "description", content: "Αποθήκη εργαλείων, κωδικοί και διαθέσιμες ποσότητες του Εργαστηρίου Προπλασμάτων ΕΜΠ." },
    { property: "og:title", content: "Εργαλεία — Εργαστήριο Προπλασμάτων" },
    { property: "og:description", content: "Διαχείριση αποθέματος εργαλείων και εισαγωγή καταλόγου από Excel." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(toolsQuery),
      context.queryClient.ensureQueryData(openLoansQuery),
      context.queryClient.ensureQueryData(productionAppointmentsQuery),
    ]),
  component: ToolsPage,
});

function ToolsPage() {
  const { data: tools } = useSuspenseQuery(toolsQuery);
  const { data: loans } = useSuspenseQuery(openLoansQuery);
  const { data: productionAppointments } = useSuspenseQuery(productionAppointmentsQuery);
  const qc = useQueryClient();
  const productionReserved = (toolId: string) => productionAppointments
    .filter((appointment) => appointment.tool_id === toolId && appointment.completed_at === null)
    .reduce((sum, appointment) => sum + appointment.quantity, 0);
  const [form, setForm] = useState({ code: "", name: "", category: "", total_quantity: 1 });
  const fileRef = useRef<HTMLInputElement>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const code = form.code.trim();
    if (code && !isValidToolCode(code)) { toast.error("Ο κωδικός μπορεί να είναι αριθμός με παύλα (π.χ. 12-45) ή κωδικός μηχανής με αρχικό κεφαλαίο γράμμα (π.χ. T150)."); return; }
    const { error } = await supabase.from("tools").insert({ code: code || null, name: form.name.trim(), category: form.category.trim() || null, total_quantity: form.total_quantity });
    if (error) { toast.error(error.message.includes("duplicate") || error.message.includes("unique") ? "Αυτός ο κωδικός χρησιμοποιείται ήδη." : error.message); return; }
    setForm({ code: "", name: "", category: "", total_quantity: 1 });
    qc.invalidateQueries({ queryKey: ["tools"] });
  }

  async function setQty(t: Tool, n: number) {
    const out = t.total_quantity - availability(t, loans) + productionReserved(t.id);
    if (n < out) { toast.error(`Δανεισμένα ή δεσμευμένα αυτή τη στιγμή: ${out}`); return; }
    const { error } = await supabase.from("tools").update({ total_quantity: n }).eq("id", t.id);
    if (error) { toast.error(error.message); return; }
    qc.invalidateQueries({ queryKey: ["tools"] });
  }

  async function remove(t: Tool) {
    if (!confirm(`Διαγραφή «${t.name}»;`)) return;
    const { error } = await supabase.from("tools").delete().eq("id", t.id);
    if (error) { toast.error("Δεν μπορεί να διαγραφεί, υπάρχει ιστορικό δανεισμών ή ραντεβού παραγωγής."); return; }
    qc.invalidateQueries({ queryKey: ["tools"] });
  }

  /** Εισαγωγή εργαλείων από Excel/CSV: κωδικός, περιγραφή, ποσότητα, δανεισμένα, διαθέσιμα. */
  async function importFile(file: File) {
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { codepage: 65001 });
      const sheetName = wb.SheetNames[0];
      const sheet = sheetName ? wb.Sheets[sheetName] : undefined;
      if (!sheet) { toast.error("Το αρχείο δεν έχει φύλλα."); return; }
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null });
      if (rows.length === 0) { toast.error("Το αρχείο δεν έχει γραμμές."); return; }

      const norm = (s: string) =>
        s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-zα-ω0-9]/g, "");
      const find = (row: Record<string, unknown>, keys: string[]) => {
        for (const k of Object.keys(row)) if (keys.includes(norm(k))) return row[k];
        return null;
      };
      const num = importQuantity;
      const str = (v: unknown) => (v === null || v === undefined ? null : String(v).trim() || null);

      const toInsert: { code: string | null; name: string; total_quantity: number }[] = [];
      let skipped = 0;
      for (const row of rows) {
        const codeRaw = str(find(row, ["κωδικος", "κωδικ", "code", "α/α", "id"]));
        const code = codeRaw ? codeRaw.replace(/\s+/g, "") : null;
        const name = str(find(row, ["περιγραφη", "περιγραφ", "ονομα", "name", "description", "εργαλειο"]));
        const quantity = num(find(row, ["ποσοτητα", "quantity", "συνολο", "αποθεμα"]));
        const loaned = num(find(row, ["δανεισμενα", "δανεισμοι", "loaned", "loanedcount"]));
        const available = num(find(row, ["διαθεσιμα", "available", "διαθεσιμa"]));
        if (!name) { skipped++; continue; }
        const total = quantity ?? (available !== null && loaned !== null ? available + loaned : null) ?? available ?? 1;
        if (code && !isValidToolCode(code)) throw new Error(`Μη έγκυρος κωδικός «${code}»: χρησιμοποιήστε αριθμούς με παύλα (π.χ. 12-45) ή αρχικό κεφαλαίο γράμμα για μηχανή (π.χ. T150).`);
        const existing = code ? tools.find((t) => t.code === code) : undefined;
        if (existing && total < existing.total_quantity - availability(existing, loans) + productionReserved(existing.id)) {
          throw new Error(`Το απόθεμα του «${name}» δεν μπορεί να είναι μικρότερο από τα ήδη δανεισμένα ή δεσμευμένα.`);
        }
        if (code && toInsert.some((t) => t.code === code)) throw new Error(`Ο κωδικός «${code}» υπάρχει δύο φορές στο αρχείο.`);
        toInsert.push({ code, name, total_quantity: total });
      }
      if (toInsert.length === 0) { toast.error("Δεν βρέθηκαν εργαλεία (στήλη «Περιγραφή»)."); return; }

      const { error } = await supabase.from("tools").upsert(toInsert, { onConflict: "code" });
      if (error) { toast.error(`Εισαγωγή: ${error.message}`); return; }
      toast.success(`Πέρασαν ${toInsert.length} εργαλεία${skipped ? `, παραλείφθηκαν ${skipped} χωρίς περιγραφή` : ""}.`);
      qc.invalidateQueries({ queryKey: ["tools"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Δεν διαβάστηκε το αρχείο.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Εργαλεία</h1>
        <ExportButtons table={() => ({ title: "Εργαλεία", filename: "ergaleia", headers: ["Κωδικός", "Εργαλείο", "Κατηγορία", "Σύνολο", "Διαθέσιμα"],
          rows: tools.map((t) => [t.code, t.name, t.category, t.total_quantity, availability(t, loans)]) })} />
      </div>
      <form onSubmit={add} className="bg-mat mt-4 flex flex-wrap items-end gap-2 rounded-lg border bg-card p-4">
        <Input placeholder="Κωδικός (12-45 ή T150)" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="w-40" />
        <Input required placeholder="Περιγραφή (π.χ. Κοπίδι)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-56" />
        <Input placeholder="Κατηγορία" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="w-44" />
        <Input type="number" min={0} value={form.total_quantity} onChange={(e) => setForm({ ...form, total_quantity: Number(e.target.value) })} className="w-24" />
        <Button type="submit">Προσθήκη</Button>
      </form>

      <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4">
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) importFile(f); }}
        />
        <Button variant="outline" onClick={() => fileRef.current?.click()}>Εισαγωγή από Excel</Button>
        <p className="text-xs text-muted-foreground">
          Στήλες: κωδικός, περιγραφή, ποσότητα, δανεισμένα, διαθέσιμα. Εργαλεία με υπάρχοντα κωδικό ενημερώνονται αυτόματα.
        </p>
      </div>

      <div className="mt-6 overflow-x-auto rounded-lg border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-muted-foreground">
            <tr><th className="p-3">Κωδικός</th><th className="p-3">Εργαλείο</th><th className="p-3">Κατηγορία</th><th className="p-3">Σύνολο</th><th className="p-3">Διαθέσιμα</th><th className="p-3"></th></tr>
          </thead>
          <tbody className="divide-y">
            {tools.map((t) => {
              const a = availability(t, loans);
              return (
                <tr key={t.id}>
                  <td className="p-3 font-mono text-muted-foreground">{t.code ?? "—"}</td>
                  <td className="p-3 font-medium">{t.name}</td>
                  <td className="p-3 text-muted-foreground">{t.category}</td>
                  <td className="p-3">
                    <Input type="number" min={0} defaultValue={t.total_quantity} className="h-8 w-20"
                      onBlur={(e) => { const n = Number(e.target.value); if (n !== t.total_quantity) setQty(t, n); }} />
                  </td>
                  <td className={`p-3 font-mono ${a === 0 ? "text-destructive" : "text-success"}`}>{a}</td>
                  <td className="p-3 text-right"><Button size="sm" variant="ghost" onClick={() => remove(t)}>Διαγραφή</Button></td>
                </tr>
              );
            })}
            {tools.length === 0 && <tr><td colSpan={6} className="p-8 text-center text-muted-foreground">Δεν υπάρχουν εργαλεία ακόμα.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
