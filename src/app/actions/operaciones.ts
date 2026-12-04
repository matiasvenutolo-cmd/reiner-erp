"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "@/lib/revalidar";
import { getUsuarioActual } from "@/lib/session";
import { puedeEditarMaestros } from "@/lib/permisos";
import { asignarTipoOperacion, crearCentro, renombrarCentro, eliminarCentro, crearProceso, renombrarProceso, eliminarProceso } from "@/lib/data/operaciones";

// Procesos y centros son maestros: sólo ingeniería (ver src/lib/permisos.ts).
async function exigirEditorMaestros() {
  const usuario = await getUsuarioActual();
  if (!puedeEditarMaestros(usuario.rol)) throw new Error("No tenés permiso para modificar maestros.");
}

function revalidar() {
  for (const ruta of ["/operaciones", "/planificacion", "/centros-trabajo", "/taller", "/tercerizados", "/maestros", "/usuarios"]) {
    revalidatePath(ruta, "layout");
  }
}

async function correr(fn: () => Promise<void>) {
  await exigirEditorMaestros();
  try {
    await fn();
  } catch (e) {
    redirect(`/operaciones?error=${encodeURIComponent(e instanceof Error ? e.message : "No se pudo guardar.")}`);
  }
  revalidar();
}

export async function asignarTipoOperacionAction(formData: FormData) {
  await correr(() => asignarTipoOperacion(String(formData.get("procesoId") ?? ""), String(formData.get("destino") ?? "")));
}

export async function crearCentroAction(formData: FormData) {
  await correr(() => crearCentro(String(formData.get("nombre") ?? "")));
}

export async function renombrarCentroAction(formData: FormData) {
  await correr(() => renombrarCentro(String(formData.get("id") ?? ""), String(formData.get("nombre") ?? "")));
}

export async function eliminarCentroAction(formData: FormData) {
  await correr(() => eliminarCentro(String(formData.get("id") ?? "")));
}

export async function crearProcesoAction(formData: FormData) {
  await correr(() => crearProceso(String(formData.get("nombre") ?? ""), String(formData.get("destino") ?? "")));
}

export async function renombrarProcesoAction(formData: FormData) {
  await correr(() => renombrarProceso(String(formData.get("id") ?? ""), String(formData.get("nombre") ?? "")));
}

export async function eliminarProcesoAction(formData: FormData) {
  await correr(() => eliminarProceso(String(formData.get("id") ?? "")));
}
