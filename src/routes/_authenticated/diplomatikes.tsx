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
  addLoanItem,
  fmtDate,
  isOverdue,
  isValidStudentCode,
  MAX_LOAN_ITEMS,
  studentsQuery,
  toolsQuery,
  todayISO,
  type Student,
  type Tool,
} from "@/lib/workshop";
import {
  formatGroupNumber,
  groupStudentSortKey,
  isDigitalMachine,
  membersBySlot,
  productionAppointmentsQuery,
  productionAvailability,
  remainingProductionUnits,
  studentGroupNumbers,
  thesisGroupsQuery,
  validateGroupStudents,
  type ProductionAppointment,
  type ThesisGroup,
} from "@/lib/thesis";

export const Route = createFileRoute("/_authenticated/diplomatikes")({
  head: () => ({
    meta: [
      { title: "Διπλωματικές — Εργαστήριο Προπλασμάτων" },
      { name: "description", content: "Ομάδες διπλωματικών και ραντεβού παραγωγής με ψηφιακές εργαλειομηχανές του Εργαστηρίου Προπλασμάτων ΕΜΠ." },
      { property: "og:title", content: "Διπλωματικές — Εργαστήριο Προπλασμάτων" },
      { property: "og:description", content: "Διαχείριση ομάδων διπλωματικών και χρεώσεων χρόνου παραγωγής." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(thesisGroupsQuery),
      context.queryClient.ensureQueryData(productionAppointmentsQuery),
      context.queryClient.ensureQueryData(studentsQuery),
      context.queryClient.ensureQueryData(toolsQuery),
    ]),
  component: ThesisPage,
});

type AppointmentFilter = "open" | "completed" | "all";
type GroupSort = "production" | "created" | "number" | "students" | "machine";

function ThesisPage() {
  const { data: groups } = useSuspenseQuery(thesisGroupsQuery);
  const { data: appointments } = useSuspenseQuery(productionAppointmentsQuery);
  const qc = useQueryClient();
  const [filter, setFilter] = useState<AppointmentFilter>("open");
  const [sort, setSort] = useState<GroupSort>("production");

  const openCount = appointments.filter((appointment) => appointment.completed_at === null).length;
  const completedCount = appointments.length - openCount;

  const visibleGroups = useMemo(() => {
    const visible = groups
      .map((group) => ({
        group,
        appointments: appointments.filter((appointment) =>
          appointment.group_id === group.id &&
          (filter === "all" || (filter === "open" ? appointment.completed_at === null : appointment.completed_at !== null)),
        ),
      }))
      .filter((entry) => entry.appointments.length > 0);

    return visible.sort((a, b) => {
      if (sort === "number") return a.group.group_number - b.group.group_number;
      if (sort === "students") return groupStudentSortKey(a.group).localeCompare(groupStudentSortKey(b.group), "el");
      if (sort === "machine") {
        return (a.appointments[0]?.tools?.name ?? "").localeCompare(b.appointments[0]?.tools?.name ?? "", "el");
      }
      if (sort === "created") {
        const aCreated = Math.max(...a.appointments.map((appointment) => Date.parse(appointment.created_at)));
        const bCreated = Math.max(...b.appointments.map((appointment) => Date.parse(appointment.created_at)));
        return bCreated - aCreated || a.group.group_number - b.group.group_number;
      }
      const aProduction = Math.min(...a.appointments.map((appointment) => Date.parse(appointment.production_date)));
      const bProduction = Math.min(...b.appointments.map((appointment) => Date.parse(appointment.production_date)));
      return aProduction - bProduction || a.group.group_number - b.group.group_number;
    });
  }, [appointments, filter, groups, sort]);

  const complete = useMutation({
    mutationFn: async ({ appointment, count }: { appointment: ProductionAppointment; count: number }) => {
      const now = new Date().toISOString();
      const remaining = remainingProductionUnits(appointment.quantity, count);
      if (remaining === 0) {
        const { error } = await supabase
          .from("production_appointments")
          .update({ completed_at: now })
          .eq("id", appointment.id);
        if (error) throw error;
        return;
      }
      const { error } = await supabase
        .from("production_appointments")
        .update({ quantity: remaining })
        .eq("id", appointment.id);
      if (error) throw error;
      const { error: historyError } = await supabase.from("production_appointments").insert({
        group_id: appointment.group_id,
        tool_id: appointment.tool_id,
        quantity: count,
        production_date: appointment.production_date,
        created_at: appointment.created_at,
        completed_at: now,
        notes: appointment.notes,
      });
      if (historyError) throw historyError;
    },
    onSuccess: () => {
      toast.success("Καταχωρήθηκε η ολοκλήρωση παραγωγής");
      qc.invalidateQueries({ queryKey: ["production-appointments"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteGroup = useMutation({
    mutationFn: async (groupId: string) => {
      const { error } = await supabase.from("thesis_groups").delete().eq("id", groupId);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Η ομάδα διαγράφηκε. Ο αριθμός της δεν θα δοθεί σε άλλη ομάδα.");
      qc.invalidateQueries({ queryKey: ["thesis-groups"] });
      qc.invalidateQueries({ queryKey: ["production-appointments"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  return (
    <div className="grid gap-8 xl:grid-cols-[430px_1fr]">
      <NewProductionAppointment />
      <section>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold">Χρεώσεις Χρόνου Παραγωγής</h1>
              <ExportButtons table={() => ({ title: "Χρεώσεις Χρόνου Παραγωγής", filename: "diplomatikes", headers: ["Ομάδα", "Σπουδαστές (Επώνυμο Όνομα · ΑΜ)", "Μηχανή", "Κωδικός", "Ποσότητα", "Καταχώρηση", "Ημερομηνία Εκτέλεσης Παραγωγής", "Κατάσταση"],
                rows: visibleGroups.flatMap(({ group, appointments: list }) => list.map((a) => [formatGroupNumber(group.group_number),
                  membersBySlot(group).map((m) => m.students ? `${m.students.last_name ?? m.students.full_name} ${m.students.first_name ?? ""} · ${m.students.student_number ?? ""}`.trim() : "").filter(Boolean).join("; "),
                  a.tools?.name, a.tools?.code, a.quantity, fmtDate(a.created_at), fmtDate(a.production_date), a.completed_at ? `Ολοκληρώθηκε ${fmtDate(a.completed_at)}` : "Ενεργό"])) })} />
            </div>
            <p className="text-sm text-muted-foreground">
              {openCount} ενεργά · {completedCount} ολοκληρωμένα
            </p>
          </div>
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant={filter === "open" ? "default" : "outline"} onClick={() => setFilter("open")}>Ενεργά</Button>
            <Button size="sm" variant={filter === "completed" ? "default" : "outline"} onClick={() => setFilter("completed")}>Ολοκληρωμένα</Button>
            <Button size="sm" variant={filter === "all" ? "default" : "outline"} onClick={() => setFilter("all")}>Όλα</Button>
          </div>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-1">
          <span className="mr-1 text-xs text-muted-foreground">Ταξινόμηση:</span>
          <Button size="sm" variant={sort === "production" ? "secondary" : "ghost"} onClick={() => setSort("production")}>Ημ. παραγωγής</Button>
          <Button size="sm" variant={sort === "created" ? "secondary" : "ghost"} onClick={() => setSort("created")}>Ημ. καταχώρησης</Button>
          <Button size="sm" variant={sort === "number" ? "secondary" : "ghost"} onClick={() => setSort("number")}>Αρ. ομάδας</Button>
          <Button size="sm" variant={sort === "students" ? "secondary" : "ghost"} onClick={() => setSort("students")}>Επώνυμα</Button>
          <Button size="sm" variant={sort === "machine" ? "secondary" : "ghost"} onClick={() => setSort("machine")}>Μηχάνη</Button>
        </div>

        <div className="space-y-4">
          {visibleGroups.length === 0 && (
            <p className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">
              Δεν υπάρχουν ραντεβού παραγωγής σε αυτή την προβολή.
            </p>
          )}
          {visibleGroups.map(({ group, appointments: groupAppointments }) => (
            <article key={group.id} className="overflow-hidden rounded-lg border bg-card">
              <div className="flex flex-wrap items-start justify-between gap-3 bg-muted/60 px-4 py-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-mono text-base font-semibold">Ομάδα {formatGroupNumber(group.group_number)}</h2>
                    <span className="text-xs text-muted-foreground">Καταχωρήθηκε {fmtDate(group.created_at)}</span>
                  </div>
                  <ul className="mt-2 space-y-1">
                    {membersBySlot(group).map((member) => {
                      const student = member.students;
                      if (!student) return null;
                      const otherGroups = studentGroupNumbers(groups, student.id, group.id);
                      return (
                        <li key={member.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                          <Link to="/students/$id" params={{ id: student.id }} className="font-medium hover:underline">
                            {student.last_name ?? student.full_name} {student.first_name ?? ""}
                          </Link>
                          {student.student_number && <span className="font-mono text-muted-foreground">{student.student_number}</span>}
                          <GroupBadges numbers={otherGroups} />
                        </li>
                      );
                    })}
                  </ul>
                </div>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button size="sm" variant="ghost" className="text-destructive" disabled={deleteGroup.isPending}>Διαγραφή ομάδας</Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Διαγραφή ομάδας {formatGroupNumber(group.group_number)};</AlertDialogTitle>
                      <AlertDialogDescription>
                        Θα διαγραφούν οριστικά η ομάδα, η σύνθεσή της και όλα τα ραντεβού παραγωγής της. Ο αριθμός {formatGroupNumber(group.group_number)} δεν θα χρησιμοποιηθεί ξανά.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Ακύρωση</AlertDialogCancel>
                      <AlertDialogAction onClick={() => deleteGroup.mutate(group.id)} disabled={deleteGroup.isPending}>
                        Οριστική διαγραφή
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
              <ul className="divide-y">
                {groupAppointments.map((appointment) => (
                  <ProductionRow key={appointment.id} appointment={appointment} group={group} complete={complete} />
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

type CompleteMutation = ReturnType<typeof useMutation<void, Error, { appointment: ProductionAppointment; count: number }>>;

function ProductionRow({ appointment, group, complete }: { appointment: ProductionAppointment; group: ThesisGroup; complete: CompleteMutation }) {
  const [count, setCount] = useState(appointment.quantity);
  const isComplete = appointment.completed_at !== null;
  const late = !isComplete && isOverdue(appointment.production_date);

  return (
    <li className="flex flex-wrap items-center gap-3 p-4">
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          {appointment.tools?.code && <span className="mr-2 font-mono text-sm text-muted-foreground">{appointment.tools.code}</span>}
          {appointment.tools?.name} <span className="font-mono text-sm text-muted-foreground">×{appointment.quantity}</span>
        </p>
        <p className="text-sm text-muted-foreground">Ομάδα {formatGroupNumber(group.group_number)} · Καταχώρηση {fmtDate(appointment.created_at)}</p>
      </div>
      <div className="text-right text-sm">
        <p className="text-muted-foreground">Ημερομηνία Εκτέλεσης Παραγωγής</p>
        {late ? <Badge variant="destructive">Εκπρόθεσμο · {fmtDate(appointment.production_date)}</Badge> : <p><strong>{fmtDate(appointment.production_date)}</strong></p>}
        {isComplete && <Badge variant="secondary">Ολοκληρώθηκε {fmtDate(appointment.completed_at!)}</Badge>}
      </div>
      {!isComplete && (
        <AlertDialog onOpenChange={(open) => open && setCount(appointment.quantity)}>
          <AlertDialogTrigger asChild>
            <Button size="sm" variant="outline" disabled={complete.isPending}>Ολοκλήρωση</Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Επιβεβαίωση ολοκλήρωσης παραγωγής</AlertDialogTitle>
              <AlertDialogDescription>
                Ολοκλήρωση <strong>{appointment.tools?.name}</strong> για την <strong>ομάδα {formatGroupNumber(group.group_number)}</strong> (έχουν δεσμευτεί {appointment.quantity} μηχανές).
              </AlertDialogDescription>
            </AlertDialogHeader>
            {appointment.quantity >= 2 && (
              <div className="flex items-center gap-2">
                <Label htmlFor={`complete-${appointment.id}`}>Μηχανές που ολοκληρώνονται</Label>
                <Input
                  id={`complete-${appointment.id}`}
                  type="number"
                  min={1}
                  max={appointment.quantity}
                  className="w-20"
                  value={count}
                  onChange={(event) => setCount(Number(event.target.value))}
                />
                <span className="text-sm text-muted-foreground">από {appointment.quantity}</span>
              </div>
            )}
            {appointment.quantity >= 2 && count >= 1 && count < appointment.quantity && (
              <p className="text-sm text-muted-foreground">Θα παραμείνουν ενεργές {appointment.quantity - count}.</p>
            )}
            <AlertDialogFooter>
              <AlertDialogCancel>Ακύρωση</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => complete.mutate({ appointment, count })}
                disabled={complete.isPending || !Number.isInteger(count) || count < 1 || count > appointment.quantity}
              >
                Καταχώρηση ολοκλήρωσης
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </li>
  );
}

function GroupBadges({ numbers }: { numbers: number[] }) {
  if (numbers.length === 0) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {numbers.map((number) => (
        <Badge key={number} variant="outline" className="font-mono text-[10px]">Ομάδα {formatGroupNumber(number)}</Badge>
      ))}
    </span>
  );
}

type StudentForm = { first_name: string; last_name: string; student_number: string; email: string; phone: string };
type StudentSlot = { search: string; student: Student | null; isNew: boolean; form: StudentForm };

const emptyStudentForm = (): StudentForm => ({ first_name: "", last_name: "", student_number: "", email: "", phone: "" });
const emptyStudentSlot = (): StudentSlot => ({ search: "", student: null, isNew: false, form: emptyStudentForm() });

function StudentSlotPicker({
  number,
  value,
  students,
  groups,
  excludedIds,
  onChange,
}: {
  number: number;
  value: StudentSlot;
  students: Student[];
  groups: ThesisGroup[];
  excludedIds: string[];
  onChange: (value: StudentSlot) => void;
}) {
  const query = value.search.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!query) return [];
    return students
      .filter((student) =>
        !excludedIds.includes(student.id) &&
        (student.full_name.toLowerCase().includes(query) || (student.student_number ?? "").toLowerCase().includes(query)),
      )
      .slice(0, 6);
  }, [excludedIds, query, students]);

  function pick(student: Student) {
    onChange({ search: "", student, isNew: false, form: emptyStudentForm() });
  }

  return (
    <div className="space-y-1.5">
      <Label>Σπουδαστής {number}{number > 1 && <span className="font-normal text-muted-foreground"> (προαιρετικός)</span>}</Label>
      {value.student || value.isNew ? (
        <div className="space-y-2 rounded-md border bg-background p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-medium">{value.isNew ? "Νέος σπουδαστής" : `${value.student?.last_name ?? value.student?.full_name} ${value.student?.first_name ?? ""}`}</p>
              {value.student?.student_number && <p className="font-mono text-xs text-muted-foreground">{value.student.student_number}</p>}
              {value.student && <GroupBadges numbers={studentGroupNumbers(groups, value.student.id)} />}
            </div>
            <button type="button" className="shrink-0 text-xs text-muted-foreground hover:text-foreground" onClick={() => onChange(emptyStudentSlot())}>Αλλαγή</button>
          </div>
          {value.isNew ? (
            <>
              <Input
                placeholder="Όνομα *"
                aria-label={`Όνομα σπουδαστή ${number}`}
                value={value.form.first_name}
                onChange={(event) => onChange({ ...value, form: { ...value.form, first_name: event.target.value } })}
              />
              <Input
                placeholder="Επώνυμο *"
                aria-label={`Επώνυμο σπουδαστή ${number}`}
                value={value.form.last_name}
                onChange={(event) => onChange({ ...value, form: { ...value.form, last_name: event.target.value } })}
              />
              <Input
                placeholder="ΑΜ (ar12345)"
                aria-label={`ΑΜ σπουδαστή ${number}`}
                value={value.form.student_number}
                onChange={(event) => onChange({ ...value, form: { ...value.form, student_number: event.target.value } })}
              />
              <Input
                type="email"
                placeholder="Mail"
                aria-label={`Mail σπουδαστή ${number}`}
                value={value.form.email}
                onChange={(event) => onChange({ ...value, form: { ...value.form, email: event.target.value } })}
              />
              <Input
                type="tel"
                placeholder="Κινητό τηλέφωνο"
                aria-label={`Κινητό σπουδαστή ${number}`}
                value={value.form.phone}
                onChange={(event) => onChange({ ...value, form: { ...value.form, phone: event.target.value } })}
              />
            </>
          ) : (
            <p className="text-xs text-muted-foreground">{[value.student?.email, value.student?.phone].filter(Boolean).join(" · ") || "Δεν έχουν καταχωρηθεί στοιχεία επικοινωνίας."}</p>
          )}
        </div>
      ) : (
        <div className="relative">
          <Input
            placeholder="Αριθμός μητρώου ή όνομα…"
            aria-label={`Αναζήτηση σπουδαστή ${number}`}
            value={value.search}
            onChange={(event) => onChange({ ...value, search: event.target.value })}
          />
          {value.search && (
            <div className="absolute z-20 mt-1 max-h-80 w-full overflow-y-auto rounded-md border bg-popover shadow-md">
              {matches.map((student) => (
                <button key={student.id} type="button" className="block w-full border-b px-3 py-2 text-left text-sm last:border-b-0 hover:bg-accent" onClick={() => pick(student)}>
                  <span className="font-medium">{student.last_name ?? student.full_name} {student.first_name ?? ""}</span>{" "}
                  {student.student_number && <span className="font-mono text-muted-foreground">· {student.student_number}</span>}
                  <GroupBadges numbers={studentGroupNumbers(groups, student.id)} />
                </button>
              ))}
              {matches.length === 0 && <p className="px-3 py-2 text-sm text-muted-foreground">Δεν βρέθηκε διαθέσιμος σπουδαστής.</p>}
              <button
                type="button"
                className="block w-full border-t px-3 py-2 text-left text-sm font-medium text-primary hover:bg-accent"
                onClick={() => onChange({ search: "", student: null, isNew: true, form: emptyStudentForm() })}
              >
                + Νέος σπουδαστής
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function NewProductionAppointment() {
  const qc = useQueryClient();
  const { data: students } = useSuspenseQuery(studentsQuery);
  const { data: tools } = useSuspenseQuery(toolsQuery);
  const { data: groups } = useSuspenseQuery(thesisGroupsQuery);
  const { data: appointments } = useSuspenseQuery(productionAppointmentsQuery);

  const [slots, setSlots] = useState<StudentSlot[]>(() => Array.from({ length: 3 }, emptyStudentSlot));
  const [toolSearch, setToolSearch] = useState("");
  const [items, setItems] = useState<{ toolId: string; qty: number }[]>([]);
  const [productionDate, setProductionDate] = useState(todayISO());

  const digitalTools = useMemo(() => tools.filter(isDigitalMachine), [tools]);
  const query = toolSearch.trim().toLowerCase();
  const toolMatches = useMemo(() => {
    if (!query) return [];
    return digitalTools
      .filter((tool) => tool.name.toLowerCase().includes(query) || (tool.code ?? "").toLowerCase().includes(query))
      .slice(0, 8);
  }, [digitalTools, query]);
  const availableTools = useMemo(
    () => digitalTools.filter((tool) => productionAvailability(tool, appointments) > 0),
    [appointments, digitalTools],
  );

  function updateSlot(index: number, value: StudentSlot) {
    setSlots((current) => current.map((slot, slotIndex) => slotIndex === index ? value : slot));
  }

  function reset() {
    setSlots(Array.from({ length: 3 }, emptyStudentSlot));
    setToolSearch("");
    setItems([]);
    setProductionDate(todayISO());
  }

  function pickTool(tool: Tool) {
    setItems((current) => addLoanItem(current, tool.id));
    setToolSearch("");
  }

  const save = useMutation({
    mutationFn: async () => {
      const resolvedIds: (string | null)[] = [];
      for (const slot of slots) {
        if (slot.student) {
          resolvedIds.push(slot.student.id);
          continue;
        }
        if (!slot.isNew) {
          resolvedIds.push(null);
          continue;
        }
        const firstName = slot.form.first_name.trim();
        const lastName = slot.form.last_name.trim();
        const studentNumber = slot.form.student_number.trim();
        if (!firstName || !lastName) throw new Error("Συμπληρώστε όνομα και επώνυμο για κάθε νέο σπουδαστή.");
        if (studentNumber && !isValidStudentCode(studentNumber)) {
          throw new Error("Ο αριθμός μητρώου πρέπει να είναι ar και 5 νούμερα (π.χ. ar12345).");
        }
        const { data, error } = await supabase.from("students").insert({
          full_name: `${lastName} ${firstName}`,
          first_name: firstName,
          last_name: lastName,
          student_number: studentNumber || null,
          email: slot.form.email.trim() || null,
          phone: slot.form.phone.trim() || null,
        }).select("id").single();
        if (error) throw new Error(error.message.includes("duplicate") ? "Υπάρχει ήδη σπουδαστής με αυτόν τον αριθμό μητρώου." : error.message);
        resolvedIds.push(data.id);
      }

      validateGroupStudents(resolvedIds);
      if (!resolvedIds[0]) throw new Error("Επιλέξτε πρώτα τον Σπουδαστή 1.");
      if (items.length === 0) throw new Error("Προσθέστε τουλάχιστον ένα ραντεβού παραγωγής.");

      let groupId: string | null = null;
      try {
        const { data: group, error: groupError } = await supabase
          .from("thesis_groups")
          .insert({})
          .select("id, group_number")
          .single();
        if (groupError) throw groupError;
        groupId = group.id;

        const members = resolvedIds.flatMap((studentId, index) => studentId && groupId ? [{ group_id: groupId, student_id: studentId, slot: index + 1 }] : []);
        const { error: membersError } = await supabase.from("thesis_group_members").insert(members);
        if (membersError) throw membersError;

        const { error: appointmentsError } = await supabase.from("production_appointments").insert(
          items.map((item) => ({
            group_id: groupId!,
            tool_id: item.toolId,
            quantity: item.qty,
            production_date: productionDate,
          })),
        );
        if (appointmentsError) throw appointmentsError;
        return group;
      } catch (error) {
        if (groupId) await supabase.from("thesis_groups").delete().eq("id", groupId);
        throw error;
      }
    },
    onSuccess: (group) => {
      toast.success(`Καταχωρήθηκε η ομάδα ${formatGroupNumber(group.group_number)} και τα ραντεβού παραγωγής της.`);
      qc.invalidateQueries();
      reset();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const rows = items.map((item) => {
    const tool = digitalTools.find((candidate) => candidate.id === item.toolId);
    const available = tool ? productionAvailability(tool, appointments) : 0;
    return { item, tool, available, over: item.qty > available };
  });
  const selectedIds = slots.map((slot) => slot.student?.id).filter((id): id is string => !!id);
  const duplicateStudents = new Set(selectedIds).size !== selectedIds.length;
  const validSlot = (slot: StudentSlot) => !!slot.student || (slot.isNew && !!slot.form.first_name.trim() && !!slot.form.last_name.trim());
  const hasFirstStudent = slots[0] ? validSlot(slots[0]) : false;
  const invalidChosenSlot = slots.some((slot) => (slot.student || slot.isNew) && !validSlot(slot));
  const overStock = rows.some((row) => row.over);
  const badQuantity = items.some((item) => !Number.isInteger(item.qty) || item.qty < 1);

  return (
    <section className="bg-mat h-fit rounded-lg border bg-card p-5">
      <h2 className="text-lg font-semibold">Ομάδα Διπλωματικής | Παραγωγή με Ψηφιακές Εργαλειομηχανές</h2>
      <p className="mt-1 text-xs text-muted-foreground">Ο αύξων αριθμός ομάδας δίνεται αυτόματα και δεν επαναχρησιμοποιείται.</p>

      <div className="mt-4 space-y-3">
        {slots.map((slot, index) => (
          <StudentSlotPicker
            key={index}
            number={index + 1}
            value={slot}
            students={students}
            groups={groups}
            excludedIds={selectedIds.filter((id) => id !== slot.student?.id)}
            onChange={(value) => updateSlot(index, value)}
          />
        ))}
      </div>
      {duplicateStudents && <p className="mt-2 text-xs text-destructive">Ο ίδιος σπουδαστής δεν μπορεί να εμφανίζεται δύο φορές στην ομάδα.</p>}

      <div className="mt-5 space-y-1.5">
        <Label htmlFor="production-tool">Ραντεβού Παραγωγής</Label>
        {rows.length > 0 && (
          <ul className="space-y-2">
            {rows.map(({ item, tool, available, over }) => (
              <li key={item.toolId} className="rounded-md border bg-background p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 text-sm font-medium">
                    {tool?.code && <span className="mr-2 font-mono text-muted-foreground">{tool.code}</span>}
                    {tool?.name}
                  </span>
                  <button type="button" className="text-xs text-muted-foreground hover:text-destructive" onClick={() => setItems(items.filter((candidate) => candidate.toolId !== item.toolId))}>Αφαίρεση</button>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <Label className="text-xs">Μηχανές</Label>
                  <Input
                    type="number"
                    min={1}
                    max={Math.max(available, 1)}
                    className="h-8 w-20"
                    value={item.qty}
                    onChange={(event) => setItems(items.map((candidate) => candidate.toolId === item.toolId ? { ...candidate, qty: Number(event.target.value) } : candidate))}
                  />
                  <span className="text-xs text-muted-foreground">διαθέσιμες: <strong className={available === 0 ? "text-destructive" : "text-success"}>{available}</strong></span>
                </div>
                {over && <p className="mt-1 text-xs text-destructive">Έχετε υπερβεί τις διαθέσιμες μηχανές (διαθέσιμες: {available}).</p>}
              </li>
            ))}
          </ul>
        )}

        {items.length < MAX_LOAN_ITEMS ? (
          <div className="relative">
            <Input
              id="production-tool"
              placeholder={items.length ? "Προσθήκη άλλης εργαλειομηχανής…" : "Κωδικός (π.χ. T150) ή περιγραφή…"}
              value={toolSearch}
              onChange={(event) => setToolSearch(event.target.value)}
            />
            {toolSearch && (
              <div className="absolute z-10 mt-1 w-full overflow-hidden rounded-md border bg-popover shadow-md">
                {toolMatches.map((tool) => {
                  const available = productionAvailability(tool, appointments);
                  const added = items.some((item) => item.toolId === tool.id);
                  return (
                    <button key={tool.id} type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-accent disabled:opacity-50" disabled={available <= 0 || added} onClick={() => pickTool(tool)}>
                      {tool.code && <span className="mr-2 font-mono text-muted-foreground">{tool.code}</span>}
                      {tool.name} <span className="font-mono text-muted-foreground">({added ? "ήδη στη λίστα" : `${available} διαθέσιμες`})</span>
                    </button>
                  );
                })}
                {toolMatches.length === 0 && <p className="px-3 py-2 text-sm text-muted-foreground">Δεν βρέθηκε ψηφιακή εργαλειομηχανή.</p>}
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Μπορείτε να καταχωρήσετε έως {MAX_LOAN_ITEMS} διαφορετικές εργαλειομηχανές κάθε φορά.</p>
        )}

        {digitalTools.length > 0 && items.length < MAX_LOAN_ITEMS && (
          <details className="rounded-md border bg-background">
            <summary className="cursor-pointer px-3 py-2 text-sm text-muted-foreground">Λίστα ψηφιακών εργαλειομηχανών ({availableTools.length} διαθέσιμες)</summary>
            <ul className="max-h-64 divide-y overflow-y-auto">
              {availableTools.filter((tool) => !items.some((item) => item.toolId === tool.id)).map((tool) => (
                <li key={tool.id}>
                  <button type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-accent" onClick={() => pickTool(tool)}>
                    {tool.code && <span className="mr-2 font-mono text-muted-foreground">{tool.code}</span>}
                    {tool.name} <span className="font-mono text-muted-foreground">({productionAvailability(tool, appointments)} διαθέσιμες)</span>
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
        {digitalTools.length === 0 && (
          <p className="text-xs text-muted-foreground">Προσθέστε πρώτα μηχανές στην καρτέλα «Εργαλεία» με κωδικό που ξεκινά από κεφαλαίο γράμμα, π.χ. T150.</p>
        )}
      </div>

      <div className="mt-4 space-y-1.5">
        <Label htmlFor="production-date">Ημερομηνία Εκτέλεσης Παραγωγής</Label>
        <Input id="production-date" type="date" value={productionDate} onChange={(event) => setProductionDate(event.target.value)} />
        <p className="text-xs text-muted-foreground">Προεπιλεγμένη είναι η σημερινή ημέρα. Μπορείτε να την αλλάξετε.</p>
      </div>

      <Button
        className="mt-5 w-full"
        disabled={!hasFirstStudent || invalidChosenSlot || duplicateStudents || items.length === 0 || badQuantity || overStock || !productionDate || save.isPending}
        onClick={() => save.mutate()}
      >
        Καταχώρηση Ραντεβού Παραγωγής
      </Button>
    </section>
  );
}
