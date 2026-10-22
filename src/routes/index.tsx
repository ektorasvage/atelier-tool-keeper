import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Σύνδεση — Δανεισμός Εργαλείων Εργαστηρίου Προπλασμάτων" },
      { name: "description", content: "Είσοδος προσωπικού στο σύστημα δανεισμού εργαλείων της Σχολής Αρχιτεκτόνων ΕΜΠ." },
      { property: "og:title", content: "Δανεισμός Εργαλείων — Εργαστήριο Προπλασμάτων ΕΜΠ" },
      { property: "og:description", content: "Σύστημα δανεισμού εργαλείων σε σπουδαστές." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Login,
});

function Login() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) navigate({ to: "/loans" });
    });
  }, [navigate]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    if (mode === "in") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      setBusy(false);
      if (error) { toast.error("Λάθος email ή κωδικός"); return; }
      navigate({ to: "/loans" });
    } else {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: `${window.location.origin}/loans` },
      });
      setBusy(false);
      if (error) { toast.error(error.message); return; }
      if (data.session) navigate({ to: "/loans" });
      else toast.success("Ελέγξτε το email σας για επιβεβαίωση του λογαριασμού.");
    }
  }

  return (
    <div className="bg-mat flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-lg border bg-card p-8 shadow-sm">
        <p className="font-mono text-xs uppercase tracking-widest text-primary">ΕΜΠ · Σχολή Αρχιτεκτόνων</p>
        <h1 className="mt-2 text-2xl font-semibold">Εργαστήριο Προπλασμάτων</h1>
        <p className="mt-1 text-sm text-muted-foreground">Δανεισμός εργαλείων</p>
        <form onSubmit={submit} className="mt-6 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pw">Κωδικός</Label>
            <Input id="pw" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <Button type="submit" className="w-full" disabled={busy}>
            {mode === "in" ? "Σύνδεση" : "Δημιουργία λογαριασμού"}
          </Button>
        </form>
        <button
          className="mt-4 w-full text-center text-sm text-muted-foreground hover:text-foreground"
          onClick={() => setMode(mode === "in" ? "up" : "in")}
        >
          {mode === "in" ? "Νέο μέλος προσωπικού; Δημιουργία λογαριασμού" : "Έχετε λογαριασμό; Σύνδεση"}
        </button>
      </div>
    </div>
  );
}
