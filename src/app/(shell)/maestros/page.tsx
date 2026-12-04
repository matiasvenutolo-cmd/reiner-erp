import { PageHeader } from "@/components/ui/PageHeader";
import Link from "next/link";
import { PestanasMaestros } from "@/components/ui/PestanasSecciones";
import { getModelos, getConfiguraciones, contarPiezasPorConfiguracion } from "@/lib/data/maestros";
import { getUsuarioActual } from "@/lib/session";
import { puedeEditarMaestros } from "@/lib/permisos";
import { Aviso } from "@/components/ui/Aviso";
import { crearMaquinaAction } from "@/app/actions/maestros";

/**
 * Entra por máquina (configuración), no por conjunto — devolución del
 * cliente (docs/06-backlog-release-3.md): "que aparezca por Máquina, no por
 * conjunto". Antes el índice listaba los conjuntos sueltos, mezclando piezas
 * de RD y PS en la misma fila; ahora cada máquina tiene su propia página con
 * sus conjuntos y sus piezas.
 */
export default async function MaestrosPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const [{ error }, modelos, configuraciones, conteo, usuario] = await Promise.all([
    searchParams,
    getModelos(),
    getConfiguraciones(),
    contarPiezasPorConfiguracion(),
    getUsuarioActual(),
  ]);
  const editable = puedeEditarMaestros(usuario.rol);

  return (
    <div className="space-y-6">
      <PageHeader
        titulo="Piezas y hojas de ruta"
        descripcion="Los maestros: máquinas, sus conjuntos y piezas, y la hoja de ruta de cada pieza (qué operaciones lleva y dónde se hacen). Elegí una máquina para empezar."
      >
        <PestanasMaestros actual="/maestros" />
      </PageHeader>

      <div className="space-y-6">
        {modelos.map((m) => (
          <div key={m.id}>
            <h2 className="text-sm font-semibold mb-2">{m.nombre}</h2>
            <div className="tarjeta overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-surface-muted text-foreground-muted text-xs">
                  <tr>
                    <th className="text-left px-4 py-2 font-medium">Máquina</th>
                    <th className="text-left px-4 py-2 font-medium">Código</th>
                    <th className="text-right px-4 py-2 font-medium">Piezas</th>
                    <th className="px-4 py-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {configuraciones
                    .filter((c) => c.modeloId === m.id)
                    .map((c) => (
                      <tr key={c.id} className="border-t border-border hover:bg-surface-muted/50">
                        <td className="px-4 py-2.5 font-medium">{c.nombre}</td>
                        <td className="px-4 py-2.5 text-foreground-muted font-mono text-xs">{c.codigo}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{conteo[c.id] ?? 0}</td>
                        <td className="px-4 py-2.5 text-right">
                          <Link href={`/maestros/${c.id}`} className="text-accent hover:underline text-sm font-medium">
                            Ver conjuntos →
                          </Link>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>

      {error && <Aviso tipo="error">{error}</Aviso>}

      {/* Comentarios 03/12: máquina nueva copiando las piezas vigentes de otra; después se ajusta lo que cambia. */}
      {editable && (
        <details className="tarjeta p-4" open={!!error}>
          <summary className="cursor-pointer font-semibold text-accent">+ Nueva máquina</summary>
          <form action={crearMaquinaAction} className="mt-3 flex flex-wrap items-end gap-3 text-sm">
            <label>
              Copiar las piezas de *
              <select name="desdeId" required className="input block mt-0.5">
                {configuraciones.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Código *
              <input name="codigo" required placeholder="ej. PS124I" className="input block mt-0.5 w-28 font-mono" />
            </label>
            <label>
              Nombre *
              <input name="nombre" required placeholder="ej. PS 124 - Instrumentada" className="input block mt-0.5 w-64 max-w-full" />
            </label>
            <button type="submit" className="btn">
              Crear máquina
            </button>
          </form>
          <p className="text-xs text-foreground-muted mt-2">Se crea con las mismas piezas y cantidades (sin las versiones anteriores). Después agregás, archivás o cambiás cantidades en cada conjunto.</p>
        </details>
      )}

      <p className="text-xs text-foreground-muted">
        Ver el detalle de lo migrado y las asunciones tomadas en{" "}
        <code className="bg-surface-muted px-1 py-0.5 rounded">docs/migracion-datos.md</code>.
      </p>
    </div>
  );
}
