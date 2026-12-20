import Link from "next/link";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { otMaquina, usuario } from "@/lib/db/schema";
import { getCierreOrden } from "@/lib/data/armado";
import { getUsuarioActual } from "@/lib/session";
import { registrarControlArmadoAction, guardarObservacionesCierreAction, marcarEntregadaAction } from "@/app/actions/armado";
import { ConfirmarBoton } from "@/components/ui/ConfirmarBoton";
import { hoyISO } from "@/lib/fecha";

const fecha = (d: Date) => d.toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Argentina/Buenos_Aires" });

/**
 * Fallas 26/11 — Cierre de la orden (checkout). Cuando todas las piezas están terminadas, el jefe de planta registra
 * el control final: armado y funcionamiento de cada conjunto o, en una orden de una pieza, el control de calidad
 * final. Con OK el conjunto entra a Productos terminados (y sus piezas salen del stock); con todo OK la orden queda
 * terminada. Queda quién lo hizo y cuándo.
 */
export async function CierreOrden({ otMaquinaId, puedeRegistrar }: { otMaquinaId: string; puedeRegistrar: boolean }) {
  const c = await getCierreOrden(otMaquinaId);
  if (!c.listo && !c.conjuntos.some((x) => x.controles.length)) return null;
  const titulo = c.esPieza ? "Control de calidad final" : "Armado y funcionamiento";
  const [[m], jefes, yo] = await Promise.all([
    db.select({ obs: otMaquina.observacionesCierre, estado: otMaquina.estadoProyecto, destino: otMaquina.destino, entregadaAt: otMaquina.entregadaAt, entregadaPor: usuario.nombre }).from(otMaquina).leftJoin(usuario, eq(usuario.id, otMaquina.entregadaPorId)).where(eq(otMaquina.id, otMaquinaId)),
    db.select({ nombre: usuario.nombre }).from(usuario).where(eq(usuario.rol, "taller")),
    getUsuarioActual(),
  ]);
  const quienCierra = jefes.length ? `${jefes.map((j) => j.nombre).join(" o ")} (jefe de planta)` : "el jefe de planta";
  const pendientes = c.conjuntos.filter((x) => !x.ok).length;
  // Comentarios 20/12: la entrega la marca el jefe de planta o dirección; una orden para stock no se entrega.
  const puedeEntregar = m?.estado === "terminado" && m.destino !== "stock" && (yo.rol === "taller" || yo.rol === "direccion");
  const fechaCorta = (iso: string) => iso.split("-").reverse().join("/");
  return (
    <section className={`tarjeta p-5 space-y-4 ${c.completo ? "" : "border-accent"}`}>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Cierre de la orden</h2>
          {/* Comentarios 03/12: lista de partes (planos y revisiones) para el registro interno y la trazabilidad. */}
          <Link href={`/proyectos/${otMaquinaId}/lista-de-partes`} className="btn-secundario btn-sm">
            {c.completo ? "Imprimir lista de partes" : "Imprimir lista de partes (no cierra la orden)"}
          </Link>
        </div>
        <p className="text-sm text-foreground-muted">
          {c.completo
            ? m?.estado === "entregado" && m.entregadaAt
              ? `Orden cerrada y entregada el ${fechaCorta(m.entregadaAt)}${m.entregadaPor ? ` (marcó ${m.entregadaPor})` : ""}.`
              : "Orden cerrada: el control final está registrado."
            : c.esPieza
              ? `Todas las piezas están terminadas. Para cerrar la orden, ${quienCierra} registra abajo el control de calidad final con resultado OK.`
              : `Todas las piezas están terminadas. Para cerrar la orden, ${quienCierra} registra abajo el control final de armado y funcionamiento con resultado OK: el conjunto entra a Productos terminados y la orden pasa a Terminadas.`}
        </p>
      </div>
      <ul className="space-y-3">
        {c.conjuntos.map((x) => (
          <li key={x.otConjuntoId} className="border border-border rounded-lg p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">
                {c.esPieza ? titulo : `${x.codigo} ${x.nombre} · ${titulo}`}
              </span>
              {x.ok ? <span className="badge-estado bg-verde text-white">{c.esPieza ? "OK" : "Funciona OK"}</span> : !x.terminado && <span className="badge-estado bg-gris-bg text-gris-fg">Faltan piezas</span>}
            </div>
            {x.controles.length > 0 && (
              <ul className="text-sm space-y-0.5">
                {x.controles.map((k) => (
                  <li key={k.id} className={k.resultado === "ok" ? "text-verde-fg" : "text-rojo-fg"}>
                    {k.resultado === "ok" ? "OK" : "NO OK"} · {k.revisadoPorNombre} · {fecha(k.fecha)}
                    {k.observacion ? ` — ${k.observacion}` : ""}
                  </li>
                ))}
              </ul>
            )}
            {!x.ok && x.terminado && (puedeRegistrar ? (
              <form action={registrarControlArmadoAction} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="otMaquinaId" value={otMaquinaId} />
                <input type="hidden" name="otConjuntoId" value={x.otConjuntoId} />
                <label className="text-sm">
                  Resultado
                  <select name="resultado" required defaultValue="" className="input block mt-0.5">
                    <option value="" disabled>
                      Elegí…
                    </option>
                    <option value="ok">{c.esPieza ? "OK" : "Funciona OK"}</option>
                    <option value="no_ok">NO OK</option>
                  </select>
                </label>
                <label className="text-sm flex-1 min-w-48">
                  Observación
                  <textarea name="observacion" rows={2} placeholder="Qué se controló, qué se encontró" className="input block mt-0.5 w-full" />
                </label>
                <ConfirmarBoton className="btn" mensaje={pendientes === 1 ? "¿Registrar el control final? Con OK la orden se cierra y pasa a Terminadas." : "¿Registrar el control final de este conjunto? La orden se cierra cuando todos tengan OK."}>
                  {pendientes === 1 ? "Registrar control y cerrar la orden" : "Registrar control"}
                </ConfirmarBoton>
              </form>
            ) : (
              <p className="text-sm text-foreground-muted">La orden la cierra {quienCierra} registrando acá el control final. Imprimir la lista de partes no la cierra.</p>
            ))}
          </li>
        ))}
      </ul>

      {/* Comentarios 20/12: observaciones generales del cierre, impresas en la lista de partes. */}
      {puedeRegistrar ? (
        <form action={guardarObservacionesCierreAction} className="space-y-2">
          <input type="hidden" name="otMaquinaId" value={otMaquinaId} />
          <label className="text-sm font-medium block">
            Observaciones del cierre
            <textarea name="observaciones" rows={3} defaultValue={m?.obs ?? ""} placeholder="Lo que haya que dejar anotado de esta orden. Sale en la lista de partes impresa." className="input block mt-1 w-full font-normal" />
          </label>
          <button type="submit" className="btn-secundario btn-sm">
            Guardar observaciones
          </button>
        </form>
      ) : (
        m?.obs && (
          <div className="text-sm">
            <div className="font-medium">Observaciones del cierre</div>
            <p className="whitespace-pre-line text-foreground-muted">{m.obs}</p>
          </div>
        )
      )}

      {puedeEntregar && (
        <form action={marcarEntregadaAction} className="flex flex-wrap items-end gap-2 border-t border-border pt-4">
          <input type="hidden" name="otMaquinaId" value={otMaquinaId} />
          <label className="text-sm">
            Fecha de entrega
            <input type="date" name="fecha" required defaultValue={hoyISO()} max={hoyISO()} className="input block mt-0.5" />
          </label>
          <ConfirmarBoton className="btn" mensaje="¿Marcar la orden como entregada? Lo que está en Productos terminados reservado para esta orden sale del stock. No se puede deshacer.">
            Marcar como entregada
          </ConfirmarBoton>
        </form>
      )}
    </section>
  );
}
