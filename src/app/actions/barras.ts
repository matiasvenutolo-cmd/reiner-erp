"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "@/lib/revalidar";
import { getUsuarioDePlanta } from "@/lib/session";
import { cargarBarras, configurarTipoBarra, corregirBarra, crearTipoBarra, deshacerMovimientoBarra, quitarTipoBarra } from "@/lib/data/barras";

/** Barras por metro desde Stock → Materia prima (la tablet usa usarBarraAction, en operario.ts). */
const t = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const n = (fd: FormData, k: string) => (t(fd, k) === "" ? NaN : Number(t(fd, k).replace(",", ".")));

async function correr(fd: FormData, fn: (usuarioId: string) => Promise<string>) {
  const u = await getUsuarioDePlanta();
  let q: string;
  try {
    if (u.rol === "operario") throw new Error("No autorizado.");
    q = `ok=${encodeURIComponent(await fn(u.id))}`;
  } catch (e) {
    q = `error=${encodeURIComponent(e instanceof Error ? e.message : "No se pudo guardar.")}`;
  }
  for (const r of ["/stock", "/taller"]) revalidatePath(r, "layout");
  revalidatePath("/gestion");
  revalidatePath("/compras");
  // `tipo` deja abierta la tarjeta en la que se estaba trabajando.
  redirect(`/stock/materia-prima?${q}${t(fd, "tipoId") ? `&tipo=${encodeURIComponent(t(fd, "tipoId"))}` : ""}`);
}

export async function crearTipoBarraAction(fd: FormData) {
  await correr(fd, async () => {
    await crearTipoBarra({ material: t(fd, "material"), diametroMm: n(fd, "diametroMm") });
    return "Tipo de barra agregado. Cargale las barras que tenés.";
  });
}

export async function configurarTipoBarraAction(fd: FormData) {
  await correr(fd, async () => {
    await configurarTipoBarra(t(fd, "tipoId"), { puntoReordenM: t(fd, "puntoReordenM") === "" ? 0 : n(fd, "puntoReordenM"), recorteMinMm: n(fd, "recorteMinMm") });
    return "Punto de reorden y recorte mínimo guardados.";
  });
}

export async function quitarTipoBarraAction(fd: FormData) {
  await correr(fd, async () => {
    await quitarTipoBarra(t(fd, "tipoId"));
    return "Tipo de barra quitado de la lista.";
  });
}

export async function cargarBarrasAction(fd: FormData) {
  await correr(fd, async (usuarioId) => {
    const c = await cargarBarras({ tipoId: t(fd, "tipoId"), cantidad: n(fd, "cantidad"), largoMm: n(fd, "largoMm"), usuarioId });
    return c.length === 1 ? `Barra cargada: marcala con el código ${c[0]}.` : `${c.length} barras cargadas: marcalas con los códigos ${c[0]} a ${c.at(-1)}.`;
  });
}

export async function corregirBarraAction(fd: FormData) {
  await correr(fd, (usuarioId) => corregirBarra({ barraId: t(fd, "barraId"), largoMm: n(fd, "largoMm"), usuarioId }));
}

export async function deshacerMovimientoBarraAction(fd: FormData) {
  await correr(fd, () => deshacerMovimientoBarra(t(fd, "movimientoId")));
}
