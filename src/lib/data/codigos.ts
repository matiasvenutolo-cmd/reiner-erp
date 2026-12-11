import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { otMaquina } from "@/lib/db/schema";

/**
 * Comentarios 11/12 — numeración automática de las órdenes sueltas (de pieza, de conjunto, repuestos, para stock):
 * OTS + correlativo de 4 cifras (OTS0001, OTS0002…). Las de máquina siguen siendo OTM + número de serie. Las
 * órdenes anteriores conservan su código.
 */
export async function siguienteCodigoSuelta(): Promise<string> {
  const [fila] = await db
    .select({ max: sql<number>`coalesce(max(substring(${otMaquina.codigo} from 4)::int), 0)` })
    .from(otMaquina)
    .where(sql`${otMaquina.codigo} ~ '^OTS[0-9]{4,}$'`);
  return `OTS${String(Number(fila?.max ?? 0) + 1).padStart(4, "0")}`;
}
