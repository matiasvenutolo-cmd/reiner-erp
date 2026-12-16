import Link from "next/link";
import { getBarrasBajoReorden } from "@/lib/data/barras";
import { enMetros, nombreBarra } from "@/lib/barra-texto";

/** Barras que llegaron a su punto de reorden: el mismo aviso en Gestión (producción) y en Compras. */
export async function AvisoBarras({ para }: { para: "produccion" | "compras" }) {
  const tipos = await getBarrasBajoReorden();
  if (!tipos.length) return null;
  return (
    <section className="rounded-lg border border-naranja-borde bg-naranja-tenue px-4 py-3 mb-4">
      <h2 className="font-semibold text-naranja-fg">Quedan pocas barras · {tipos.length === 1 ? "1 material" : `${tipos.length} materiales`} para reponer</h2>
      <ul className="mt-1 divide-y divide-naranja-borde/50 text-sm">
        {tipos.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
            <span className="font-medium flex-1 min-w-40">{nombreBarra(t)}</span>
            <span className="text-xs tabular-nums">
              quedan {enMetros(t.metros)} · punto {enMetros(t.puntoReordenM)}
            </span>
            {para === "compras" && (
              <Link href={`/compras/nueva?descripcion=${encodeURIComponent(`Barra redonda ${nombreBarra(t)}`)}&unidad=m`} className="btn-secundario btn-sm">
                Pedir
              </Link>
            )}
          </li>
        ))}
      </ul>
      {para === "produccion" && (
        <Link href="/stock/materia-prima" className="text-xs text-accent hover:underline">
          Ver en Stock
        </Link>
      )}
    </section>
  );
}
