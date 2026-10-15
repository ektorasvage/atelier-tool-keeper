import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { availability, openLoansQuery, toolsQuery, type Tool } from "@/lib/workshop";

export const Route = createFileRoute("/_authenticated/tools")({
  head: () => ({ meta: [{ title: "Εργαλεία — Εργαστήριο Προπλασμάτων" }] }),
  loader: ({ context }) =>
    Promise.all([context.queryClient.ensureQueryData(toolsQuery), context.queryClient.ensureQueryData(openLoansQuery)]),
  component: ToolsPage,
});

function ToolsPage() {
  const { data: tools } = useSuspenseQuery(toolsQuery);
  const { data: loans } = useSuspenseQuery(openLoansQuery);
  const qc = useQueryClient();
  const [form, setForm] = useState({ name: "", category: "", total_quantity: 1 });

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await supabase.from("tools").insert({ name: form.name.trim(), category: form.category.trim() || null, total_quantity: form.total_quantity });
    if (error) { toast.error(error.message); return; }
    setForm({ name: "", category: "", total_quantity: 1 });
    qc.invalidateQueries({ queryKey: ["tools"] });
  }

  async function setQty(t: Tool, n: number) {
    const out = t.total_quantity - availability(t, loans);
    if (n < out) { toast.error(`Δανεισμένα αυτή τη στιγμή: ${out}`); return; }
    const { error } = await supabase.from("tools").update({ total_quantity: n }).eq("id", t.id);
    if (error) { toast.error(error.message); return; }
    qc.invalidateQueries({ queryKey: ["tools"] });
  }

  async function remove(t: Tool) {
    if (!confirm(`Διαγραφή «${t.name}»;`)) return;
    const { error } = await supabase.from("tools").delete().eq("id", t.id);
    if (error) { toast.error("Δεν μπορεί να διαγραφεί, υπάρχει ιστορικό δανεισμών."); return; }
    qc.invalidateQueries({ queryKey: ["tools"] });
  }

  return (
    <div>
      <h1 className="text-2xl font-semibold">Εργαλεία</h1>
      <form onSubmit={add} className="bg-mat mt-4 flex flex-wrap items-end gap-2 rounded-lg border bg-card p-4">
        <Input required placeholder="Όνομα (π.χ. Κοπίδι)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-56" />
        <Input placeholder="Κατηγορία" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="w-44" />
        <Input type="number" min={0} value={form.total_quantity} onChange={(e) => setForm({ ...form, total_quantity: Number(e.target.value) })} className="w-24" />
        <Button type="submit">Προσθήκη</Button>
      </form>
      <div className="mt-6 overflow-x-auto rounded-lg border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-muted-foreground">
            <tr><th className="p-3">Εργαλείο</th><th className="p-3">Κατηγορία</th><th className="p-3">Σύνολο</th><th className="p-3">Διαθέσιμα</th><th className="p-3"></th></tr>
          </thead>
          <tbody className="divide-y">
            {tools.map((t) => {
              const a = availability(t, loans);
              return (
                <tr key={t.id}>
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
            {tools.length === 0 && <tr><td colSpan={5} className="p-8 text-center text-muted-foreground">Δεν υπάρχουν εργαλεία ακόμα.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
