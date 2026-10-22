import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import * as XLSX from "xlsx";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { openLoansQuery, studentsQuery } from "@/lib/workshop";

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

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? students.filter((x) => x.full_name.toLowerCase().includes(s) || (x.student_number ?? "").includes(s)) : students;
  }, [q, students]);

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
        let full_name = pickCol(r, ["ονοματεπωνυμο", "fullname", "name"]);
        if (!full_name) {
          const last = pickCol(r, ["επωνυμο", "surname", "lastname"]);
          const first = pickCol(r, ["ονομα", "firstname"]);
          full_name = `${last} ${first}`.trim();
        }
        return {
          full_name,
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
        </div>
      </div>
      <p className="mb-4 text-xs text-muted-foreground">
        Το Excel πρέπει να έχει στήλες όπως: Ονοματεπώνυμο (ή Επώνυμο / Όνομα), ΑΜ, Email, Κινητό. Όσοι υπάρχουν ήδη (ίδιος ΑΜ) παραλείπονται.
      </p>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-muted-foreground">
            <tr><th className="p-3">Ονοματεπώνυμο</th><th className="p-3">ΑΜ</th><th className="p-3">Email</th><th className="p-3">Κινητό</th><th className="p-3 text-right">Ενεργοί</th></tr>
          </thead>
          <tbody className="divide-y">
            {shown.map((s) => {
              const open = loans.filter((l) => l.student_id === s.id).length;
              return (
                <tr key={s.id} className="hover:bg-muted/50">
                  <td className="p-3"><Link to="/students/$id" params={{ id: s.id }} className="font-medium hover:underline">{s.full_name}</Link></td>
                  <td className="p-3 font-mono">{s.student_number}</td>
                  <td className="p-3">{s.email}</td>
                  <td className="p-3">{s.phone}</td>
                  <td className="p-3 text-right font-mono">{open || ""}</td>
                </tr>
              );
            })}
            {shown.length === 0 && <tr><td colSpan={5} className="p-8 text-center text-muted-foreground">Δεν βρέθηκαν σπουδαστές. Προστίθενται κατά τον πρώτο δανεισμό ή με εισαγωγή Excel.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
