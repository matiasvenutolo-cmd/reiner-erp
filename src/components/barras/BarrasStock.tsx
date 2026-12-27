import { getMovimientosBarra, getTiposBarra, DIAMETRO_MAX } from "@/lib/data/barras";
import { enMetros, enMm, nombreBarra } from "@/lib/barra-texto";
import { plural } from "@/lib/formato";
import { ConfirmarBoton } from "@/components/ui/ConfirmarBoton";
import { cargarBarrasAction, configurarTipoBarraAction, corregirBarraAction, crearTipoBarraAction, deshacerMovimientoBarraAction, quitarTipoBarraAction } from "@/app/actions/barras";

const cuando = (d: Date) => d.toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Argentina/Buenos_Aires" });

/** Stock → Materia prima: las barras redondas por metro, cada una con su código y su largo (comentarios 15/12). */
export async function BarrasStock({ abierto }: { abierto?: string }) {
  const [tipos, movimientos] = await Promise.all([getTiposBarra(), getMovimientosBarra()]);
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Barras redondas por metro</h2>
        <p className="text-sm text-foreground-muted">El operario carga cuánto quedó de cada barra desde la tablet, en la tarea o en la pestaña Barras.</p>
      </div>

      {tipos.length === 0 && <p className="tarjeta p-4 text-sm text-foreground-muted">Todavía no hay barras. Agregá abajo el material y el diámetro.</p>}
      {tipos.map((t) => (
        <details key={t.id} open={abierto === t.id} className={`tarjeta ${t.bajo ? "border-naranja-borde bg-naranja-tenue" : ""}`}>
          <summary className="cursor-pointer px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-semibold flex-1 min-w-40">{nombreBarra(t)}</span>
            {t.bajo && <span className="text-sm font-semibold text-naranja-fg">Hay que reponer (punto {enMetros(t.puntoReordenM)})</span>}
            <span className="text-sm text-foreground-muted">{plural(t.barras.length, "barra")}</span>
            <span className="font-semibold tabular-nums">{enMetros(t.metros)}</span>
          </summary>
          <div className="border-t border-border px-4 py-3 space-y-4 text-sm bg-surface rounded-b-xl">
            {t.barras.length > 0 && (
              <table className="w-full max-w-xl">
                <thead className="text-xs text-foreground-muted text-left">
                  <tr>
                    <th className="py-1 font-medium">Barra</th>
                    <th className="py-1 font-medium">Largo original</th>
                    <th className="py-1 font-medium">Largo hoy</th>
                  </tr>
                </thead>
                <tbody>
                  {t.barras.map((b) => (
                    <tr key={b.id} className="border-t border-border">
                      <td className="py-1.5 font-mono">{b.codigo}</td>
                      <td className="py-1.5 tabular-nums text-foreground-muted">{enMm(b.largoInicialMm)}</td>
                      <td className="py-1.5">
                        <form action={corregirBarraAction} className="flex items-center gap-2">
                          <input type="hidden" name="tipoId" value={t.id} />
                          <input type="hidden" name="barraId" value={b.id} />
                          <input key={b.largoMm} name="largoMm" type="number" min={0} defaultValue={b.largoMm} className="input py-0.5 w-24 text-right" aria-label={`Largo de la barra ${b.codigo} en mm`} />
                          mm
                          <button className="text-xs text-accent hover:underline">Corregir</button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <form action={cargarBarrasAction} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="tipoId" value={t.id} />
              <label className="w-24">
                <span className="etiqueta">Barras</span>
                <input name="cantidad" type="number" min={1} max={50} defaultValue={1} required className="input" />
              </label>
              <label className="w-40">
                <span className="etiqueta">Largo de cada una (mm)</span>
                <input name="largoMm" type="number" min={1} required placeholder="ej. 3000" className="input" />
              </label>
              <button className="btn btn-sm">Cargar barras</button>
            </form>
            <form action={configurarTipoBarraAction} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="tipoId" value={t.id} />
              <label className="w-40">
                <span className="etiqueta">Punto de reorden (m)</span>
                <input name="puntoReordenM" type="number" min={0} step="any" defaultValue={t.puntoReordenM || ""} placeholder="sin aviso" className="input" />
              </label>
              <label className="w-40">
                <span className="etiqueta">Es recorte hasta (mm)</span>
                <input name="recorteMinMm" type="number" min={0} defaultValue={t.recorteMinMm} required className="input" />
              </label>
              <button className="btn-secundario btn-sm">Guardar</button>
            </form>
            {t.barras.length === 0 && (
              <form action={quitarTipoBarraAction}>
                <input type="hidden" name="tipoId" value={t.id} />
                <ConfirmarBoton mensaje={`¿Quitar ${nombreBarra(t)} de la lista? Si lo volvés a agregar, conserva su historial.`} className="text-xs text-rojo-fg hover:underline">
                  Quitar de la lista
                </ConfirmarBoton>
              </form>
            )}
          </div>
        </details>
      ))}

      <form action={crearTipoBarraAction} className="tarjeta px-4 py-3 flex flex-wrap items-end gap-2 text-sm">
        <label className="flex-1 min-w-40">
          <span className="etiqueta">Otro material</span>
          <input name="material" required placeholder="ej. SAE 4140" className="input" />
        </label>
        <label className="w-32">
          <span className="etiqueta">Diámetro (mm)</span>
          <input name="diametroMm" type="number" min={1} max={DIAMETRO_MAX} step="any" required placeholder="ej. 38.1" className="input" />
        </label>
        <button className="btn-secundario btn-sm">Agregar a la lista</button>
      </form>

      {movimientos.length > 0 && (
        <details className="tarjeta px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium">Últimos movimientos de barras</summary>
          <ul className="mt-2 divide-y divide-border">
            {movimientos.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                <span className="text-xs text-foreground-muted tabular-nums w-24">{cuando(m.fecha)}</span>
                <span className="font-mono">{m.codigo}</span>
                <span className="text-foreground-muted">{nombreBarra(m)}</span>
                <span className="flex-1 min-w-48">
                  {m.tipo === "alta"
                    ? `Cargada con ${enMm(m.despues)}`
                    : m.tipo === "correccion"
                      ? m.descarte != null
                        ? `Largo corregido: ${enMm(m.antes)} → ${enMm(m.descarte)}, recorte: salió del stock`
                        : `Largo corregido: ${enMm(m.antes)} → ${enMm(m.despues)}`
                      : m.tipo === "scrap"
                        ? `A scrap${m.descarte ? `: ${enMm(m.descarte)}` : ` (tenía ${enMm(m.antes)})`}`
                        : m.descarte != null
                          ? `${enMm(m.antes)} → quedaron ${enMm(m.descarte)}, recorte`
                          : `${enMm(m.antes)} → ${enMm(m.despues)}`}
                  {m.otPiezaCodigo ? ` · ${m.piezaNombre} (${m.otPiezaCodigo})` : ""}
                </span>
                <span className="text-xs text-foreground-muted">{m.quien}</span>
                {m.ultimo && (
                  <form action={deshacerMovimientoBarraAction}>
                    <input type="hidden" name="movimientoId" value={m.id} />
                    <button className="text-xs text-accent hover:underline">Deshacer</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
