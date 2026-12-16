import type { Parada, RegistroOperacion } from "@/lib/db/schema";

/**
 * Tiempos de una operación, separados (comentario del cliente, 16/12): cuánto fue setup, cuánto fabricación y cuánto
 * parada. `registro_operacion.duracion_seg` es de punta a punta (incluye las paradas, también la noche si el operario
 * dejó la tarea en pausa), así que nunca se muestra solo como tiempo trabajado.
 */
export type ResumenOperacion = {
  usuarioIds: string[];
  /** Trabajado, sin paradas ni noches. null = no hubo. */
  setupSeg: number | null;
  fabricacionSeg: number | null;
  paradasSeg: number;
  /** Setup + fabricación + paradas. Lo que pasa entre "Fin del día" y "Seguir" no entra en ningún lado. */
  totalSeg: number | null;
  paradas: Parada[];
  /** Hay un registro sin cerrar: los tiempos van hasta ahora. */
  enCurso: boolean;
};

/**
 * Motivo de la tablet para irse y seguir otro día (16/12). Se guarda como una parada más, así el tiempo se descuenta
 * del trabajo, pero no es una parada: no se lista ni suma en paradas, en el total ni en Indicadores.
 */
export const FIN_DEL_DIA = "fin-del-dia";

const segundos = (desde: Date, hasta: Date) => Math.max(0, Math.round((hasta.getTime() - desde.getTime()) / 1000));

export const duracionParada = (p: Pick<Parada, "inicio" | "fin" | "duracionSeg">, ahora = new Date()) => p.duracionSeg ?? segundos(p.inicio, p.fin ?? ahora);

/** Junta todos los registros de cada operación (setup + fabricación, o más de un turno). */
export function resumirHistorialPorOperacion(historial: { registro: RegistroOperacion; paradas: Parada[] }[], ahora = new Date()): Map<string, ResumenOperacion> {
  const resumen = new Map<string, ResumenOperacion>();
  for (const { registro, paradas } of historial) {
    const r: ResumenOperacion = resumen.get(registro.operacionId) ?? { usuarioIds: [], setupSeg: null, fabricacionSeg: null, paradasSeg: 0, totalSeg: null, paradas: [], enCurso: false };
    if (!r.usuarioIds.includes(registro.usuarioId)) r.usuarioIds.push(registro.usuarioId);
    // Un paso de Compras se cierra sin duración: no es tiempo de nadie.
    const bruto = registro.fin ? registro.duracionSeg : segundos(registro.inicio, ahora);
    if (bruto !== null) {
      const suma = (ps: Parada[]) => ps.reduce((n, p) => n + duracionParada(p, ahora), 0);
      const enPlanta = bruto - Math.min(bruto, suma(paradas.filter((p) => p.tipoParadaId === FIN_DEL_DIA)));
      const parado = Math.min(enPlanta, suma(paradas.filter((p) => p.tipoParadaId !== FIN_DEL_DIA)));
      if (registro.tipo === "setup") r.setupSeg = (r.setupSeg ?? 0) + enPlanta - parado;
      else r.fabricacionSeg = (r.fabricacionSeg ?? 0) + enPlanta - parado;
      r.paradasSeg += parado;
      r.totalSeg = (r.totalSeg ?? 0) + enPlanta;
    }
    r.paradas.push(...paradas.filter((p) => p.tipoParadaId !== FIN_DEL_DIA));
    if (!registro.fin) r.enCurso = true;
    resumen.set(registro.operacionId, r);
  }
  return resumen;
}
