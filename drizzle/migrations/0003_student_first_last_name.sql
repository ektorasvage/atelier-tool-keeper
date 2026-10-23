ALTER TABLE public.students ADD COLUMN first_name text, ADD COLUMN last_name text;
UPDATE public.students SET last_name = split_part(full_name, ' ', 1), first_name = nullif(trim(substr(full_name, length(split_part(full_name, ' ', 1)) + 1)), '');
CREATE OR REPLACE FUNCTION public.students_sync_full_name() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.first_name IS NOT NULL OR NEW.last_name IS NOT NULL THEN
    NEW.full_name := trim(coalesce(NEW.last_name, '') || ' ' || coalesce(NEW.first_name, ''));
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER students_sync_full_name BEFORE INSERT OR UPDATE ON public.students FOR EACH ROW EXECUTE FUNCTION public.students_sync_full_name();