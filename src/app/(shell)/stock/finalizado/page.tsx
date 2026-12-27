import { PageHeader } from "@/components/ui/PageHeader";
import { PestanasStock } from "@/components/ui/PestanasSecciones";
import Link from "next/link";
import { Aviso, Vacio } from "@/components/ui/Aviso";
import { and, desc, eq, gt, isNull, like, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { reservaStock, otMaquina, movimientoStock, otPieza, otConjunto, pieza, stockConjunto, conjunto as conjuntoT, configuracion, cliente } from "@/lib/db/schema";
import { redirect } from "next/navigation";
import { reservaVigente } from "@/lib/data/stock";
import { getUsuarioActual } from "@/lib/session";
import { cargarPiezaTerminadaAction, guardarPuntosReordenAction } from "@/app/actions/stock";
import { Codigo } from "@/components/ui/Codigo";
import { Etiqueta, ESTADO_STOCK } from "@/components/ui/Etiqueta";
import { capitalizar, numero } from "@/lib/formato";
import { textoPedido } from "@/lib/asistente";
import { getListaPiezasTerminadas, sugeridoReponer } from "@/lib/data/stock";
import { codigoConVariante } from "@/lib/variante";
import { getConjuntos, getConfiguraciones } from "@/lib/data/maestros";

export const dynamic = "force-dynamic";

export default async function StockFinalizadoPage({
  searchParams,
}: {
  searchParams: Promise<{ conjunto?: string; maquina?: string; tipo?: string; estado?: string; q?: string; bajo?: string; stock?: string; ok?: string; error?: string }>;
}) {
  const { conjunto, maquina, tipo, estado, q, bajo, stock, ok, error } = await searchParams;
  // Tanda 2 (05/11): las piezas compradas están en Insumos; acá, los productos terminados.
  if (tipo === "comprada") redirect("/stock/insumos");
  const tipoFiltro = "fabricada" as const;

  const [todasPiezas, conjuntos, configuraciones, reservas, origenes, usuario, catalogo] = await Promise.all([
    // Comentarios 11/12: todas las piezas que se fabrican, con su stock y su punto de reorden, filtrables.
    getListaPiezasTerminadas({ conjuntoId: conjunto, configuracionId: maquina, texto: q, soloBajo: bajo === "1", soloConStock: stock === "1" }),
    getConjuntos(),
    getConfiguraciones(),
    // Para qué orden está reservada cada pieza, y de qué orden salió (reorganización 30/10 §5.3).
    db
      .select({ piezaId: reservaStock.piezaId, codigo: otMaquina.codigo, cantidad: sql<number>`sum(${reservaStock.cantidad})`.mapWith(Number) })
      .from(reservaStock)
      .innerJoin(otMaquina, eq(otMaquina.id, reservaStock.otMaquinaId))
      .where(and(gt(reservaStock.cantidad, 0), reservaVigente))
      .groupBy(reservaStock.piezaId, otMaquina.codigo),
    db
      .selectDistinctOn([movimientoStock.piezaId], { piezaId: movimientoStock.piezaId, codigo: otMaquina.codigo })
      .from(movimientoStock)
      .innerJoin(otPieza, eq(otPieza.id, movimientoStock.otPiezaId))
      .innerJoin(otConjunto, eq(otConjunto.id, otPieza.otConjuntoId))
      .innerJoin(otMaquina, eq(otMaquina.id, otConjunto.otMaquinaId))
      .where(and(eq(movimientoStock.tipo, "ingreso"), like(movimientoStock.observacion, "Pieza terminada%")))
      .orderBy(movimientoStock.piezaId, desc(movimientoStock.fecha)),
    getUsuarioActual(),
    db.select({ id: pieza.id, codigo: pieza.codigo, nombre: pieza.nombre }).from(pieza).where(and(eq(pieza.tipo, "fabricada"), isNull(pieza.versionDe))).orderBy(pieza.nombre),
  ]);
  const [conjuntosStock, maquinasTerminadas] = await Promise.all([
    db
      .select({ s: stockConjunto, codigo: conjuntoT.codigo, nombre: conjuntoT.nombre, config: configuracion.nombre, orden: otMaquina.codigo, destino: otMaquina.destino, tamano: otMaquina.tamano, instrumentacion: otMaquina.instrumentacion })
      .from(stockConjunto)
      .innerJoin(conjuntoT, eq(conjuntoT.id, stockConjunto.conjuntoId))
      .leftJoin(configuracion, eq(configuracion.id, stockConjunto.configuracionId))
      .leftJoin(otMaquina, eq(otMaquina.id, stockConjunto.otMaquinaId))
      .where(gt(stockConjunto.cantidad, 0))
      .orderBy(desc(stockConjunto.createdAt)),
    db
      .select({ id: otMaquina.id, codigo: otMaquina.codigo, serie: otMaquina.numeroSerie, config: configuracion.nombre, cliente: cliente.razonSocial })
      .from(otMaquina)
      .leftJoin(configuracion, eq(configuracion.id, otMaquina.configuracionId))
      .leftJoin(cliente, eq(cliente.id, otMaquina.clienteId))
      .where(and(eq(otMaquina.destino, "maquina"), eq(otMaquina.estadoProyecto, "terminado"))),
  ]);
  const reservasDe = new Map<string, { codigo: string; cantidad: number }[]>();
  for (const r of reservas) reservasDe.set(r.piezaId, [...(reservasDe.get(r.piezaId) ?? []), r]);
  const origenDe = new Map(origenes.map((o) => [o.piezaId, o.codigo]));
  // Desde las tarjetas del resumen: sólo lo libre o sólo lo asignado (§2.6).
  const piezas = todasPiezas.filter((p) => (estado === "libre" ? p.libre > 0 : estado === "asignada" ? p.reservado > 0 : true));
  const totalUnidades = piezas.reduce((sum, p) => sum + p.almacen, 0);
  const totalComprometido = piezas.reduce((sum, p) => sum + p.reservado, 0);
  const puedeEditarPunto = usuario.rol === "taller" || usuario.rol === "direccion";
  const cantBajo = piezas.filter((p) => p.bajo).length;
  const filtro = new URLSearchParams(Object.entries({ tipo: "fabricada", maquina, conjunto, q, bajo, stock, estado }).filter((e): e is [string, string] => !!e[1]));
  const volver = `/stock/finalizado?${filtro.toString()}`;

  return (
    <div className="space-y-6">
      <PageHeader
        titulo="Stock"
        descripcion={`Productos terminados: piezas, conjuntos y máquinas. ${totalUnidades} unidades en almacén, ${totalComprometido} reservadas para una orden.`}
      >
        <PestanasStock actual="/stock/finalizado?tipo=fabricada" />
      </PageHeader>

      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      {error && <Aviso tipo="error">{error}</Aviso>}
      {usuario.rol === "taller" && (
        <details className="tarjeta px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium">Cargar una pieza terminada a mano</summary>
          <form action={cargarPiezaTerminadaAction} className="mt-3 flex flex-wrap items-end gap-2">
            <label className="flex-1 min-w-60">
              <span className="etiqueta">Pieza (código o nombre)</span>
              <input name="piezaId" list="piezas-fabricadas" required className="input" placeholder="ej. PS16ES100s004" />
              <datalist id="piezas-fabricadas">
                {catalogo.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </datalist>
            </label>
            <label className="w-24">
              <span className="etiqueta">Cantidad</span>
              <input name="cantidad" type="number" min={1} defaultValue={1} required className="input" />
            </label>
            <label className="flex-1 min-w-48">
              <span className="etiqueta">Motivo</span>
              <input name="motivo" required className="input" placeholder="ej. ya estaba hecha en el depósito" />
            </label>
            <button className="btn">Cargar</button>
          </form>
          <p className="text-xs text-foreground-muted mt-2">Queda libre, y &ldquo;Qué hace falta&rdquo; la tiene en cuenta en las órdenes nuevas.</p>
        </details>
      )}
      {estado && (
        <p className="text-sm">
          Mostrando sólo lo {estado === "libre" ? "libre" : "reservado para una orden"}.{" "}
          <Link href={`/stock/finalizado${tipoFiltro ? `?tipo=${tipoFiltro}` : ""}`} className="text-accent hover:underline">
            Ver todo
          </Link>
        </p>
      )}
      {/* Comentarios 11/12: lista de piezas terminadas por máquina y conjunto, con punto de reorden editable. */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">Piezas</h2>
          <span className="text-sm text-foreground-muted">
            {piezas.length} pieza{piezas.length === 1 ? "" : "s"}
            {cantBajo > 0 && (
              <>
                {" · "}
                <span className="text-naranja-fg font-medium">{cantBajo} en el punto de reorden o debajo</span>
              </>
            )}
          </span>
        </div>
        <form method="get" className="tarjeta p-3 flex flex-wrap items-end gap-2 text-sm">
          <input type="hidden" name="tipo" value="fabricada" />
          <label>
            <span className="etiqueta">Máquina</span>
            <select name="maquina" defaultValue={maquina ?? ""} className="input w-auto">
              <option value="">Todas</option>
              {configuraciones.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="etiqueta">Conjunto</span>
            <select name="conjunto" defaultValue={conjunto ?? ""} className="input w-auto">
              <option value="">Todos</option>
              {conjuntos.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.codigo} {c.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="flex-1 min-w-40">
            <span className="etiqueta">Buscar</span>
            <input name="q" defaultValue={q ?? ""} placeholder="Código o nombre" className="input" />
          </label>
          <label className="flex items-center gap-1.5 py-2">
            <input type="checkbox" name="bajo" value="1" defaultChecked={bajo === "1"} /> En el punto de reorden o debajo
          </label>
          <label className="flex items-center gap-1.5 py-2">
            <input type="checkbox" name="stock" value="1" defaultChecked={stock === "1"} /> Sólo con stock
          </label>
          <button className="btn btn-sm">Filtrar</button>
          {filtro.size > 1 && (
            <Link href="/stock/finalizado?tipo=fabricada" className="text-accent hover:underline py-2">
              Limpiar
            </Link>
          )}
        </form>

        {piezas.length === 0 ? (
          <Vacio neutro>No hay piezas que coincidan con el filtro.</Vacio>
        ) : (
          <form action={guardarPuntosReordenAction} className="space-y-2">
            <input type="hidden" name="volver" value={volver} />
            <div className="tarjeta overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface-muted text-foreground-muted text-xs">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">Pieza</th>
                    <th className="text-left px-3 py-2 font-medium">Conjunto</th>
                    <th className="text-right px-3 py-2 font-medium">En almacén</th>
                    <th className="text-right px-3 py-2 font-medium">Reservado</th>
                    <th className="text-right px-3 py-2 font-medium">Libre</th>
                    <th className="text-right px-3 py-2 font-medium">En fabricación</th>
                    <th className="text-right px-3 py-2 font-medium" title="Cuando lo libre llega a este número, se avisa a producción. 0 = sin aviso.">
                      Punto de reorden
                    </th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {piezas.map((p) => (
                    <tr key={p.id} className={`border-t border-border ${p.avisar ? "bg-naranja-bg" : ""}`}>
                      <td className="px-3 py-2">
                        <Link href={`/stock/pieza/${encodeURIComponent(p.id)}`} className="font-medium hover:text-accent hover:underline">
                          {capitalizar(p.nombre)}
                        </Link>
                        <div className="flex flex-wrap items-center gap-2">
                          <Codigo valor={codigoConVariante(p.codigo, p.variante)} />
                          {origenDe.get(p.id) && <span className="text-xs text-foreground-muted">salió de {origenDe.get(p.id)}</span>}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-foreground-muted whitespace-nowrap">
                        {p.conjuntoCodigo} {p.conjuntoNombre}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{p.almacen ? numero(p.almacen) : "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums" title={reservasDe.get(p.id)?.map((x) => `${numero(x.cantidad)} para ${x.codigo}`).join(", ")}>
                        {p.reservado ? numero(p.reservado) : "—"}
                      </td>
                      <td className={`px-3 py-2 text-right tabular-nums font-semibold ${p.bajo ? "text-naranja-fg" : ""}`}>{numero(p.libre)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-foreground-muted">{p.enFabricacion ? numero(p.enFabricacion) : "—"}</td>
                      <td className="px-3 py-2 text-right">
                        {puedeEditarPunto ? (
                          <>
                            <input type="hidden" name={`orig__${p.id}`} value={p.punto ? String(p.punto) : ""} />
                            <input name={`punto__${p.id}`} type="number" min={0} defaultValue={p.punto || ""} placeholder="—" className="input py-0.5 w-20 text-right" aria-label={`Punto de reorden de ${p.nombre}`} />
                          </>
                        ) : (
                          <span className="tabular-nums">{p.punto || "—"}</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {p.avisar ? (
                          <Link href={`/ot/nueva?tipo=suelta&destino=stock&pieza=${encodeURIComponent(p.id)}&cantidad=${sugeridoReponer(p)}`} className="text-xs font-semibold text-accent hover:underline">
                            Fabricar para stock
                          </Link>
                        ) : p.bajo ? (
                          <span className="text-xs text-foreground-muted">ya en fabricación</span>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {puedeEditarPunto && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-foreground-muted">Cuando lo libre llega al punto de reorden, Gestión avisa a producción. Vacío o 0: sin aviso.</p>
                <button className="btn">Guardar puntos de reorden</button>
              </div>
            )}
          </form>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Conjuntos</h2>
        <p className="text-sm text-foreground-muted">Entran con el control de armado OK; sus piezas salen de la lista de piezas.</p>
        {conjuntosStock.length === 0 ? (
          <Vacio neutro>Todavía no hay conjuntos armados en stock.</Vacio>
        ) : (
          <ul className="tarjeta divide-y divide-border">
            {conjuntosStock.map(({ s: c, codigo, nombre, config, orden, destino, tamano, instrumentacion }) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
                <span className="flex-1 min-w-48">
                  <span className="font-medium">
                    {codigo} {nombre}
                  </span>
                  {config && <span className="block text-xs text-foreground-muted">{[config, textoPedido({ tamano, instrumentacion })].filter(Boolean).join(" · ")}</span>}
                </span>
                <span className="tabular-nums">{numero(c.cantidad)} armado{c.cantidad === 1 ? "" : "s"}</span>
                {orden && destino !== "stock" ? (
                  <Etiqueta tono={ESTADO_STOCK.asignada.tono} sinIcono>reservado para {orden}</Etiqueta>
                ) : (
                  <Etiqueta tono={ESTADO_STOCK.libre.tono} sinIcono>libre</Etiqueta>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Máquinas</h2>
        {maquinasTerminadas.length === 0 ? (
          <Vacio neutro>No hay máquinas terminadas sin entregar.</Vacio>
        ) : (
          <ul className="tarjeta divide-y divide-border">
            {maquinasTerminadas.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
                <Link href={`/proyectos/${m.id}`} className="flex-1 min-w-48 font-medium hover:text-accent hover:underline">
                  {m.config ?? m.codigo} · serie {m.serie}
                </Link>
                <span className="text-foreground-muted">{m.cliente ?? "Para stock"}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
