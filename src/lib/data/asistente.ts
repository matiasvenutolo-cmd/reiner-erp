/** Reunión 23/12 — Asistente de órdenes: las piezas de un borrador y lo que lleva según lo contestado. */
import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { configuracion, conjunto, grupoSeleccion, pieza, piezaConfiguracion } from "@/lib/db/schema";
import type { OrdenBorrador } from "@/lib/db/schema";
import { resolverAsistente, type ItemAsistente } from "@/lib/asistente";

export type PiezaAsistente = ItemAsistente & {
  nombre: string;
  material: string | null;
  revision: string | null;
  cantidad: number;
  conjuntoCodigo: string;
  conjuntoNombre: string;
  grupoNombre: string | null;
};

export type PedidoAsistente = Pick<OrdenBorrador, "tipo" | "configuracionId" | "conjuntoId" | "excluidas" | "eleccion">;

/** Una pieza suelta no pasa por el asistente: no hay nada para elegir. */
export const usaAsistente = (b: Pick<OrdenBorrador, "tipo" | "configuracionId">) => b.tipo !== "pieza" && !!b.configuracionId;

/** Lo que hay que preguntar, lo que lleva y lo que queda afuera, con los maestros de este momento. */
export async function resolverPedido(b: PedidoAsistente) {
  const cfgId = b.configuracionId ?? "";
  const [[cfg], filas] = await Promise.all([
    db.select({ modeloId: configuracion.modeloId }).from(configuracion).where(eq(configuracion.id, cfgId)),
    db
      .select({
        id: pieza.id,
        codigo: pieza.codigo,
        nombre: pieza.nombre,
        variante: pieza.variante,
        material: pieza.material,
        revision: pieza.revision,
        tamano: pieza.tamano,
        instrumentacion: pieza.instrumentacion,
        grupoId: pieza.grupoId,
        opcion: pieza.opcion,
        grupoNombre: grupoSeleccion.nombre,
        opcional: piezaConfiguracion.opcional,
        cantidad: piezaConfiguracion.cantidadNecesaria,
        conjuntoId: conjunto.id,
        conjuntoCodigo: conjunto.codigo,
        conjuntoNombre: conjunto.nombre,
        conjuntoOpcional: conjunto.opcional,
      })
      .from(piezaConfiguracion)
      .innerJoin(pieza, eq(pieza.id, piezaConfiguracion.piezaId))
      .innerJoin(conjunto, eq(conjunto.id, pieza.conjuntoId))
      .leftJoin(grupoSeleccion, eq(grupoSeleccion.id, pieza.grupoId))
      .where(and(eq(piezaConfiguracion.configuracionId, cfgId), isNull(piezaConfiguracion.archivadaAt), b.tipo === "conjunto" ? eq(pieza.conjuntoId, b.conjuntoId ?? "") : undefined))
      .orderBy(asc(conjunto.codigo), asc(pieza.codigo), asc(pieza.variante)),
  ]);
  // Lo destildado a mano en el paso 1 (conjuntos alternativos de la RD).
  const quitadas = new Set(b.excluidas ?? []);
  const items: PiezaAsistente[] = filas.filter((p) => !quitadas.has(p.id));
  const opciones = { conModelo: cfg?.modeloId === "PS", esMaquina: b.tipo === "maquina" };
  return { ...resolverAsistente(items, b.eleccion ?? {}, opciones), items, opciones };
}
export type PedidoResuelto = Awaited<ReturnType<typeof resolverPedido>>;
