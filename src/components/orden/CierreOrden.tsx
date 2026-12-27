import Link from "next/link";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { otMaquina, usuario } from "@/lib/db/schema";
import { getCierreOrden } from "@/lib/data/armado";
import { getUsuarioActual } from "@/lib/session";
import { marcarEntregadaAction } from "@/app/actions/armado";
import { ConfirmarBoton } from "@/components/ui/ConfirmarBoton";
import { FormCierre } from "./FormCierre";
import { hoyISO } from "@/lib/fecha";

const fecha = (d: Date) => d.toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Argentina/Buenos_Aires" });
const fechaCorta = (iso: string) => iso.split("-").reverse().join("/");

function Paso({ n, titulo, estado, children }: { n: number; titulo: string; estado: "hecho" | "ahora" | "despues"; children?: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        className={`shrink-0 w-7 h-7 rounded-full grid place-items-center text-sm font-bold ${estado === "hecho" ? "bg-verde text-white" : estado === "ahora" ? "bg-accent text-accent-foreground" : "bg-surface-muted text-foreground-muted"}`}
        aria-hidden
      >
        {estado === "hecho" ? "✓" : n}
      </span>
      <div className="flex-1 min-w-0 space-y-2 pb-1">
        <h3 className={`font-semibold leading-7 ${estado === "despues" ? "text-foreground-muted" : ""}`}>{titulo}</h3>
        {children}
      </div>
    </li>
  );
}

/**
 * Cierre de la orden, en pasos (reunión 23/12): cada uno habilita el siguiente.
 *   1. Control de armado y observación → al registrarlo con todo OK la orden queda Terminada.
 *   2. Imprimir la lista de partes, ya con el control y la observación.
 *   3. Marcar la entrega con su fecha, ese día u otro → Entregada.
 * El control lo registra sólo el jefe de planta (fallas 26/11). Con OK el conjunto entra a Productos terminados.
 */
export async function CierreOrden({ otMaquinaId, puedeRegistrar }: { otMaquinaId: string; puedeRegistrar: boolean }) {
  const c = await getCierreOrden(otMaquinaId);
  if (!c.listo && !c.conjuntos.some((x) => x.controles.length)) return null;
  const [[m], jefes, yo] = await Promise.all([
    db
      .select({ obs: otMaquina.observacionesCierre, estado: otMaquina.estadoProyecto, destino: otMaquina.destino, cerradaAt: otMaquina.listaPartesAt, entregadaAt: otMaquina.entregadaAt, entregadaPor: usuario.nombre })
      .from(otMaquina)
      .leftJoin(usuario, eq(usuario.id, otMaquina.entregadaPorId))
      .where(eq(otMaquina.id, otMaquinaId)),
    db.select({ nombre: usuario.nombre }).from(usuario).where(eq(usuario.rol, "taller")),
    getUsuarioActual(),
  ]);
  if (!m) return null;
  const quienCierra = jefes.length ? `${jefes.map((j) => j.nombre).join(" o ")} (jefe de planta)` : "el jefe de planta";
  const cerrada = m.estado === "terminado" || m.estado === "entregado";
  const entregada = m.estado === "entregado";
  const paraStock = m.destino === "stock";
  const porControlar = c.conjuntos.filter((x) => !x.ok && x.terminado);
  const conControles = c.conjuntos.filter((x) => x.controles.length > 0);
  const nControles = c.conjuntos.reduce((n, x) => n + x.controles.length, 0);
  const puedeEntregar = yo.rol === "taller" || yo.rol === "direccion";
  const titulo = c.esPieza ? "Control de calidad final" : "Control de armado y funcionamiento";
  const nombreDe = (x: (typeof c.conjuntos)[number]) => (c.esPieza ? titulo : `${x.codigo} ${x.nombre}`);

  return (
    <section className={`tarjeta p-5 space-y-4 ${cerrada ? "" : "border-accent"}`}>
      <h2 className="text-lg font-semibold">Cierre de la orden</h2>
      <ol className="space-y-4">
        <Paso n={1} titulo={cerrada ? titulo : `${titulo} y observación de cierre`} estado={cerrada ? "hecho" : "ahora"}>
          {conControles.length > 0 && (
            <ul className="text-sm space-y-1">
              {conControles.flatMap((x) =>
                x.controles.map((k) => (
                  <li key={k.id}>
                    <span className={`badge-estado ${k.resultado === "ok" ? "bg-verde-bg text-verde-fg" : "bg-rojo-bg text-rojo-fg"}`}>{k.resultado === "ok" ? (c.esPieza ? "OK" : "Funciona OK") : "NO OK"}</span>{" "}
                    {!c.esPieza && `${nombreDe(x)} · `}
                    <span className="text-foreground-muted">
                      {k.revisadoPorNombre} · {fecha(k.fecha)}
                    </span>
                    {k.observacion ? ` — ${k.observacion}` : ""}
                  </li>
                )),
              )}
            </ul>
          )}
          {cerrada ? (
            // En las órdenes cerradas antes del 23/12 la observación pudo quedar en el control: ya se ve arriba.
            (m.obs || !c.conjuntos.some((x) => x.controles.some((k) => k.observacion))) && (
              <div className="text-sm">
                <div className="font-medium">Observación de cierre</div>
                <p className={`whitespace-pre-line ${m.obs ? "" : "text-foreground-muted"}`}>{m.obs || "Sin observaciones."}</p>
              </div>
            )
          ) : puedeRegistrar && porControlar.length > 0 ? (
            <FormCierre
              key={nControles}
              otMaquinaId={otMaquinaId}
              clave={`${otMaquinaId}:${nControles}`}
              conjuntos={porControlar.map((x) => ({ otConjuntoId: x.otConjuntoId, nombre: nombreDe(x) }))}
              esPieza={c.esPieza}
              faltanOtros={c.conjuntos.some((x) => !x.terminado)}
              observacionGuardada={m.obs ?? ""}
            />
          ) : (
            <p className="text-sm text-foreground-muted">
              {porControlar.length > 0 ? `Las piezas están terminadas. La orden la cierra ${quienCierra}, registrando acá el control final.` : "Faltan terminar piezas de los otros conjuntos."}
            </p>
          )}
        </Paso>

        <Paso n={2} titulo="Imprimir la lista de partes" estado={cerrada ? "ahora" : "despues"}>
          {cerrada ? (
            <Link href={`/proyectos/${otMaquinaId}/lista-de-partes`} className={entregada ? "btn-secundario" : "btn"}>
              Imprimir lista de partes
            </Link>
          ) : (
            <p className="text-sm text-foreground-muted">Se habilita al cerrar la orden: sale con el control y la observación.</p>
          )}
        </Paso>

        <Paso n={3} titulo={paraStock ? "Entrega" : entregada ? "Entregada" : "Marcar la entrega"} estado={entregada || (cerrada && paraStock) ? "hecho" : cerrada ? "ahora" : "despues"}>
          {paraStock ? (
            <p className="text-sm text-foreground-muted">Es una orden para stock: no lleva entrega, lo fabricado queda en Productos terminados.</p>
          ) : entregada ? (
            <p className="text-sm">
              Entregada el <b>{m.entregadaAt ? fechaCorta(m.entregadaAt) : "—"}</b>
              {m.entregadaPor ? ` · la marcó ${m.entregadaPor}` : ""}
            </p>
          ) : !cerrada ? (
            <p className="text-sm text-foreground-muted">Se habilita al cerrar la orden. Puede ser el mismo día u otro.</p>
          ) : puedeEntregar ? (
            <form action={marcarEntregadaAction} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="otMaquinaId" value={otMaquinaId} />
              <label className="text-sm">
                Fecha de entrega
                <input type="date" name="fecha" required defaultValue={hoyISO()} max={hoyISO()} className="input block mt-0.5" />
              </label>
              <ConfirmarBoton className="btn" mensaje="¿Marcar la orden como entregada? Lo que está en Productos terminados reservado para esta orden sale del stock. No se puede deshacer.">
                Marcar como entregada
              </ConfirmarBoton>
              <p className="text-sm text-foreground-muted basis-full">Si todavía no salió, dejala así: queda Terminada y la entrega se marca otro día desde acá.</p>
            </form>
          ) : (
            <p className="text-sm text-foreground-muted">Terminada, sin entregar. La entrega la marca {quienCierra} o dirección.</p>
          )}
        </Paso>
      </ol>
    </section>
  );
}
