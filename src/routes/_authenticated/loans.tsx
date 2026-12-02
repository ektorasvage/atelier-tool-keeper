import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { ExportButtons } from "@/components/ExportButtons";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  addDays, addLoanItem, availability, fmtDate, isOverdue, isValidStudentCode, MAX_LOAN_ITEMS, openLoansFor, openLoansQuery, remainingAfterReturn, studentsQuery, toolsQuery, type Loan, type Student, type Tool,
} from "@/lib/workshop";


export const Route = createFileRoute("/_authenticated/loans")({
  head: () => ({ meta: [
    { title: "Δανεισμοί — Εργαστήριο Προπλασμάτων" },
    { name: "description", content: "Ενεργοί δανεισμοί, επιστροφές και διαθεσιμότητα εργαλείων του Εργαστηρίου Προπλασμάτων ΕΜΠ." },
    { property: "og:title", content: "Δανεισμοί — Εργαστήριο Προπλασμάτων" },
    { property: "og:description", content: "Διαχείριση δανεισμών και επιστροφών εργαλείων σε σπουδαστές." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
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
  const [sort, setSort] = useState<"due" | "student">("due");
  const shown = filter === "overdue" ? loans.filter((l) => isOverdue(l.due_date)) : loans;
  const overdueCount = loans.filter((l) => isOverdue(l.due_date)).length;

  /** Ομαδοποίηση ανά σπουδαστή, αλφαβητικά με επώνυμο και όνομα. */
  const byStudent = useMemo(() => {
    const groups = new Map<string, typeof shown>();
    for (const l of shown) {
      const arr = groups.get(l.student_id) ?? [];
      arr.push(l);
      groups.set(l.student_id, arr);
    }
    return [...groups.entries()]
      .map(([sid, arr]) => ({ sid, student: arr[0]?.students, loans: arr }))
      .sort((a, b) =>
        (a.student?.last_name ?? a.student?.full_name ?? "").localeCompare(b.student?.last_name ?? b.student?.full_name ?? "", "el") ||
        (a.student?.first_name ?? "").localeCompare(b.student?.first_name ?? "", "el"),
      );
  }, [shown]);

  const ret = useMutation({
    mutationFn: async ({ loan, count }: { loan: Loan; count: number }) => {
      const now = new Date().toISOString();
      const remaining = remainingAfterReturn(loan.quantity, count);
      if (remaining === 0) {
        const { error } = await supabase.from("loans").update({ returned_at: now }).eq("id", loan.id);
        if (error) throw error;
        return;
      }
      // Μερική επιστροφή: μειώνεται ο ενεργός δανεισμός και κρατιέται ιστορικό για όσα επιστράφηκαν.
      const { error } = await supabase.from("loans").update({ quantity: remaining }).eq("id", loan.id);
      if (error) throw error;
      const { error: e2 } = await supabase.from("loans").insert({
        student_id: loan.student_id, tool_id: loan.tool_id, quantity: count,
        loaned_at: loan.loaned_at, due_date: loan.due_date, returned_at: now, notes: loan.notes,
      });
      if (e2) throw e2;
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
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant={filter === "all" ? "default" : "outline"} onClick={() => setFilter("all")}>Όλοι</Button>
            <Button size="sm" variant={filter === "overdue" ? "destructive" : "outline"} onClick={() => setFilter("overdue")}>Εκπρόθεσμοι</Button>
            <span className="mx-1 w-px self-stretch bg-border" />
            <Button size="sm" variant={sort === "due" ? "default" : "outline"} onClick={() => setSort("due")}>Κατά προθεσμία</Button>
            <Button size="sm" variant={sort === "student" ? "default" : "outline"} onClick={() => setSort("student")}>Κατά σπουδαστή</Button>
            <span className="mx-1 w-px self-stretch bg-border" />
            <ExportButtons table={() => ({ title: "Ενεργοί δανεισμοί", filename: "energoi-daneismoi", headers: ["ΑΜ", "Επώνυμο", "Όνομα", "Κινητό", "Εργαλείο", "Ποσότητα", "Από", "Προθεσμία", "Κατάσταση"],
              rows: (sort === "student" ? byStudent.flatMap((g) => g.loans) : shown).map((l) => [l.students?.student_number, l.students?.last_name ?? l.students?.full_name, l.students?.first_name, l.students?.phone, l.tools?.name, l.quantity, fmtDate(l.loaned_at), fmtDate(l.due_date), isOverdue(l.due_date) ? "Εκπρόθεσμο" : "Ενεργό"]) })} />
          </div>
        </div>
        <div className="overflow-hidden rounded-lg border bg-card">
          {shown.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">Δεν υπάρχουν δανεισμοί.</p>}
          {sort === "due" ? (
            <ul className="divide-y">
              {shown.map((l) => (
                <LoanRow key={l.id} l={l} ret={ret} />
              ))}
            </ul>
          ) : (
            <ul className="divide-y">
              {byStudent.map((g) => (
                <li key={g.sid}>
                  <div className="bg-muted/60 px-4 py-2 text-sm">
                    <Link to="/students/$id" params={{ id: g.sid }} className="font-semibold hover:underline">
                      {g.student?.last_name ?? g.student?.full_name} {g.student?.first_name ?? ""}
                    </Link>
                    {g.student?.student_number && <span className="font-mono text-muted-foreground"> · {g.student.student_number}</span>}
                    {g.student?.phone && <span className="text-muted-foreground"> · {g.student.phone}</span>}
                    <span className="ml-2 text-xs text-muted-foreground">({g.loans.length} {g.loans.length === 1 ? "εργαλείο" : "εργαλεία"})</span>
                  </div>
                  <ul className="divide-y">
                    {g.loans.map((l) => (
                      <LoanRow key={l.id} l={l} ret={ret} />
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}

type ReturnArgs = { loan: Loan; count: number };

function LoanRow({ l, ret }: { l: Loan; ret: ReturnType<typeof useMutation<void, Error, ReturnArgs>> }) {
  const late = isOverdue(l.due_date);
  const [count, setCount] = useState(l.quantity);
  return (
    <li className="flex flex-wrap items-center gap-3 p-4">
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
      <AlertDialog onOpenChange={(o) => o && setCount(l.quantity)}>
        <AlertDialogTrigger asChild>
          <Button size="sm" variant="outline" disabled={ret.isPending}>Επιστροφή</Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Επιβεβαίωση επιστροφής</AlertDialogTitle>
            <AlertDialogDescription>
              Επιστροφή <strong>{l.tools?.name}</strong> από τον/την{" "}
              <strong>{l.students?.full_name}</strong> (έχει δανειστεί {l.quantity} {l.quantity === 1 ? "τεμάχιο" : "τεμάχια"}).
            </AlertDialogDescription>
          </AlertDialogHeader>
          {l.quantity >= 2 && (
            <div className="flex items-center gap-2">
              <Label htmlFor={`ret-${l.id}`}>Τεμάχια που επιστρέφονται</Label>
              <Input id={`ret-${l.id}`} type="number" min={1} max={l.quantity} className="w-20" value={count} onChange={(e) => setCount(Number(e.target.value))} />
              <span className="text-sm text-muted-foreground">από {l.quantity}</span>
            </div>
          )}
          {l.quantity >= 2 && count >= 1 && count < l.quantity && (
            <p className="text-sm text-muted-foreground">Θα παραμείνουν δανεισμένα {l.quantity - count}.</p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Ακύρωση</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => ret.mutate({ loan: l, count })}
              disabled={ret.isPending || !Number.isInteger(count) || count < 1 || count > l.quantity}
            >
              Καταχώρηση επιστροφής
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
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
  const [form, setForm] = useState({ first_name: "", last_name: "", student_number: "", email: "", phone: "" });
  const [toolSearch, setToolSearch] = useState("");
  const [items, setItems] = useState<{ toolId: string; qty: number }[]>([]);
  const [due, setDue] = useState(addDays(2));

  /** Ό,τι έχει ήδη στα χέρια του ο σπουδαστής — εμφανίζεται πριν την επιλογή εργαλείου. */
  const studentLoans = useMemo(() => openLoansFor(student?.id, loans), [student, loans]);
  const studentUnits = studentLoans.reduce((s, l) => s + l.quantity, 0);

  const q = search.trim().toLowerCase();

  const amMatch = useMemo(
    () => (q ? students.find((s) => (s.student_number ?? "").toLowerCase() === q) ?? null : null),
    [q, students],
  );
  const matches = useMemo(() => {
    if (!q) return [];
    return students
      .filter((s) => s.full_name.toLowerCase().includes(q) || (s.student_number ?? "").toLowerCase().includes(q))
      .slice(0, 6);
  }, [search, students]);

  /** Ο αριθμός μητρώου ανοίγει απευθείας την καρτέλα δανεισμού του σπουδαστή. */
  function pick(s: Student) {
    setStudent(s);
    setIsNew(false);
    setForm({ first_name: s.first_name ?? "", last_name: s.last_name ?? "", student_number: s.student_number ?? "", email: s.email ?? "", phone: s.phone ?? "" });
    setSearch("");
  }

  function reset() {
    setStudent(null); setIsNew(false); setSearch("");
    setForm({ first_name: "", last_name: "", student_number: "", email: "", phone: "" });
    setToolSearch(""); setItems([]); setDue(addDays(2));
  }

  // Εργαλείο: αναζήτηση με κωδικό ή περιγραφή, ή επιλογή από τη λίστα αποθήκης.
  const tq = toolSearch.trim().toLowerCase();
  const toolMatches = useMemo(() => {
    if (!tq) return [];
    return tools
      .filter((t) => t.name.toLowerCase().includes(tq) || (t.code ?? "").toLowerCase().includes(tq))
      .slice(0, 8);
  }, [tq, tools]);
  const availableTools = useMemo(
    () => tools.filter((t) => availability(t, loans) > 0),
    [tools, loans],
  );

  function pickTool(t: Tool) {
    setItems((prev) => addLoanItem(prev, t.id));
    setToolSearch("");
  }

  const save = useMutation({
    mutationFn: async () => {
      let sid = student?.id;
      const contact = { email: form.email.trim() || null, phone: form.phone.trim() || null };
      if (isNew) {
        const am = form.student_number.trim();
        if (am && !isValidStudentCode(am)) throw new Error("Ο αριθμός μητρώου πρέπει να είναι ar και 5 νούμερα (π.χ. ar12345).");
        const { data, error } = await supabase
          .from("students")
          .insert({ full_name: `${form.last_name.trim()} ${form.first_name.trim()}`, first_name: form.first_name.trim(), last_name: form.last_name.trim(), student_number: am || null, ...contact })
          .select("id").single();
        if (error) throw new Error(error.message.includes("duplicate") ? "Υπάρχει ήδη σπουδαστής με αυτόν τον αριθμό μητρώου" : error.message);
        sid = data.id;
      } else if (student && (contact.email !== student.email || contact.phone !== student.phone)) {
        const { error } = await supabase.from("students").update(contact).eq("id", student.id);
        if (error) throw error;
      }
      if (!sid) throw new Error("Επιλέξτε σπουδαστή");
      const { error } = await supabase.from("loans").insert(items.map((i) => ({ student_id: sid!, tool_id: i.toolId, quantity: i.qty, due_date: due })));
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(items.length > 1 ? `Καταχωρήθηκαν ${items.length} εργαλεία` : "Ο δανεισμός καταχωρήθηκε");
      qc.invalidateQueries();
      reset();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const rows = items.map((item) => {
    const tool = tools.find((t) => t.id === item.toolId);
    const avail = tool ? availability(tool, loans) : 0;
    return { item, tool, avail, over: item.qty > avail };
  });
  const overStock = rows.some((r) => r.over);
  const badQty = items.some((i) => !Number.isInteger(i.qty) || i.qty < 1);
  const hasStudent = isNew ? (form.first_name.trim() && form.last_name.trim()).length > 0 : !!student;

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
                <Input placeholder="Όνομα *" value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} />
                <Input placeholder="Επώνυμο *" value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} />
                <Input placeholder="Αριθμός μητρώου" value={form.student_number} onChange={(e) => setForm({ ...form, student_number: e.target.value })} />
              </>
            )}
            <Input type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            <Input type="tel" placeholder="Κινητό" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            {!isNew && <p className="text-xs text-muted-foreground">Οι αλλαγές στα στοιχεία επικοινωνίας αποθηκεύονται στην καρτέλα του σπουδαστή.</p>}
          </div>
        ) : (
          <div className="relative">
            <Input placeholder="Αριθμός μητρώου ή όνομα…" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus />
            {search && (
              <div className="absolute z-10 mt-1 w-full overflow-hidden rounded-md border bg-popover shadow-md">
                {amMatch && (
                  <button className="block w-full border-b bg-accent px-3 py-2 text-left text-sm font-medium" onClick={() => pick(amMatch)}>
                    {amMatch.full_name} <span className="font-mono text-muted-foreground">· {amMatch.student_number}</span>
                    <span className="block text-xs text-muted-foreground">Ανοίγμα καρτέλας δανεισμού</span>
                  </button>
                )}
                {matches.filter((s) => s.id !== amMatch?.id).map((s) => (
                  <button key={s.id} className="block w-full px-3 py-2 text-left text-sm hover:bg-accent" onClick={() => pick(s)}>
                    {s.full_name} {s.student_number && <span className="font-mono text-muted-foreground">· {s.student_number}</span>}
                  </button>
                ))}
                {!amMatch && matches.length === 0 && (
                  <p className="px-3 py-2 text-sm text-muted-foreground">Δεν βρέθηκε σπουδαστής.</p>
                )}
                <button
                  className="block w-full border-t px-3 py-2 text-left text-sm font-medium text-primary hover:bg-accent"
                  onClick={() => { setIsNew(true); setForm({ first_name: "", last_name: "", student_number: amMatch ? "" : search, email: "", phone: "" }); setSearch(""); }}
                >
                  + Νέος σπουδαστής
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {student && studentLoans.length > 0 && (
        <div className="mt-3 rounded-md border bg-muted/50 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Έχει ήδη δανεισμένα: {studentUnits} {studentUnits === 1 ? "τεμάχιο" : "τεμάχια"} σε {studentLoans.length} {studentLoans.length === 1 ? "εργαλείο" : "εργαλεία"}
          </p>
          <ul className="mt-2 space-y-1.5">
            {studentLoans.map((l) => (
              <li key={l.id} className="flex items-baseline justify-between gap-2 text-sm">
                <span className="min-w-0 truncate">
                  {l.tools?.name} <span className="font-mono text-xs text-muted-foreground">×{l.quantity}</span>
                </span>
                {isOverdue(l.due_date) ? (
                  <Badge variant="destructive" className="shrink-0">Εκπρόθεσμο</Badge>
                ) : (
                  <span className="shrink-0 text-xs text-muted-foreground">έως {fmtDate(l.due_date)}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-4 space-y-1.5">
        <Label htmlFor="tool">Εργαλεία ({items.length}/{MAX_LOAN_ITEMS})</Label>

        {rows.length > 0 && (
          <ul className="space-y-2">
            {rows.map(({ item, tool, avail, over }) => (
              <li key={item.toolId} className="rounded-md border bg-background p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 text-sm font-medium">
                    {tool?.code && <span className="mr-2 font-mono text-muted-foreground">{tool.code}</span>}
                    {tool?.name}
                  </span>
                  <button className="text-xs text-muted-foreground hover:text-destructive" onClick={() => setItems(items.filter((i) => i.toolId !== item.toolId))}>Αφαίρεση</button>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <Label className="text-xs">Ποσότητα</Label>
                  <Input type="number" min={1} max={Math.max(avail, 1)} className="h-8 w-20" value={item.qty}
                    onChange={(e) => setItems(items.map((i) => (i.toolId === item.toolId ? { ...i, qty: Number(e.target.value) } : i)))} />
                  <span className="text-xs text-muted-foreground">διαθέσιμα: <strong className={avail === 0 ? "text-destructive" : "text-success"}>{avail}</strong></span>
                </div>
                {over && <p className="mt-1 text-xs text-destructive">Έχετε υπερβεί τα διαθέσιμα (διαθέσιμα στην αποθήκη: {avail}).</p>}
              </li>
            ))}
          </ul>
        )}

        {items.length < MAX_LOAN_ITEMS ? (
          <div className="relative">
            <Input id="tool" placeholder={items.length ? "Προσθήκη κι άλλου εργαλείου (κωδικός ή περιγραφή)…" : "Κωδικός (π.χ. 12-45) ή περιγραφή…"} value={toolSearch} onChange={(e) => setToolSearch(e.target.value)} />
            {toolSearch && (
              <div className="absolute z-10 mt-1 w-full overflow-hidden rounded-md border bg-popover shadow-md">
                {toolMatches.map((t) => {
                  const a = availability(t, loans);
                  const added = items.some((i) => i.toolId === t.id);
                  return (
                    <button key={t.id} className="block w-full px-3 py-2 text-left text-sm hover:bg-accent disabled:opacity-50" disabled={a <= 0 || added} onClick={() => pickTool(t)}>
                      {t.code && <span className="mr-2 font-mono text-muted-foreground">{t.code}</span>}
                      {t.name} <span className="font-mono text-muted-foreground">({added ? "ήδη στη λίστα" : `${a} διαθέσιμα`})</span>
                    </button>
                  );
                })}
                {toolMatches.length === 0 && <p className="px-3 py-2 text-sm text-muted-foreground">Δεν βρέθηκε εργαλείο.</p>}
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Φτάσατε το όριο των {MAX_LOAN_ITEMS} διαφορετικών εργαλείων.</p>
        )}
        {tools.length > 0 && items.length < MAX_LOAN_ITEMS && (
          <details className="rounded-md border bg-background">
            <summary className="cursor-pointer px-3 py-2 text-sm text-muted-foreground">Λίστα αποθήκης ({availableTools.length} διαθέσιμα εργαλεία)</summary>
            <ul className="max-h-64 overflow-y-auto divide-y">
              {availableTools.filter((t) => !items.some((i) => i.toolId === t.id)).map((t) => (
                <li key={t.id}>
                  <button className="block w-full px-3 py-2 text-left text-sm hover:bg-accent" onClick={() => pickTool(t)}>
                    {t.code && <span className="mr-2 font-mono text-muted-foreground">{t.code}</span>}
                    {t.name} <span className="font-mono text-muted-foreground">({availability(t, loans)} διαθέσιμα)</span>
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
        {tools.length === 0 && <p className="text-xs text-muted-foreground">Προσθέστε πρώτα εργαλεία από τη σελίδα «Εργαλεία».</p>}
      </div>

      <div className="mt-4 space-y-1.5">
        <Label htmlFor="due">Επιστροφή έως</Label>
        <Input id="due" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
      </div>

      <Button
        className="mt-5 w-full"
        disabled={!hasStudent || items.length === 0 || badQty || overStock || !due || save.isPending}
        onClick={() => save.mutate()}
      >
        Καταχώρηση δανεισμού{items.length > 1 ? ` (${items.length} εργαλεία)` : ""}
      </Button>
    </section>
  );
}
