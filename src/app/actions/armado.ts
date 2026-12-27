"use server";

import { revalidatePath } from "@/lib/revalidar";
import { redirect } from "next/navigation";
import { getUsuarioDePlanta } from "@/lib/session";
import { registrarCierre, marcarEntregada } from "@/lib/data/armado";

/**
 * Reunión 23/12 — un solo formulario: el resultado de cada conjunto (`resultado__<otConjuntoId>`) y una observación.
 * Con todo OK la orden se cierra y se ofrece imprimir la lista de partes.
 */
export async function registrarControlArmadoAction(formData: FormData) {
  const usuario = await getUsuarioDePlanta();
  const otMaquinaId = String(formData.get("otMaquinaId") ?? "");
  let q: string;
  try {
    // Fallas 26/11: el cierre (control final) lo registra sólo el jefe de planta, no los operarios.
    if (usuario.rol !== "taller") throw new Error("El cierre de la orden lo registra el jefe de planta.");
    const resultados = [...formData.entries()]
      .filter(([k]) => k.startsWith("resultado__"))
      .map(([k, v]) => ({ otConjuntoId: k.slice("resultado__".length), resultado: String(v) as "ok" | "no_ok" }));
    const { cerrada } = await registrarCierre({ otMaquinaId, resultados, observacion: String(formData.get("observacion") ?? ""), usuarioId: usuario.id });
    q = `ok=${encodeURIComponent(cerrada ? "Orden cerrada: quedó Terminada. Ya podés imprimir la lista de partes." : resultados.some((r) => r.resultado === "no_ok") ? "Control registrado: NO OK. La orden sigue abierta." : "Control registrado: OK. La orden sigue abierta hasta controlar el resto.")}`;
  } catch (e) {
    q = `error=${encodeURIComponent(e instanceof Error ? e.message : "No se pudo registrar el control.")}`;
  }
  revalidatePath(`/ot/${otMaquinaId}`);
  // Con el armado OK el conjunto entra a Productos terminados (tanda 2, 05/11).
  revalidatePath("/stock", "layout");
  revalidatePath(`/proyectos/${otMaquinaId}`);
  revalidatePath("/proyectos");
  redirect(`/proyectos/${otMaquinaId}?${q}`);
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
