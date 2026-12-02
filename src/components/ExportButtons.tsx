import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { exportExcel, exportPdf, type ExportTable } from "@/lib/export";

/** Κουμπιά εξαγωγής της τρέχουσας λίστας σε Excel ή PDF. */
export function ExportButtons({ table }: { table: () => ExportTable }) {
  return (
    <div className="flex gap-1">
      <Button size="sm" variant="outline" onClick={() => exportExcel(table())}>Εξαγωγή Excel</Button>
      <Button size="sm" variant="outline" onClick={() => { if (!exportPdf(table())) toast.error("Επιτρέψτε τα αναδυόμενα παράθυρα για την εξαγωγή PDF."); }}>Εξαγωγή PDF</Button>
    </div>
  );
}
