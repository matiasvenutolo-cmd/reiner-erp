import { and, asc, eq, isNull } from "drizzle-orm";
import { plural } from "@/lib/formato";
import { db } from "@/lib/db/client";
import { ConfirmarBoton } from "@/components/ui/ConfirmarBoton";
import { articuloStock, proveedor, otPieza, pieza } from "@/lib/db/schema";
import { crearMaterialAction, quitarMaterialAction, retirarArticuloAction } from "@/app/actions/v2";
import { capitalizar } from "@/lib/formato";

const num = (n: number) => (Math.round(n * 100) / 100).toLocaleString("es-AR");

/** Materia prima y consumibles de taller: artículos que no son piezas del maestro. */
export async function TablaArticulos({ tipo }: { tipo: "materia_prima" | "consumible" }) {
  const piezas = tipo === "materia_prima" ? await db.select({ codigo: pieza.codigo, nombre: pieza.nombre }).from(pieza).where(and(isNull(pieza.versionDe), eq(pieza.clase, "fabricada"))).orderBy(asc(pieza.codigo)) : [];
  const filas = await db
    .select({ a: articuloStock, proveedor: proveedor.razonSocial, reservadaPara: otPieza.codigo, piezaCodigo: pieza.codigo, piezaNombre: pieza.nombre })
    .from(articuloStock)
    .leftJoin(proveedor, eq(proveedor.id, articuloStock.proveedorId))
    .leftJoin(otPieza, eq(otPieza.id, articuloStock.otPiezaId))
    .leftJoin(pieza, eq(pieza.id, articuloStock.piezaId))
    .where(and(eq(articuloStock.tipo, tipo)))
    .orderBy(asc(articuloStock.nombre));
  const bajo = filas.filter((f) => f.a.cantidad < f.a.minimo).length;
  const esMP = tipo === "materia_prima";
  const vista = esMP ? "materia-prima" : "consumibles";
  return (
    <div className="space-y-3">
      <p className="text-sm">
        <strong>{plural(filas.length, "artículo")}</strong>
        {bajo > 0 && <span className="text-rojo-fg font-semibold"> · {bajo} debajo del mínimo</span>}
        {!esMP && <span className="text-foreground-muted"> · los consumibles no se reservan para una orden: sólo se registra el retiro.</span>}
      </p>
      <div className="tarjeta overflow-x-auto">
        {filas.length === 0 ? (
          <p className="p-4 text-sm text-foreground-muted">Todavía no hay artículos cargados en esta vista.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-xs text-foreground-muted">
              <tr className="border-b border-border">
                <th className="text-left px-4 py-2 font-medium">{esMP ? "Material" : "Artículo"}</th>
                {esMP && <th className="text-left px-3 py-2 font-medium">Medida</th>}
                <th className="text-right px-3 py-2 font-medium">Cantidad</th>
                {esMP && <th className="text-right px-3 py-2 font-medium">Libre</th>}
                {esMP && <th className="text-right px-3 py-2 font-medium">Asignada</th>}
                <th className="text-right px-3 py-2 font-medium">Mínimo</th>
                <th className="text-left px-3 py-2 font-medium">{esMP ? "Ubicación · proveedor" : "Centro donde se usa"}</th>
                <th className="px-4 py-2 font-medium text-right">{esMP ? "Movimiento" : "Retirar"}</th>
              </tr>
            </thead>
            <tbody>
              {filas.map(({ a, proveedor: prov, reservadaPara, piezaCodigo, piezaNombre }) => {
                const debajo = a.cantidad < a.minimo;
                return (
                  <tr key={a.id} className={`border-t border-border ${debajo ? "bg-rojo-tenue" : ""}`}>
                    <td className="px-4 py-2 font-medium">
                      {a.nombre}
                      {a.esDemo && <span className="badge-estado bg-demo-bg text-demo-fg ml-2">demo</span>}
                      {debajo && <div className="text-xs text-rojo-fg font-semibold">debajo del mínimo</div>}
                      {/* Reunión 23/12: material específico de una pieza. */}
                      {piezaCodigo && (
                        <div className="text-xs text-foreground-muted font-normal">
                          Para {capitalizar(piezaNombre ?? "")} <span className="font-mono">{piezaCodigo}</span>
                        </div>
                      )}
                      {/* Tanda 2 (05/11): comprado para una pieza de una orden; sale cuando arranca su primer paso. */}
                      {reservadaPara && <div className="text-xs text-accent">Reservado para {reservadaPara} · sale al empezar a fabricarla</div>}
                    </td>
                    {esMP && <td className="px-3 py-2 text-foreground-muted">{a.medida ?? "—"}</td>}
                    <td className="px-3 py-2 text-right tabular-nums">
                      {num(a.cantidad)} {a.unidad}
                    </td>
                    {esMP && (
                      <td className="px-3 py-2 text-right">
                        <span className="badge-estado bg-verde-bg text-verde-fg tabular-nums">{num(a.cantidad - a.asignada)}</span>
                      </td>
                    )}
                    {esMP && (
                      <td className="px-3 py-2 text-right">{a.asignada > 0 ? <span className="badge-estado bg-accent-soft text-accent tabular-nums">{num(a.asignada)}</span> : <span className="text-foreground-muted">—</span>}</td>
                    )}
                    <td className="px-3 py-2 text-right tabular-nums text-foreground-muted">{num(a.minimo)}</td>
                    <td className="px-3 py-2 text-foreground-muted">{esMP ? [a.ubicacion, prov].filter(Boolean).join(" · ") || "—" : a.centroUso ?? "—"}</td>
                    <td className="px-4 py-2 text-right">
                      {reservadaPara ? (
                        <span className="text-xs text-foreground-muted">sale solo</span>
                      ) : (
                      <form action={retirarArticuloAction} className="inline-flex items-center gap-1">
                        <input type="hidden" name="id" value={a.id} />
                        <input type="hidden" name="vista" value={vista} />
                        <input name="cantidad" type="number" min="0" step="any" className="input text-xs py-0.5 w-16" aria-label={`Cantidad de ${a.nombre}`} />
                        <button className="btn-secundario btn-sm">Retirar</button>
                        {esMP && (
                          <button name="mov" value="ingreso" className="btn-secundario btn-sm">
                            Ingresar
                          </button>
                        )}
                      </form>
                      )}
                      {esMP && !reservadaPara && a.cantidad <= 0 && (
                        <form action={quitarMaterialAction} className="mt-1">
                          <input type="hidden" name="id" value={a.id} />
                          <ConfirmarBoton mensaje={`¿Quitar ${a.nombre}${a.medida ? ` ${a.medida}` : ""} de la lista?`} className="text-xs text-rojo-fg hover:underline">
                            Quitar de la lista
                          </ConfirmarBoton>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {esMP && (
        <details className="tarjeta p-4">
          <summary className="cursor-pointer font-semibold text-accent">+ Agregar material</summary>
          <form action={crearMaterialAction} className="mt-3 grid sm:grid-cols-3 gap-3 text-sm">
            <label>
              <span className="etiqueta">Material *</span>
              <input name="nombre" required placeholder="ej. Fundición gris" className="input" />
            </label>
            <label>
              <span className="etiqueta">Medida</span>
              <input name="medida" placeholder="ej. Ø480 × 120 mm" className="input" />
            </label>
            <label>
              <span className="etiqueta">Es para una pieza (opcional)</span>
              <input name="pieza" list="piezas-material" placeholder="Código o nombre" className="input" autoComplete="off" />
              <datalist id="piezas-material">
                {piezas.map((p, i) => (
                  <option key={`${p.codigo}-${i}`} value={`${p.codigo} — ${capitalizar(p.nombre)}`} />
                ))}
              </datalist>
            </label>
            <label>
              <span className="etiqueta">Cantidad que hay</span>
              <input name="cantidad" type="number" min={0} step="any" defaultValue={0} className="input" />
            </label>
            <label>
              <span className="etiqueta">Unidad</span>
              <input name="unidad" defaultValue="u." className="input" />
            </label>
            <label>
              <span className="etiqueta">Mínimo</span>
              <input name="minimo" type="number" min={0} step="any" defaultValue={0} className="input" />
            </label>
            <label className="sm:col-span-2">
              <span className="etiqueta">Ubicación</span>
              <input name="ubicacion" placeholder="ej. Estiba 2" className="input" />
            </label>
            <div className="flex items-end">
              <button className="btn">Agregar material</button>
            </div>
          </form>
        </details>
      )}
    </div>
  );
}
