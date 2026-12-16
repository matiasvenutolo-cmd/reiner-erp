import { PageHeader } from "@/components/ui/PageHeader";
import { PestanasStock } from "@/components/ui/PestanasSecciones";
import { Aviso } from "@/components/ui/Aviso";
import { TablaArticulos } from "@/components/v2/TablaArticulos";
import { BarrasStock } from "@/components/barras/BarrasStock";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; tipo?: string }> }) {
  const { ok, error, tipo } = await searchParams;
  return (
    <div className="space-y-5">
      <PageHeader titulo="Stock" descripcion="Barras, chapas, tubos y fundiciones en bruto. Entran por la recepción de Compras; lo asignado ya tiene orden.">
        <PestanasStock actual="/stock/materia-prima" />
      </PageHeader>
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      {error && <Aviso tipo="error">{error}</Aviso>}
      <BarrasStock abierto={tipo} />
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Otros materiales</h2>
        <TablaArticulos tipo="materia_prima" />
      </section>
    </div>
  );
}
