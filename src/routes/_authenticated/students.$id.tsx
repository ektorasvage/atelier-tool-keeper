import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { ExportButtons } from "@/components/ExportButtons";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import { canDeleteStudent, fmtDate, isOverdue, isValidStudentCode, studentLoansQuery, studentsQuery } from "@/lib/workshop";

export const Route = createFileRoute("/_authenticated/students/$id")({
  head: () => ({ meta: [
    { title: "Καρτέλα σπουδαστή — Εργαστήριο Προπλασμάτων" },
    { name: "description", content: "Στοιχεία επικοινωνίας και ιστορικό δανεισμών σπουδαστή στο Εργαστήριο Προπλασμάτων ΕΜΠ." },
    { property: "og:title", content: "Καρτέλα σπουδαστή — Εργαστήριο Προπλασμάτων" },
    { property: "og:description", content: "Αναλυτικό ιστορικό δανεισμών και επιστροφών ανά σπουδαστή." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  loader: ({ context, params }) =>
    Promise.all([context.queryClient.ensureQueryData(studentsQuery), context.queryClient.ensureQueryData(studentLoansQuery(params.id))]),
  component: StudentPage,
});

function StudentPage() {
  const { id } = Route.useParams();
  const { data: students } = useSuspenseQuery(studentsQuery);
  const { data: loans } = useSuspenseQuery(studentLoansQuery(id));
  const qc = useQueryClient();
  const navigate = useNavigate();
  const s = students.find((x) => x.id === id);
  const [form, setForm] = useState({
    first_name: s?.first_name ?? "", last_name: s?.last_name ?? "", student_number: s?.student_number ?? "",
    email: s?.email ?? "", phone: s?.phone ?? "", notes: s?.notes ?? "",
  });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (!s) return <p>Ο σπουδαστής δεν βρέθηκε. <Link to="/students" className="underline">Πίσω</Link></p>;

  const deletable = canDeleteStudent(loans);
  const historyCount = loans.length;

  async function save() {
    if (!form.first_name.trim() || !form.last_name.trim()) { toast.error("Συμπληρώστε όνομα και επώνυμο."); return; }
    const am = form.student_number.trim();
    if (am && am !== (s?.student_number ?? "") && !isValidStudentCode(am)) { toast.error("Ο αριθμός μητρώου πρέπει να είναι ar και 5 νούμερα (π.χ. ar12345)."); return; }
    const { error } = await supabase.from("students").update({
      first_name: form.first_name.trim(), last_name: form.last_name.trim(), student_number: form.student_number.trim() || null,
      email: form.email.trim() || null, phone: form.phone.trim() || null, notes: form.notes.trim() || null,
    }).eq("id", id);
    if (error) { toast.error(error.message.includes("duplicate") ? "Υπάρχει ήδη σπουδαστής με αυτόν τον ΑΜ." : error.message); return; }
    toast.success("Αποθηκεύτηκε");
    qc.invalidateQueries();
  }

  async function markReturned(loanId: string) {
    const { error } = await supabase.from("loans").update({ returned_at: new Date().toISOString() }).eq("id", loanId);
    if (error) { toast.error(error.message); return; }
    qc.invalidateQueries({ queryKey: ["loans"] });
  }

  async function remove() {
    if (!deletable) { toast.error("Ο σπουδαστής έχει εργαλεία που δεν έχουν επιστραφεί."); return; }
    setDeleting(true);
    const { data: memberships, error: membershipError } = await supabase.from("thesis_group_members").select("id").eq("student_id", id).limit(1);
    if (membershipError) { toast.error("Δεν ελέγχθηκαν οι ομάδες διπλωματικής."); setDeleting(false); return; }
    if ((memberships ?? []).length > 0) {
      toast.error("Ο σπουδαστής ανήκει σε ομάδα διπλωματικής. Διαγράψτε πρώτα την ομάδα από την καρτέλα «Διπλωματικές».");
      setDeleting(false); setConfirmOpen(false); return;
    }
    if (historyCount > 0) {
      const { error: loanErr } = await supabase.from("loans").delete().eq("student_id", id);
      if (loanErr) { toast.error("Δεν μπορεί να διαγραφεί το ιστορικό δανεισμών."); setDeleting(false); return; }
    }
    const { error } = await supabase.from("students").delete().eq("id", id);
    if (error) { toast.error("Δεν μπορεί να διαγραφεί ο σπουδαστής."); setDeleting(false); return; }
    toast.success("Ο σπουδαστής διαγράφηκε");
    qc.invalidateQueries();
    await navigate({ to: "/students" });
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[340px_1fr]">
      <section className="h-fit rounded-lg border bg-card p-5">
        <Link to="/students" className="text-xs text-muted-foreground hover:text-foreground">← Σπουδαστές</Link>
        <h1 className="mt-2 text-xl font-semibold">{s.full_name}</h1>
        <div className="mt-4 space-y-3">
          {([["student_number", "ΑΜ"], ["first_name", "Όνομα"], ["last_name", "Επώνυμο"], ["email", "Mail"], ["phone", "Κινητό τηλέφωνο"]] as const).map(([k, label]) => (
            <div key={k} className="space-y-1">
              <Label>{label}</Label>
              <Input value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
            </div>
          ))}
          <div className="space-y-1">
            <Label>Σημειώσεις</Label>
            <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
          <Button className="w-full" onClick={save}>Αποθήκευση</Button>
        </div>

        <div className="mt-5 border-t pt-4">
          <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
            <AlertDialogTrigger asChild>
              <Button variant="outline" className="w-full text-destructive border-destructive/40 hover:bg-destructive/10" disabled={!deletable}>
                Διαγραφή σπουδαστή
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Διαγραφή «{s.full_name}»;</AlertDialogTitle>
                <AlertDialogDescription>
                  {historyCount > 0
                    ? `Η διαγραφή είναι οριστική και θα διαγράψει μαζί τα ${historyCount} δανεισμό(-ους) του από το ιστορικό.`
                    : "Η διαγραφή είναι οριστική."}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Ακύρωση</AlertDialogCancel>
                <AlertDialogAction onClick={remove} disabled={deleting}>
                  {deleting ? "Διαγραφή…" : "Διαγραφή"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          {!deletable && (
            <p className="mt-2 text-xs text-muted-foreground">
              Δεν μπορεί να διαγραφεί όσο έχει εργαλεία που δεν έχουν επιστραφεί.
            </p>
          )}
        </div>
      </section>
      <section>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Ιστορικό δανεισμών ({loans.length})</h2>
          <ExportButtons table={() => ({ title: `Ιστορικό δανεισμών · ${s.full_name}${s.student_number ? ` (${s.student_number})` : ""}`, filename: `istoriko-${s.student_number ?? "spoudasti"}`,
            headers: ["Εργαλείο", "Ποσότητα", "Από", "Προθεσμία", "Επιστροφή", "Κατάσταση"],
            rows: loans.map((l) => [l.tools?.name, l.quantity, fmtDate(l.loaned_at), fmtDate(l.due_date), l.returned_at ? fmtDate(l.returned_at) : "", l.returned_at ? "Επεστράφη" : isOverdue(l.due_date) ? "Εκπρόθεσμο" : "Ενεργό"]) })} />
        </div>
        <div className="overflow-hidden rounded-lg border bg-card">
          <ul className="divide-y">
            {loans.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-3 p-4 text-sm">
                <div className="flex-1">
                  <p className="font-medium">{l.tools?.name} <span className="font-mono text-muted-foreground">×{l.quantity}</span></p>
                  <p className="text-muted-foreground">{fmtDate(l.loaned_at)} → προθεσμία {fmtDate(l.due_date)}</p>
                </div>
                {l.returned_at ? (
                  <Badge variant="secondary">Επεστράφη {fmtDate(l.returned_at)}</Badge>
                ) : (
                  <>
                    {isOverdue(l.due_date) ? <Badge variant="destructive">Εκπρόθεσμο</Badge> : <Badge>Ενεργό</Badge>}
                    <Button size="sm" variant="outline" onClick={() => markReturned(l.id)}>Επιστροφή</Button>
                  </>
                )}
              </li>
            ))}
            {loans.length === 0 && <li className="p-8 text-center text-muted-foreground">Κανένας δανεισμός.</li>}
          </ul>
        </div>
      </section>
    </div>
  );
}