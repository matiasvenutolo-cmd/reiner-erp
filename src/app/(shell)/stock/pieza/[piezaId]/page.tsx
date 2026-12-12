import { Aviso } from "@/components/ui/Aviso";
import { PageHeader } from "@/components/ui/PageHeader";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getPieza, getConjunto } from "@/lib/data/maestros";
import { getStockDisponible, getReservasDePieza, getWipEnCursoDePieza } from "@/lib/data/stock";
import { getPedidosPendientes } from "@/lib/data/compras";
import { listarMovimientos } from "@/lib/data/logistica";
import { listarOtMaquinas } from "@/lib/data/ot";
import { getUsuarioActual } from "@/lib/session";
import { retirarStockAction, ajustarStockAction } from "@/app/actions/stock";
import { MovimientosTabla } from "@/components/MovimientosTabla";
import { moverReservaAction } from "@/app/actions/v2";

export const dynamic = "force-dynamic";

/**
 * Ficha de stock de una pieza (devolución del socio: "cuando entrás a un ítem
 * del stock te manda a la tabla de maestros como para editar, eso está mal.
 * Deberías simplemente poner que te agarraste x cantidad y registrar quién
 * sacó del stock"). Maestros sigue siendo para editar la pieza; esto es sólo
 * cuánto hay, para quién está y quién lo saca.
 */
export default async function StockPiezaPage({
  params,
  searchParams,
}: {
  params: Promise<{ piezaId: string }>;
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const { piezaId } = await params;
  const { error, ok } = await searchParams;
  const pieza = await getPieza(decodeURIComponent(piezaId));
  if (!pieza) notFound();

  const [usuario, conjunto, almacen, reservas, enProceso, pedidos, movimientos, ordenes] = await Promise.all([
    getUsuarioActual(),
    getConjunto(pieza.conjuntoId),
    getStockDisponible(pieza.id),
    getReservasDePieza(pieza.id),
    getWipEnCursoDePieza(pieza.id),
    getPedidosPendientes(pieza.id),
    listarMovimientos(undefined, 20, pieza.id),
    listarOtMaquinas(),
  ]);
  const comprometido = Math.min(almacen, reservas.reduce((s, r) => s + r.cantidad, 0));
  const libre = almacen - comprometido;
  const enFabricacion = enProceso.reduce((s, e) => s + e.cantidad, 0);
  const pedido = pedidos.reduce((s, p) => s + p.cantidad, 0);
  const otsAbiertas = ordenes.filter((o) => o.estadoCalculado !== "terminada");
  // Comentarios 11/12: el "stock mínimo" pasó a ser el punto de reorden (se define en Stock → Productos terminados).
  const sugeridoFabricar = pieza.stockMinimo > 0 ? Math.max(1, pieza.stockMinimo - libre - enFabricacion + 1) : 1;

  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader
        migas={[{ href: "/stock", label: "Stock" }, { label: pieza.codigo }]}
        titulo={pieza.nombre}
        descripcion={[pieza.codigo, conjunto?.nombre, pieza.tipo === "comprada" ? "pieza de compra" : null].filter(Boolean).join(" · ")}
      />

      {error && <Aviso tipo="error">{error}</Aviso>}
      {ok === "retiro" ? <Aviso tipo="ok">Retiro registrado.</Aviso> : ok ? <Aviso tipo="ok">{ok}</Aviso> : null}

      <div className="flex flex-wrap items-center justify-between gap-3 tarjeta px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          <strong className="mr-1">{almacen} en total:</strong>
          <span className="badge-estado bg-verde-bg text-verde-fg">{libre} libres</span>
          {reservas.map((r) => (
            <span key={r.id} className="badge-estado bg-accent-soft text-accent">
              {r.cantidad} {r.otMaquinaCodigo}
            </span>
          ))}
          {pieza.stockMinimo > 0 && libre <= pieza.stockMinimo && <span className="badge-estado badge-alerta">en el punto de reorden o debajo ({pieza.stockMinimo})</span>}
        </div>
        <Link href={`/ot/nueva?tipo=suelta&destino=stock&pieza=${encodeURIComponent(pieza.id)}&cantidad=${sugeridoFabricar}`} className="btn btn-sm">
          Fabricar para stock
        </Link>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <Dato label="En almacén" value={almacen} />
        <Dato label="Libre" value={libre} destacado />
        <Dato label="Reservado para una orden" value={comprometido} />
        <Dato label="En fabricación" value={enFabricacion} />
        <Dato label="Pedido, por llegar" value={pedido} />
      </div>

      <div className="tarjeta p-4 space-y-3">
        <h2 className="text-sm font-semibold">Retirar del almacén</h2>
        <form action={retirarStockAction} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="piezaId" value={pieza.id} />
          <label className="text-xs text-foreground-muted">
            Cantidad
            <input name="cantidad" type="number" min={1} max={almacen} required className="input w-20 text-sm block mt-0.5" />
          </label>
          <label className="text-xs text-foreground-muted">
            Para qué OT
            <select name="otMaquinaId" defaultValue={reservas[0]?.otMaquinaId ?? ""} className="input text-sm block mt-0.5 w-44">
              <option value="">Sin OT (sólo de lo libre)</option>
              {otsAbiertas.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.codigo}
                  {reservas.some((r) => r.otMaquinaId === o.id) ? " · tiene reserva" : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-foreground-muted flex-1 min-w-40">
            Motivo / nota
            <input name="observacion" placeholder="ej. armado del cabezal" className="input text-sm block mt-0.5 w-full" />
          </label>
          <button type="submit" disabled={almacen === 0} className="bg-accent text-accent-foreground text-sm font-medium px-3 py-2 rounded-md hover:opacity-90 disabled:opacity-40">
            Registrar retiro
          </button>
        </form>
        <p className="text-xs text-foreground-muted">Queda registrado quién lo sacó ({usuario.nombre}) y cuándo.</p>
      </div>

      <div className="grid sm:grid-cols-2 gap-4 items-start">
        <div>
          <h2 className="text-sm font-semibold mb-2">Reservado para</h2>
          {reservas.length === 0 ? (
            <p className="text-sm text-foreground-muted">Nada reservado: todo lo que hay está libre.</p>
          ) : (
            <ul className="text-sm space-y-2">
              {reservas.map((r) => (
                <li key={r.id} className="bg-surface border border-border rounded-md px-3 py-2 space-y-2">
                  <div className="flex justify-between">
                    <Link href={`/ot/${r.otMaquinaId}`} className="font-mono text-accent hover:underline">
                      {r.otMaquinaCodigo}
                    </Link>
                    <span className="tabular-nums">{r.cantidad} u.</span>
                  </div>
                  <form action={moverReservaAction} className="flex flex-wrap items-center gap-1.5 text-xs">
                    <input type="hidden" name="piezaId" value={pieza.id} />
                    <input type="hidden" name="reservaId" value={r.id} />
                    <input name="cantidad" type="number" min={1} max={r.cantidad} defaultValue={r.cantidad} className="input text-xs py-0.5 w-14" aria-label="Cantidad" />
                    <button name="accion" value="liberar" className="btn-secundario btn-sm">
                      Dejar libre
                    </button>
                    <span className="text-foreground-muted">o pasar a</span>
                    <select name="destinoOtMaquinaId" className="input text-xs py-0.5 w-28" aria-label="Orden destino">
                      {otsAbiertas.filter((o) => o.id !== r.otMaquinaId).map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.codigo}
                        </option>
                      ))}
                    </select>
                    <input name="motivo" placeholder="motivo" className="input text-xs py-0.5 w-28" />
                    <button name="accion" value="traspasar" className="btn-secundario btn-sm">
                      Traspasar
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </div>
        <form action={moverReservaAction} className="tarjeta p-3 space-y-2 text-sm">
          <h2 className="text-sm font-semibold">Reservar unidades libres para una orden</h2>
          <input type="hidden" name="piezaId" value={pieza.id} />
          <input type="hidden" name="accion" value="asignar" />
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs text-foreground-muted">
              Cantidad
              <input name="cantidad" type="number" min={1} max={libre} required className="input text-sm block mt-0.5 w-20" />
            </label>
            <label className="text-xs text-foreground-muted flex-1">
              A la orden
              <select name="destinoOtMaquinaId" className="input text-sm block mt-0.5 w-full">
                {otsAbiertas.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.codigo}
                  </option>
                ))}
              </select>
            </label>
            <button disabled={libre === 0} className="btn btn-sm">
              Asignar
            </button>
          </div>
          <p className="text-xs text-foreground-muted">Sirve para destinar a una máquina o un repuesto piezas que se fabricaron para stock.</p>
        </form>
      </div>

      {(enProceso.length > 0 || pedidos.length > 0) && (
        <div className="grid sm:grid-cols-2 gap-4">
          {enProceso.length > 0 && (
            <div>
              <h2 className="text-sm font-semibold mb-2">En fabricación</h2>
              <div className="flex flex-wrap gap-1">
                {enProceso.map((e) => (
                  <span key={e.procesoNombre} className="badge-estado badge-en_curso">
                    {e.cantidad} en {e.procesoNombre}
                  </span>
                ))}
              </div>
            </div>
          )}
          {pedidos.length > 0 && (
            <div>
              <h2 className="text-sm font-semibold mb-2">Pedido al proveedor</h2>
              <ul className="text-sm space-y-1">
                {pedidos.map((p) => (
                  <li key={p.id} className="text-foreground-muted">
                    {p.cantidad} u. a {p.proveedorNombre ?? "proveedor sin cargar"} · {new Date(p.fechaPedido).toLocaleDateString("es-AR")} ·{" "}
                    {p.otMaquinaCodigo}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <div>
        <h2 className="text-sm font-semibold mb-2">Últimos movimientos</h2>
        <MovimientosTabla movimientos={movimientos} mostrarPieza={false} />
      </div>

      {usuario.rol === "taller" && (
        <details className="text-sm">
          <summary className="cursor-pointer text-foreground-muted hover:text-foreground">Corregir el conteo del almacén</summary>
          <form action={ajustarStockAction} className="flex flex-wrap items-center gap-2 mt-2">
            <input type="hidden" name="piezaId" value={pieza.id} />
            <input name="cantidadNueva" type="number" min={0} defaultValue={almacen} className="input w-20 text-sm" />
            <input name="observacion" placeholder="Motivo (ej. inventario)" className="input text-sm w-56" />
            <button type="submit" className="text-sm text-accent hover:underline">
              Guardar conteo
            </button>
          </form>
        </details>
      )}

      <p className="text-xs text-foreground-muted">
        Para editar los datos de la pieza (plano, material, hoja de ruta):{" "}
        <Link href={`/maestros/pieza/${pieza.id}`} className="text-accent hover:underline">
          Maestros →
        </Link>
      </p>
    </div>
  );
}

function Dato({ label, value, destacado }: { label: string; value: number; destacado?: boolean }) {
  return (
    <div className={`bg-surface border rounded-lg px-3 py-2 ${destacado ? "border-accent" : "border-border"}`}>
      <div className="text-xs text-foreground-muted">{label}</div>
      <div className="text-lg font-semibold tabular-nums">{value}</div>
    </div>
  );
}
