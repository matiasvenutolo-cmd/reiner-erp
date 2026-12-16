import { sql } from "drizzle-orm";

/**
 * Segundos trabajados de un registro: su duración menos sus paradas (16/12). Es el que va en todo promedio, total u
 * hora "real"; `duracion_seg` solo, incluye las paradas. `alias`: cómo se llama registro_operacion en la consulta
 * (va literal: en consultas de una sola tabla Drizzle escribe la columna sin la tabla y adentro de la subconsulta
 * apuntaría a la parada).
 */
export function segTrabajados(alias: "registro_operacion" | "r" = "registro_operacion") {
  const r = sql.raw(alias);
  return sql<number | null>`(case when ${r}.duracion_seg is not null then greatest(0, ${r}.duracion_seg - coalesce((select sum(pa.duracion_seg) from parada pa where pa.registro_operacion_id = ${r}.id), 0))::int end)`;
}
