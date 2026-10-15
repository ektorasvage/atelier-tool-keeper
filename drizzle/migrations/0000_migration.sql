CREATE TABLE public.students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL,
  student_number text UNIQUE,
  email text,
  phone text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.tools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text,
  total_quantity integer NOT NULL DEFAULT 1 CHECK (total_quantity >= 0),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.loans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  tool_id uuid NOT NULL REFERENCES public.tools(id) ON DELETE RESTRICT,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  loaned_at timestamptz NOT NULL DEFAULT now(),
  due_date date NOT NULL,
  returned_at timestamptz,
  notes text,
  created_by uuid DEFAULT auth.uid()
);
CREATE INDEX loans_open_idx ON public.loans(tool_id) WHERE returned_at IS NULL;
CREATE INDEX loans_student_idx ON public.loans(student_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.students, public.tools, public.loans TO authenticated;
GRANT ALL ON public.students, public.tools, public.loans TO service_role;

ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loans ENABLE ROW LEVEL SECURITY;

CREATE POLICY "staff all students" ON public.students FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "staff all tools" ON public.tools FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "staff all loans" ON public.loans FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- prevent lending more than available
CREATE OR REPLACE FUNCTION public.check_loan_availability()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE total int; used int;
BEGIN
  IF NEW.returned_at IS NOT NULL THEN RETURN NEW; END IF;
  SELECT total_quantity INTO total FROM tools WHERE id = NEW.tool_id;
  SELECT COALESCE(SUM(quantity),0) INTO used FROM loans
    WHERE tool_id = NEW.tool_id AND returned_at IS NULL AND id <> NEW.id;
  IF used + NEW.quantity > total THEN
    RAISE EXCEPTION 'Δεν υπάρχει επαρκής διαθεσιμότητα (διαθέσιμα: %)', total - used;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER loans_availability BEFORE INSERT OR UPDATE ON public.loans
FOR EACH ROW EXECUTE FUNCTION public.check_loan_availability();