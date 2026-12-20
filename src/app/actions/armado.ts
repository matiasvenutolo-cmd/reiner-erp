"use server";

import { revalidatePath } from "@/lib/revalidar";
import { redirect } from "next/navigation";
import { getUsuarioDePlanta } from "@/lib/session";
import { registrarControlArmado, guardarObservacionesCierre, marcarEntregada } from "@/lib/data/armado";

export async function registrarControlArmadoAction(formData: FormData) {
  const usuario = await getUsuarioDePlanta();
  // Fallas 26/11: el cierre (control final) lo registra sólo el jefe de planta, no los operarios.
  if (usuario.rol !== "taller") throw new Error("El cierre de la orden lo registra el jefe de planta.");

  const otMaquinaId = String(formData.get("otMaquinaId") ?? "");
  const otConjuntoId = String(formData.get("otConjuntoId") ?? "");
  const procedimientoId = String(formData.get("procedimientoId") ?? "") || undefined;
  const resultado = String(formData.get("resultado") ?? "");
  const observacion = String(formData.get("observacion") ?? "").trim();

  if (!otMaquinaId || !otConjuntoId || (resultado !== "ok" && resultado !== "no_ok")) {
    throw new Error("Faltan datos o el resultado es inválido.");
  }

  await registrarControlArmado({
    otConjuntoId,
    procedimientoId,
    resultado,
    observacion: observacion || undefined,
    usuarioId: usuario.id,
  });
  revalidatePath(`/ot/${otMaquinaId}`);
  // Con el armado OK el conjunto entra a Productos terminados (tanda 2, 05/11).
  revalidatePath("/stock", "layout");
  revalidatePath(`/proyectos/${otMaquinaId}`);
  revalidatePath("/proyectos");
  redirect(`/proyectos/${otMaquinaId}?ok=${encodeURIComponent(resultado === "ok" ? "Control final registrado: OK." : "Control final registrado: NO OK.")}`);
}

/** Comentarios 20/12 — observaciones del cierre: las carga quien cierra la orden (el jefe de planta). */
export async function guardarObservacionesCierreAction(formData: FormData) {
  const usuario = await getUsuarioDePlanta();
  const otMaquinaId = String(formData.get("otMaquinaId") ?? "");
  if (usuario.rol !== "taller") redirect(`/proyectos/${otMaquinaId}?error=${encodeURIComponent("Las observaciones del cierre las carga el jefe de planta.")}`);
  await guardarObservacionesCierre(otMaquinaId, String(formData.get("observaciones") ?? ""));
  revalidatePath(`/proyectos/${otMaquinaId}`);
  redirect(`/proyectos/${otMaquinaId}?ok=${encodeURIComponent("Observaciones del cierre guardadas.")}`);
}

/** Comentarios 20/12 — «Marcar como entregada»: jefe de planta o dirección. */
export async function marcarEntregadaAction(formData: FormData) {
  const usuario = await getUsuarioDePlanta();
  const otMaquinaId = String(formData.get("otMaquinaId") ?? "");
  if (usuario.rol !== "taller" && usuario.rol !== "direccion") redirect(`/proyectos/${otMaquinaId}?error=${encodeURIComponent("La entrega la marca el jefe de planta o dirección.")}`);
  let r: { conjuntos: number; piezas: number };
  try {
    r = await marcarEntregada(otMaquinaId, String(formData.get("fecha") ?? ""), usuario.id);
  } catch (e) {
    redirect(`/proyectos/${otMaquinaId}?error=${encodeURIComponent(e instanceof Error ? e.message : "No se pudo marcar la entrega.")}`);
  }
  revalidatePath(`/proyectos/${otMaquinaId}`);
  revalidatePath("/proyectos");
  revalidatePath("/stock", "layout");
  const sale = [r.conjuntos ? `${r.conjuntos} ${r.conjuntos === 1 ? "conjunto" : "conjuntos"}` : "", r.piezas ? `${r.piezas} ${r.piezas === 1 ? "pieza" : "piezas"}` : ""].filter(Boolean).join(" y ");
  redirect(`/proyectos/${otMaquinaId}?ok=${encodeURIComponent(`Orden entregada.${sale ? ` Salieron del stock ${sale}.` : ""}`)}`);
}
