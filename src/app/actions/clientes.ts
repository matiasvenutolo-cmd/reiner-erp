"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "@/lib/revalidar";
import { getUsuarioDeServicio } from "@/lib/session";
import { CAMPOS_CLIENTE, actualizarCliente, crearFichaCliente, eliminarCliente, type DatosCliente } from "@/lib/data/clientes";

/** Fichero de clientes (30/12). El nombre se ve en órdenes, stock e informes: al cambiarlo se refresca todo. */
const refrescar = () => revalidatePath("/", "layout");

const mensaje = (e: unknown) => (e instanceof Error ? e.message : "No se pudo guardar.");

/** Alta (sin `id`) o edición. El error vuelve como texto para mostrarlo sin perder lo escrito. */
export async function guardarClienteAction(fd: FormData): Promise<{ error?: string }> {
  await getUsuarioDeServicio();
  const t = (k: string) => String(fd.get(k) ?? "");
  const datos = { razonSocial: t("razonSocial"), ...Object.fromEntries(CAMPOS_CLIENTE.map((c) => [c, t(c)])) } as DatosCliente;
  let id = t("id");
  const nuevo = !id;
  try {
    if (nuevo) id = await crearFichaCliente(datos);
    else await actualizarCliente(id, datos);
  } catch (e) {
    return { error: mensaje(e) };
  }
  refrescar();
  redirect(`/servicio-tecnico/clientes/${id}?ok=${encodeURIComponent(nuevo ? "Cliente dado de alta." : "Datos guardados.")}`);
}

export async function eliminarClienteAction(fd: FormData) {
  await getUsuarioDeServicio();
  const id = String(fd.get("id") ?? "");
  try {
    await eliminarCliente(id);
  } catch (e) {
    redirect(`/servicio-tecnico/clientes/${id}?error=${encodeURIComponent(mensaje(e))}`);
  }
  refrescar();
  redirect(`/servicio-tecnico/clientes?ok=${encodeURIComponent("Cliente eliminado.")}`);
}
