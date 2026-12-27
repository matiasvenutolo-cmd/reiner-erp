import { getTiposBarra } from "@/lib/data/barras";
import { nombreBarra } from "@/lib/barra-texto";
import { BarrasOperario, ConexionPlanta } from "@/components/operario/Planta";
import { PestanasOperario } from "@/components/operario/PestanasOperario";

export const dynamic = "force-dynamic";

/** Tablet → Barras (reunión 23/12): ver qué barras hay y anotar cuánto quedó, sin depender de una pieza asignada. */
export default async function BarrasTallerPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { error, ok } = await searchParams;
  const tipos = (await getTiposBarra())
    .filter((t) => t.barras.length)
    .map((t) => ({ id: t.id, nombre: nombreBarra(t), delMaterial: false, barras: t.barras.map((b) => ({ id: b.id, codigo: b.codigo, largoMm: b.largoMm })) }));
  return (
    <div className="planta max-w-xl mx-auto space-y-4">
      <ConexionPlanta />
      <PestanasOperario actual="barras" />
      <div>
        <h1 className="text-2xl font-bold">Barras</h1>
        <p className="text-[15px] text-foreground-muted">Tocá la barra que usaste y anotá cuánto quedó.</p>
      </div>
      {error && <div role="alert" className="rounded-xl bg-rojo-bg border border-rojo-borde px-4 py-3 text-rojo-fg font-medium">{error}</div>}
      {ok && <div role="status" className="rounded-xl bg-verde-bg border border-verde-borde px-4 py-3 text-verde-fg font-medium">{ok}</div>}
      {/* La clave cambia con el stock: al guardar, el panel de la barra se cierra solo. */}
      {tipos.length ? (
        <BarrasOperario key={tipos.flatMap((t) => t.barras.map((b) => `${b.id}${b.largoMm}`)).join()} campos={{ volver: "/taller/barras" }} tipos={tipos} />
      ) : (
        <p className="tarjeta p-6 text-center text-foreground-muted">No hay barras cargadas en el stock.</p>
      )}
    </div>
  );
}
