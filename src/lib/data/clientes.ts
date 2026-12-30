import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { cliente, ordenBorrador, otMaquina, stMaquina } from "@/lib/db/schema";
import type { Cliente } from "@/lib/db/schema";

export async function getClientes(): Promise<Cliente[]> {
  const todos = await db.select().from(cliente);
  return todos.sort((a, b) => a.razonSocial.localeCompare(b.razonSocial, "es"));
}

// ── Fichero de clientes (30/12) ──────────────────────────────────────────────

export const CAMPOS_CLIENTE = ["cuit", "contacto", "telefono", "email", "direccion", "observaciones"] as const;
export type DatosCliente = { razonSocial: string } & Record<(typeof CAMPOS_CLIENTE)[number], string>;

export type ClienteFila = Cliente & { maquinas: number };

export async function getFichero(): Promise<ClienteFila[]> {
  const [todos, porCliente] = await Promise.all([
    getClientes(),
    db.select({ id: stMaquina.clienteId, n: sql<number>`count(*)::int` }).from(stMaquina).where(eq(stMaquina.activa, true)).groupBy(stMaquina.clienteId),
  ]);
  const n = new Map(porCliente.map((x) => [x.id, Number(x.n)]));
  return todos.map((c) => ({ ...c, maquinas: n.get(c.id) ?? 0 }));
}

/** El cliente y cuántas cosas lo usan: con máquinas u órdenes (también las que están a medio armar) no se puede eliminar. */
export async function getFichaCliente(id: string): Promise<{ cliente: Cliente; ordenes: number; maquinas: number } | undefined> {
  const cuenta = sql<number>`count(*)::int`;
  const [[c], [o], [b], [m]] = await Promise.all([
    db.select().from(cliente).where(eq(cliente.id, id)),
    db.select({ n: cuenta }).from(otMaquina).where(eq(otMaquina.clienteId, id)),
    db.select({ n: cuenta }).from(ordenBorrador).where(and(eq(ordenBorrador.clienteId, id), isNull(ordenBorrador.otMaquinaId))),
    db.select({ n: cuenta }).from(stMaquina).where(eq(stMaquina.clienteId, id)),
  ]);
  return c && { cliente: c, ordenes: Number(o.n) + Number(b.n), maquinas: Number(m.n) };
}

/** Limpia los datos y rechaza un nombre vacío o el de otro cliente (dos fichas iguales partirían su historia). */
async function validar(d: DatosCliente, id?: string) {
  const razonSocial = d.razonSocial.trim().replace(/\s+/g, " ");
  if (!razonSocial) throw new Error("Falta el nombre del cliente.");
  const mismo = sql`lower(${cliente.razonSocial}) = lower(${razonSocial})`;
  const [otro] = await db.select({ nombre: cliente.razonSocial }).from(cliente).where(id ? and(mismo, ne(cliente.id, id)) : mismo);
  if (otro) throw new Error(`Ya hay un cliente que se llama ${otro.nombre}.`);
  const resto = Object.fromEntries(CAMPOS_CLIENTE.map((c) => [c, d[c].trim() || null]));
  return { razonSocial, ...resto };
}

export async function crearFichaCliente(d: DatosCliente): Promise<string> {
  const [fila] = await db.insert(cliente).values(await validar(d)).returning({ id: cliente.id });
  return fila.id;
}

export async function actualizarCliente(id: string, d: DatosCliente): Promise<void> {
  const filas = await db.update(cliente).set({ ...(await validar(d, id)), updatedAt: new Date() }).where(eq(cliente.id, id)).returning({ id: cliente.id });
  if (!filas.length) throw new Error("Ese cliente ya no existe.");
}

export async function eliminarCliente(id: string): Promise<void> {
  const f = await getFichaCliente(id);
  if (!f) throw new Error("Ese cliente ya no existe.");
  if (f.maquinas || f.ordenes) throw new Error(`${f.cliente.razonSocial} tiene máquinas u órdenes de trabajo: no se puede eliminar.`);
  await db.delete(cliente).where(eq(cliente.id, id));
}
