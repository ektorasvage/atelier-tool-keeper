import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import * as XLSX from "xlsx";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { ExportButtons } from "@/components/ExportButtons";
import { Input } from "@/components/ui/input";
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
import { canDeleteStudent, isValidStudentCode, openLoansQuery, studentsQuery } from "@/lib/workshop";

export const Route = createFileRoute("/_authenticated/students")({
  head: () => ({ meta: [
    { title: "Σπουδαστές — Εργαστήριο Προπλασμάτων" },
    { name: "description", content: "Κατάλογος σπουδαστών και στοιχεία επικοινωνίας για τους δανεισμούς εργαλείων του ΕΜΠ." },
    { property: "og:title", content: "Σπουδαστές — Εργαστήριο Προπλασμάτων" },
    { property: "og:description", content: "Καρτέλες σπουδαστών του Εργαστηρίου Προπλασμάτων ΕΜΠ." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  loader: ({ context }) =>
    Promise.all([context.queryClient.ensureQueryData(studentsQuery), context.queryClient.ensureQueryData(openLoansQuery)]),
  component: StudentsPage,
});

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "");

function pickCol(row: Record<string, unknown>, keys: string[]) {
  for (const [k, v] of Object.entries(row)) {
    const nk = norm(k);
    if (keys.some((key) => nk.includes(key))) return String(v ?? "").trim();
  }
  return "";
}

function StudentsPage() {
  const { data: students } = useSuspenseQuery(studentsQuery);
  const { data: loans } = useSuspenseQuery(openLoansQuery);
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const empty = { student_number: "", first_name: "", last_name: "", email: "", phone: "" };
  const [form, setForm] = useState(empty);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const am = form.student_number.trim();
    const first_name = form.first_name.trim();
    const last_name = form.last_name.trim();
    if (am && !isValidStudentCode(am)) { toast.error("Ο ΑΜ πρέπει να είναι ar και 5 νούμερα (π.χ. ar12345)."); return; }
    const { error } = await supabase.from("students").insert({
      full_name: `${last_name} ${first_name}`, first_name, last_name, student_number: am || null,
      email: form.email.trim() || null, phone: form.phone.trim() || null,
    });
    if (error) { toast.error(error.message.includes("duplicate") ? "Υπάρχει ήδη σπουδαστής με αυτόν τον ΑΜ." : error.message); return; }
    toast.success("Ο σπουδαστής προστέθηκε");
    setForm(empty);
    qc.invalidateQueries({ queryKey: ["students"] });
  }

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? students.filter((x) => x.full_name.toLowerCase().includes(s) || (x.email ?? "").toLowerCase().includes(s) || (x.student_number ?? "").includes(s)) : students;
  }, [q, students]);

  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function remove(id: string) {
    setDeleting(true);
    const { data: memberships, error: membershipError } = await supabase.from("thesis_group_members").select("id").eq("student_id", id).limit(1);
    if (membershipError) { toast.error("Δεν ελέγχθηκαν οι ομάδες διπλωματικής."); setDeleting(false); return; }
    if ((memberships ?? []).length > 0) {
      toast.error("Ο σπουδαστής ανήκει σε ομάδα διπλωματικής. Διαγράψτε πρώτα την ομάδα από την καρτέλα «Διπλωματικές».");
      setDeleting(false); setConfirmId(null); return;
    }
    const { data: sLoans, error: lErr } = await supabase.from("loans").select("returned_at").eq("student_id", id);
    if (lErr) { toast.error("Δεν διαβάστηκε το ιστορικό δανεισμών."); setDeleting(false); return; }
    if (!canDeleteStudent(sLoans ?? [])) {
      toast.error("Ο σπουδαστής έχει εργαλεία που δεν έχουν επιστραφεί.");
      setDeleting(false); setConfirmId(null); return;
    }
    if ((sLoans ?? []).length > 0) {
      const { error: delLoansErr } = await supabase.from("loans").delete().eq("student_id", id);
      if (delLoansErr) { toast.error("Δεν μπορεί να διαγραφεί το ιστορικό δανεισμών."); setDeleting(false); return; }
    }
    const { error } = await supabase.from("students").delete().eq("id", id);
    if (error) { toast.error("Δεν μπορεί να διαγραφεί ο σπουδαστής."); setDeleting(false); return; }
    toast.success("Ο σπουδαστής διαγράφηκε");
    setDeleting(false); setConfirmId(null);
    qc.invalidateQueries();
  }

  async function importFile(file: File) {
    try {
    const wb = XLSX.read(await file.arrayBuffer(), { codepage: 65001 });
    const sheetName = wb.SheetNames[0];
    const sheet = sheetName ? wb.Sheets[sheetName] : undefined;
    if (!sheet) { toast.error("Το αρχείο δεν έχει φύλλα."); return; }
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
    const existing = new Set(students.map((s) => s.student_number).filter(Boolean));
    const toInsert = rows
      .map((r) => {
        let last_name = pickCol(r, ["επωνυμο", "surname", "lastname"]);
        let first_name = pickCol(r, ["ονομα", "firstname"]);
        const whole = pickCol(r, ["ονοματεπωνυμο", "fullname"]);
        if (whole && !last_name && !first_name) {
          const [l = "", ...rest] = whole.split(/\s+/);
          last_name = l; first_name = rest.join(" ");
        }
        return {
          full_name: `${last_name} ${first_name}`.trim(),
          first_name: first_name || null,
          last_name: last_name || null,
          student_number: pickCol(r, ["αμ", "μητρωο", "αριθμος", "studentnumber", "id"]) || null,
          email: pickCol(r, ["email", "mail"]) || null,
          phone: pickCol(r, ["κινητο", "τηλεφωνο", "phone", "mobile"]) || null,
        };
      })
      .filter((r) => r.full_name && !(r.student_number && existing.has(r.student_number)));
    if (toInsert.length === 0) { toast.info("Δεν βρέθηκαν νέοι σπουδαστές στο αρχείο."); return; }
    const { error } = await supabase.from("students").insert(toInsert);
    if (error) { toast.error(error.message); return; }
    toast.success(`Προστέθηκαν ${toInsert.length} σπουδαστές`);
    qc.invalidateQueries({ queryKey: ["students"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Δεν διαβάστηκε το αρχείο.");
    }
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Σπουδαστές</h1>
          <p className="text-sm text-muted-foreground">{students.length} καταχωρημένοι</p>
        </div>
        <div className="flex gap-2">
          <Input placeholder="Αναζήτηση…" value={q} onChange={(e) => setQ(e.target.value)} className="w-56" />
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importFile(f); e.target.value = ""; }} />
          <Button variant="outline" onClick={() => fileRef.current?.click()}>Εισαγωγή Excel</Button>
          <ExportButtons table={() => ({ title: "Σπουδαστές", filename: "spoudastes", headers: ["ΑΜ", "Όνομα", "Επώνυμο", "Mail", "Κινητό τηλέφωνο", "Ενεργοί δανεισμοί"],
            rows: shown.map((s) => [s.student_number, s.first_name, s.last_name ?? s.full_name, s.email, s.phone, loans.filter((l) => l.student_id === s.id).length]) })} />
        </div>
      </div>
      <form onSubmit={add} className="bg-mat mb-4 flex flex-wrap items-end gap-2 rounded-lg border bg-card p-4">
        <Input placeholder="ΑΜ (ar12345)" value={form.student_number} onChange={(e) => setForm({ ...form, student_number: e.target.value })} className="w-32" />
        <Input required placeholder="Όνομα *" value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} className="w-40" />
        <Input required placeholder="Επώνυμο *" value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} className="w-44" />
        <Input type="email" placeholder="Mail" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-52" />
        <Input type="tel" placeholder="Κινητό τηλέφωνο" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-40" />
        <Button type="submit">Προσθήκη</Button>
      </form>
      <p className="mb-4 text-xs text-muted-foreground">
        Το Excel πρέπει να έχει στήλες όπως: ΑΜ, Όνομα, Επώνυμο, Mail, Κινητό. Όσοι υπάρχουν ήδη (ίδιος ΑΜ) παραλείπονται.
      </p>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-muted-foreground">
            <tr><th className="p-3">ΑΜ</th><th className="p-3">Όνομα</th><th className="p-3">Επώνυμο</th><th className="p-3">Mail</th><th className="p-3">Κινητό τηλέφωνο</th><th className="p-3 text-right">Ενεργοί</th><th className="p-3"></th></tr>
          </thead>
          <tbody className="divide-y">
            {shown.map((s) => {
              const open = loans.filter((l) => l.student_id === s.id).length;
              return (
                <tr key={s.id} className="hover:bg-muted/50">
                  <td className="p-3 font-mono">{s.student_number}</td>
                  <td className="p-3"><Link to="/students/$id" params={{ id: s.id }} className="font-medium hover:underline">{s.first_name ?? ""}</Link></td>
                  <td className="p-3"><Link to="/students/$id" params={{ id: s.id }} className="font-medium hover:underline">{s.last_name ?? s.full_name}</Link></td>
                  <td className="p-3">{s.email}</td>
                  <td className="p-3">{s.phone}</td>
                  <td className="p-3 text-right font-mono">{open || ""}</td>
                  <td className="p-3 text-right">
                    <AlertDialog open={confirmId === s.id} onOpenChange={(o) => setConfirmId(o ? s.id : null)}>
                      <AlertDialogTrigger asChild>
                        <Button size="sm" variant="outline" className="text-destructive border-destructive/40 hover:bg-destructive/10" disabled={open > 0}>
                          Διαγραφή
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Διαγραφή «{s.full_name}»;</AlertDialogTitle>
                          <AlertDialogDescription>
                            Η διαγραφή είναι οριστική και θα διαγράψει μαζί το ιστορικό δανεισμών του σπουδαστή.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Ακύρωση</AlertDialogCancel>
                          <AlertDialogAction onClick={() => remove(s.id)} disabled={deleting}>
                            {deleting ? "Διαγραφή…" : "Διαγραφή"}
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </td>
                </tr>
              );
            })}
            {shown.length === 0 && <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">Δεν βρέθηκαν σπουδαστές. Προστίθενται κατά τον πρώτο δανεισμό ή με εισαγωγή Excel.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
