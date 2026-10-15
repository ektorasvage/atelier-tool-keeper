ALTER TABLE public.tools ADD COLUMN code text;
CREATE UNIQUE INDEX tools_code_key ON public.tools (code) WHERE code IS NOT NULL;

CREATE TABLE public.reminder_log (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.loans(id) on delete cascade,
  sent_on date not null,
  sent_at timestamptz not null default now(),
  status text not null default 'sent',
  unique (loan_id, sent_on)
);

GRANT SELECT, INSERT ON public.reminder_log TO authenticated;
GRANT ALL ON public.reminder_log TO service_role;
ALTER TABLE public.reminder_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff all reminder_log" ON public.reminder_log FOR ALL TO authenticated USING (true) WITH CHECK (true);