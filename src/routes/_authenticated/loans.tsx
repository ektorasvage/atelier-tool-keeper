import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  addDays, availability, fmtDate, isOverdue, openLoansQuery, studentsQuery, toolsQuery, type Student,
} from "@/lib/workshop";

export const Route = createFileRoute("/_authenticated/loans")({
  head: () => ({ meta: [{ title: "Δανεισμοί — Εργαστήριο Προπλασμάτων" }] }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(openLoansQuery),
      context.queryClient.ensureQueryData(studentsQuery),
      context.queryClient.ensureQueryData(toolsQuery),
    ]),
  component: LoansPage,
});

function LoansPage() {
  const { data: loans } = useSuspenseQuery(openLoansQuery);
  const qc = useQueryClient();
  const [filter, setFilter] = useState<"all" | "overdue">("all");
  const shown = filter === "overdue" ? loans.filter((l) => isOverdue(l.due_date)) : loans;
  const overdueCount = loans.filter((l) => isOverdue(l.due_date)).length;

  const ret = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("loans").update({ returned_at: new Date().toISOString() }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Καταχωρήθηκε η επιστροφή");
      qc.invalidateQueries({ queryKey: ["loans"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="grid gap-8 lg:grid-cols-[380px_1fr]">
      <NewLoan />
      <section>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-2xl font-semibold">Ενεργοί δανεισμοί</h1>
            <p className="text-sm text-muted-foreground">
              {loans.length} ενεργοί · <span className="text-destructive">{overdueCount} εκπρόθεσμοι</span>
            </p>
          </div>
          <div className="flex gap-1">
            <Button size="sm" variant={filter === "all" ? "default" : "outline"} onClick={() => setFilter("all")}>Όλοι</Button>
            <Button size="sm" variant={filter === "overdue" ? "destructive" : "outline"} onClick={() => setFilter("overdue")}>Εκπρόθεσμοι</Button>
          </div>
        </div>
        <div className="overflow-hidden rounded-lg border bg-card">
          {shown.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">Δεν υπάρχουν δανεισμοί.</p>}
          <ul className="divide-y">
            {shown.map((l) => {
              const late = isOverdue(l.due_date);
              return (
                <li key={l.id} className="flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {l.tools?.name} <span className="font-mono text-sm text-muted-foreground">×{l.quantity}</span>
                    </p>
                    <p className="text-sm text-muted-foreground">
                      <Link to="/students/$id" params={{ id: l.student_id }} className="text-foreground underline-offset-2 hover:underline">
                        {l.students?.full_name}
                      </Link>
                      {l.students?.student_number && <span className="font-mono"> · {l.students.student_number}</span>}
                      {l.students?.phone && <span> · {l.students.phone}</span>}
                    </p>
                  </div>
                  <div className="text-right text-sm">
                    <p className="text-muted-foreground">από {fmtDate(l.loaned_at)}</p>
                    {late ? <Badge variant="destructive">Λήξη {fmtDate(l.due_date)}</Badge> : <p>έως <strong>{fmtDate(l.due_date)}</strong></p>}
                  </div>
                  <Button size="sm" variant="outline" disabled={ret.isPending} onClick={() => ret.mutate(l.id)}>Επιστροφή</Button>
                </li>
              );
            })}
          </ul>
        </div>
      </section>
    </div>
  );
}

function NewLoan() {
  const qc = useQueryClient();
  const { data: students } = useSuspenseQuery(studentsQuery);
  const { data: tools } = useSuspenseQuery(toolsQuery);
  const { data: loans } = useSuspenseQuery(openLoansQuery);

  const [search, setSearch] = useState("");
  const [student, setStudent] = useState<Student | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [form, setForm] = useState({ full_name: "", student_number: "", email: "", phone: "" });
  const [toolId, setToolId] = useState("");
  const [qty, setQty] = useState(1);
  const [due, setDue] = useState(addDays(7));

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return students
      .filter((s) => s.full_name.toLowerCase().includes(q) || (s.student_number ?? "").toLowerCase().includes(q))
      .slice(0, 6);
  }, [search, students]);

  function pick(s: Student) {
    setStudent(s);
    setIsNew(false);
    setForm({ full_name: s.full_name, student_number: s.student_number ?? "", email: s.email ?? "", phone: s.phone ?? "" });
    setSearch("");
  }

  function reset() {
    setStudent(null); setIsNew(false); setSearch("");
    setForm({ full_name: "", student_number: "", email: "", phone: "" });
    setToolId(""); setQty(1); setDue(addDays(7));
  }

  const save = useMutation({
    mutationFn: async () => {
      let sid = student?.id;
      const contact = { email: form.email.trim() || null, phone: form.phone.trim() || null };
      if (isNew) {
        const { data, error } = await supabase
          .from("students")
          .insert({ full_name: form.full_name.trim(), student_number: form.student_number.trim() || null, ...contact })
          .select("id").single();
        if (error) throw new Error(error.message.includes("duplicate") ? "Υπάρχει ήδη σπουδαστής με αυτόν τον αριθμό μητρώου" : error.message);
        sid = data.id;
      } else if (student && (contact.email !== student.email || contact.phone !== student.phone)) {
        const { error } = await supabase.from("students").update(contact).eq("id", student.id);
        if (error) throw error;
      }
      if (!sid) throw new Error("Επιλέξτε σπουδαστή");
      const { error } = await supabase.from("loans").insert({ student_id: sid, tool_id: toolId, quantity: qty, due_date: due });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Ο δανεισμός καταχωρήθηκε");
      qc.invalidateQueries();
      reset();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const selectedTool = tools.find((t) => t.id === toolId);
  const avail = selectedTool ? availability(selectedTool, loans) : 0;
  const hasStudent = isNew ? form.full_name.trim().length > 1 : !!student;

  return (
    <section className="bg-mat h-fit rounded-lg border bg-card p-5">
      <h2 className="text-lg font-semibold">Νέος δανεισμός</h2>

      <div className="mt-4 space-y-1.5">
        <Label>Σπουδαστής</Label>
        {student || isNew ? (
          <div className="space-y-3 rounded-md border bg-background p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">{isNew ? "Νέος σπουδαστής" : student?.full_name}</span>
              <button className="text-xs text-muted-foreground hover:text-foreground" onClick={() => { setStudent(null); setIsNew(false); }}>Αλλαγή</button>
            </div>
            {isNew && (
              <>
                <Input placeholder="Ονοματεπώνυμο *" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
                <Input placeholder="Αριθμός μητρώου" value={form.student_number} onChange={(e) => setForm({ ...form, student_number: e.target.value })} />
              </>
            )}
            <Input type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            <Input type="tel" placeholder="Κινητό" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            {!isNew && <p className="text-xs text-muted-foreground">Οι αλλαγές στα στοιχεία επικοινωνίας αποθηκεύονται στην καρτέλα του σπουδαστή.</p>}
          </div>
        ) : (
          <div className="relative">
            <Input placeholder="Αναζήτηση ονόματος ή ΑΜ…" value={search} onChange={(e) => setSearch(e.target.value)} />
            {search && (
              <div className="absolute z-10 mt-1 w-full overflow-hidden rounded-md border bg-popover shadow-md">
                {matches.map((s) => (
                  <button key={s.id} className="block w-full px-3 py-2 text-left text-sm hover:bg-accent" onClick={() => pick(s)}>
                    {s.full_name} {s.student_number && <span className="font-mono text-muted-foreground">· {s.student_number}</span>}
                  </button>
                ))}
                <button
                  className="block w-full border-t px-3 py-2 text-left text-sm font-medium text-primary hover:bg-accent"
                  onClick={() => { setIsNew(true); setForm({ full_name: search, student_number: "", email: "", phone: "" }); setSearch(""); }}
                >
                  + Νέος σπουδαστής «{search}»
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="mt-4 space-y-1.5">
        <Label htmlFor="tool">Εργαλείο</Label>
        <select
          id="tool"
          className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
          value={toolId}
          onChange={(e) => { setToolId(e.target.value); setQty(1); }}
        >
          <option value="">— Επιλογή —</option>
          {tools.map((t) => {
            const a = availability(t, loans);
            return <option key={t.id} value={t.id} disabled={a <= 0}>{t.name} ({a}/{t.total_quantity} διαθέσιμα)</option>;
          })}
        </select>
        {tools.length === 0 && <p className="text-xs text-muted-foreground">Προσθέστε πρώτα εργαλεία από τη σελίδα «Εργαλεία».</p>}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="qty">Ποσότητα</Label>
          <Input id="qty" type="number" min={1} max={Math.max(avail, 1)} value={qty} onChange={(e) => setQty(Number(e.target.value))} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="due">Επιστροφή έως</Label>
          <Input id="due" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </div>
      </div>

      <Button
        className="mt-5 w-full"
        disabled={!hasStudent || !toolId || qty < 1 || qty > avail || !due || save.isPending}
        onClick={() => save.mutate()}
      >
        Καταχώρηση δανεισμού
      </Button>
    </section>
  );
}
