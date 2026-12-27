"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "@/lib/revalidar";
import { getUsuarioDePlanta } from "@/lib/session";
import {
  actualizarDescripcionOperacion,
  actualizarProcesoOperacion,
  actualizarCentroOperacion,
  agregarOperacion,
  eliminarOperacion,
  moverOperacion,
  actualizarTipoPieza,
  actualizarStockMinimoPieza,
  crearNotaPieza,
  crearAdjuntoPieza,
  getAdjuntoPieza,
  eliminarAdjuntoPieza,
  archivoEnUso,
  getPieza,
  crearPiezaEnConjunto,
  actualizarCantidadEnConfiguracion,
  quitarPiezaDeConfiguracion,
  archivarPiezaEnConfiguracion,
  getRoutingPieza,
  marcarOpcional,
  quitarConjuntoDeConfiguracion,
  nombreCentro,
  marcarAvisoRutaVisto,
  crearConjunto,
  renombrarConjunto,
  crearMaquinaCopiando,
  renombrarMaquina,
  restaurarPiezaEnConfiguracion,
  registrarCambioPieza,
  describirOperacion,
} from "@/lib/data/maestros";
import { subirAdjunto, eliminarAdjunto } from "@/lib/blob";
import { puedeEditarMaestros } from "@/lib/permisos";
import { entrarAlPlanSolas } from "@/lib/data/entrada-plan";
import { crearEnOtroMaterial, crearGrupo, eliminarGrupo, guardarDatosPieza, guardarModelos, marcarConjuntoOpcional, ponerEnGrupo, renombrarGrupo } from "@/lib/data/ingenieria";
import { prepararCambio, decidirCambio, type CambioPreparado } from "@/lib/data/versiones";

/** Un rechazo esperable (ej. borrar un paso ya trabajado) vuelve a la ficha con el motivo, no a una pantalla de error. */
async function conErrorEnPieza(piezaId: string, fn: () => Promise<void>) {
  let error: string | null = null;
  try {
    await fn();
  } catch (e) {
    error = e instanceof Error ? e.message : "No se pudo guardar.";
  }
  if (error) redirect(`/maestros/pieza/${piezaId}?error=${encodeURIComponent(error)}`);
  revalidatePath(`/maestros/pieza/${piezaId}`);
  redirect(`/maestros/pieza/${piezaId}`); // limpia el mensaje de un intento anterior
}

/** Chequeo del lado del servidor: una server action se puede invocar aunque
 * la pantalla no muestre el formulario, así que ocultarlo no alcanza. */
async function exigirEditorMaestros() {
  const usuario = await getUsuarioDePlanta();
  if (!puedeEditarMaestros(usuario.rol)) throw new Error("No tenés permiso para modificar maestros.");
  return usuario;
}

/** Versiones (diciembre 2026): "Campo: antes → después" en el historial de la pieza, si cambió algo. */
async function anotarCambio(piezaId: string, usuarioId: string, campo: string, antes: string | null | undefined, despues: string | null | undefined) {
  if ((antes ?? "") === (despues ?? "")) return;
  // Completar un dato que faltaba no es un cambio para las órdenes; cambiar uno que ya estaba, sí (comentarios 04/12).
  await registrarCambioPieza(piezaId, usuarioId, `${campo}: ${antes || "—"} → ${despues || "—"}`, { avisarOrdenes: !!antes });
}

/**
 * Comentarios 04/12 — antes de un cambio de ingeniería: si la pieza ya está en órdenes lanzadas, se guarda la versión
 * actual y esas órdenes siguen con ella hasta que producción decida. Completar un dato que faltaba no cuenta.
 */
async function antesDeCambiar(piezaId: string, motivo: string, cambia = true): Promise<CambioPreparado> {
  if (!cambia) return { op: (id) => id, versionId: null };
  return prepararCambio(piezaId, motivo);
}

/**
 * Reunión 23/12 — los datos de la pieza se guardan juntos: código (se edita directo), versión, plano, material y
 * Modelo, que en las piezas de una máquina PS es obligatorio.
 */
export async function guardarDatosPiezaAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const t = (k: string) => String(formData.get(k) ?? "");
  const piezaId = t("piezaId");
  const volver = `/maestros/pieza/${encodeURIComponent(piezaId)}`;
  let guardados: string[];
  try {
    guardados = await guardarDatosPieza(piezaId, { codigo: t("codigo"), material: t("material"), numeroPlano: t("numeroPlano"), revision: t("revision"), tamano: t("tamano"), instrumentacion: t("instrumentacion") }, u.id);
    // Con plano y revisión, las piezas de órdenes activas que sólo esperaban eso entran solas al plan.
    if (guardados.length) await entrarAlPlanSolas({ piezaId }, u.id);
  } catch (e) {
    redirect(`${volver}?error=${msj(e, "No se pudieron guardar los datos.")}`);
  }
  revalidatePath("/maestros", "layout");
  redirect(`${volver}?ok=${encodeURIComponent(guardados.length ? `Guardado: ${guardados.join(", ").toLowerCase()}.` : "No había cambios para guardar.")}`);
}

/** Completar el Modelo de varias piezas del conjunto a la vez. */
export async function guardarModelosAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  await enConjunto(formData, async () => {
    const filas = formData.getAll("pieza").map((x) => {
      const piezaId = String(x);
      return { piezaId, tamano: String(formData.get(`tamano__${piezaId}`) ?? ""), instrumentacion: String(formData.get(`instr__${piezaId}`) ?? "") };
    });
    const n = await guardarModelos(filas, u.id);
    return `Modelo guardado en ${n} pieza${n === 1 ? "" : "s"}.`;
  });
}

// ── Reunión 23/12: conjunto opcional y grupos de selección ──────────────────

/** Hace el cambio y vuelve a la pantalla del conjunto con el resultado (o con el motivo si no se pudo). */
async function enConjunto(formData: FormData, fn: () => Promise<string>): Promise<never> {
  const volver = `/maestros/${encodeURIComponent(String(formData.get("configuracionId") ?? ""))}/${encodeURIComponent(String(formData.get("conjuntoId") ?? ""))}`;
  let mensaje: string;
  try {
    mensaje = await fn();
  } catch (e) {
    redirect(`${volver}?error=${msj(e, "No se pudo guardar.")}`);
  }
  revalidatePath("/maestros", "layout");
  redirect(`${volver}?ok=${encodeURIComponent(mensaje)}`);
}

export async function marcarConjuntoOpcionalAction(formData: FormData) {
  await exigirEditorMaestros();
  await enConjunto(formData, async () => {
    const opcional = formData.get("opcional") === "1";
    await marcarConjuntoOpcional(String(formData.get("conjuntoId") ?? ""), opcional);
    return opcional ? "Conjunto opcional: al pedir la máquina se pregunta si lo lleva." : "Conjunto fijo: va siempre en la máquina.";
  });
}

export async function crearGrupoAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  await enConjunto(formData, async () => {
    const piezaIds = formData.getAll("opcion").map(String);
    await crearGrupo({ conjuntoId: String(formData.get("conjuntoId") ?? ""), nombre: String(formData.get("nombre") ?? ""), piezaIds }, u.id);
    return piezaIds.length > 1 ? "Grupo creado: al pedir la máquina se elige una de sus opciones." : "Grupo creado. Agregale sus opciones: con dos o más, el sistema pregunta cuál lleva.";
  });
}

export async function renombrarGrupoAction(formData: FormData) {
  await exigirEditorMaestros();
  await enConjunto(formData, async () => {
    await renombrarGrupo(String(formData.get("grupoId") ?? ""), String(formData.get("nombre") ?? ""));
    return "Nombre del grupo guardado.";
  });
}

export async function eliminarGrupoAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  await enConjunto(formData, async () => {
    await eliminarGrupo(String(formData.get("grupoId") ?? ""), u.id);
    return "Grupo deshecho. Sus piezas siguen en el conjunto, como fijas.";
  });
}

export async function ponerEnGrupoAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  await enConjunto(formData, async () => {
    const piezaId = String(formData.get("piezaId") ?? "");
    const grupoId = String(formData.get("grupoId") ?? "") || null;
    if (!piezaId) throw new Error("Elegí la pieza.");
    const junto = String(formData.get("junto") ?? "") || null;
    await ponerEnGrupo(piezaId, grupoId, u.id, junto);
    return grupoId ? (junto ? "Listo: esas piezas van juntas, como una sola opción." : "Listo: la pieza es una opción del grupo.") : "La pieza salió del grupo: ahora va siempre en el conjunto.";
  });
}

export async function actualizarTipoPiezaAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const piezaId = String(formData.get("piezaId") ?? "");
  const tipo = String(formData.get("tipo") ?? "");
  if (!piezaId || (tipo !== "fabricada" && tipo !== "comprada")) throw new Error("Datos inválidos.");

  const antes = await getPieza(piezaId);
  await antesDeCambiar(piezaId, "Antes del cambio de tipo", antes?.tipo !== tipo);
  await actualizarTipoPieza(piezaId, tipo);
  const nombre = (t?: string | null) => (t === "comprada" ? "se compra" : t ? "se fabrica" : null);
  await anotarCambio(piezaId, u.id, "Tipo", nombre(antes?.tipo), nombre(tipo));
  revalidatePath(`/maestros/pieza/${piezaId}`);
  // Se revalida todo el árbol de Maestros: una pieza puede aparecer en más
  // de una máquina/conjunto (compra/fabricación es un atributo de la pieza,
  // no de dónde se la ve — ver `getResumenConjuntosDeConfiguracion`).
  revalidatePath("/maestros", "layout");
}

export async function actualizarStockMinimoAction(formData: FormData) {
  await exigirEditorMaestros();
  const piezaId = String(formData.get("piezaId") ?? "");
  const stockMinimo = Number(formData.get("stockMinimo"));
  if (!piezaId || !Number.isFinite(stockMinimo) || stockMinimo < 0) throw new Error("Datos inválidos.");

  await actualizarStockMinimoPieza(piezaId, stockMinimo);
  revalidatePath(`/maestros/pieza/${piezaId}`);
  revalidatePath("/stock");
}

export async function actualizarDescripcionOperacionAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const operacionId = String(formData.get("operacionId") ?? "");
  const piezaId = String(formData.get("piezaId") ?? "");
  const descripcion = String(formData.get("descripcion") ?? "").trim();
  if (!operacionId || !piezaId) throw new Error("Falta la operación.");

  const c = await antesDeCambiar(piezaId, "Antes del cambio de hoja de ruta");
  const op = c.op(operacionId);
  await actualizarDescripcionOperacion(op, descripcion);
  await registrarCambioPieza(piezaId, u.id, `Hoja de ruta: descripción del ${await describirOperacion(op)}${descripcion ? ` → «${descripcion}»` : " borrada"}`, { avisarOrdenes: true });
  revalidatePath(`/maestros/pieza/${piezaId}`);
}

export async function actualizarProcesoOperacionAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const operacionId = String(formData.get("operacionId") ?? "");
  const piezaId = String(formData.get("piezaId") ?? "");
  const procesoId = String(formData.get("procesoId") ?? "");
  if (!operacionId || !piezaId || !procesoId) throw new Error("Falta la operación o el proceso.");

  const antes = await describirOperacion(operacionId);
  await conErrorEnPieza(piezaId, async () => {
    const op = (await antesDeCambiar(piezaId, "Antes del cambio de hoja de ruta")).op(operacionId);
    await actualizarProcesoOperacion(op, procesoId);
    await registrarCambioPieza(piezaId, u.id, `Hoja de ruta: ${antes} → ${(await describirOperacion(op)).replace(/^paso \d+ · /, "")}`, { avisarOrdenes: true });
  });
}

export async function actualizarCentroOperacionAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const operacionId = String(formData.get("operacionId") ?? "");
  const piezaId = String(formData.get("piezaId") ?? "");
  const centroTrabajoId = String(formData.get("centroTrabajoId") ?? "") || null;
  if (!operacionId || !piezaId) throw new Error("Falta la operación.");

  const op = (await antesDeCambiar(piezaId, "Antes del cambio de hoja de ruta")).op(operacionId);
  await actualizarCentroOperacion(op, centroTrabajoId);
  await registrarCambioPieza(piezaId, u.id, `Hoja de ruta: centro del ${await describirOperacion(op)} → ${(await nombreCentro(centroTrabajoId)) ?? "el del proceso"}`, { avisarOrdenes: true });
  revalidatePath(`/maestros/pieza/${piezaId}`);
}

export async function agregarOperacionAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const piezaId = String(formData.get("piezaId") ?? "");
  const procesoId = String(formData.get("procesoId") ?? "");
  if (!piezaId || !procesoId) throw new Error("Elegí un proceso.");

  // Agregar el primer paso es completar la hoja de ruta; agregar a una que ya tenía pasos es un cambio.
  await antesDeCambiar(piezaId, "Antes del cambio de hoja de ruta", (await getRoutingPieza(piezaId)).length > 0);
  const nueva = await agregarOperacion({ piezaId, procesoId });
  await registrarCambioPieza(piezaId, u.id, `Hoja de ruta: paso agregado (${await describirOperacion(nueva)})`, { avisarOrdenes: true });
  revalidatePath(`/maestros/pieza/${piezaId}`);
}

export async function eliminarOperacionAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const operacionId = String(formData.get("operacionId") ?? "");
  const piezaId = String(formData.get("piezaId") ?? "");
  if (!operacionId || !piezaId) throw new Error("Falta la operación.");

  const antes = await describirOperacion(operacionId);
  await conErrorEnPieza(piezaId, async () => {
    const op = (await antesDeCambiar(piezaId, "Antes del cambio de hoja de ruta")).op(operacionId);
    await eliminarOperacion(op);
    await registrarCambioPieza(piezaId, u.id, `Hoja de ruta: paso eliminado (${antes})`, { avisarOrdenes: true });
  });
}

export async function moverOperacionAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const operacionId = String(formData.get("operacionId") ?? "");
  const piezaId = String(formData.get("piezaId") ?? "");
  const direccion = String(formData.get("direccion") ?? "");
  if (!operacionId || !piezaId || (direccion !== "arriba" && direccion !== "abajo")) throw new Error("Datos inválidos.");

  const antes = await describirOperacion(operacionId);
  const op = (await antesDeCambiar(piezaId, "Antes del cambio de hoja de ruta")).op(operacionId);
  await moverOperacion(op, direccion);
  await registrarCambioPieza(piezaId, u.id, `Hoja de ruta: ${antes} movido ${direccion === "arriba" ? "antes" : "después"} (ahora ${(await describirOperacion(op)).split(" · ")[0]})`, { avisarOrdenes: true });
  revalidatePath(`/maestros/pieza/${piezaId}`);
}

export async function crearNotaPiezaAction(formData: FormData) {
  const usuario = await getUsuarioDePlanta();
  const piezaId = String(formData.get("piezaId") ?? "");
  const tipo = String(formData.get("tipo") ?? "");
  const texto = String(formData.get("texto") ?? "").trim();

  if (!piezaId || (tipo !== "ingenieria" && tipo !== "produccion") || !texto) {
    throw new Error("Faltan datos: tipo de nota y texto.");
  }

  await crearNotaPieza({ piezaId, tipo, texto, usuarioId: usuario.id });
  revalidatePath(`/maestros/pieza/${piezaId}`);
}

const TAMANO_MAXIMO_ADJUNTO = 15 * 1024 * 1024; // 15 MB — de sobra para un plano o una foto de celular

export async function subirAdjuntoPiezaAction(formData: FormData) {
  const usuario = await exigirEditorMaestros();
  const piezaId = String(formData.get("piezaId") ?? "");
  const tipo = String(formData.get("tipo") ?? "");
  const archivo = formData.get("archivo");

  if (!piezaId || (tipo !== "plano" && tipo !== "foto")) throw new Error("Datos inválidos.");
  if (!(archivo instanceof File) || archivo.size === 0) throw new Error("Elegí un archivo.");
  if (archivo.size > TAMANO_MAXIMO_ADJUNTO) throw new Error("El archivo no puede superar los 15 MB.");

  const { pathname } = await subirAdjunto(`piezas/${piezaId}`, archivo.name, archivo);
  await crearAdjuntoPieza({ piezaId, tipo, nombreArchivo: archivo.name, pathname, usuarioId: usuario.id });
  revalidatePath(`/maestros/pieza/${piezaId}`);
}

export async function eliminarAdjuntoPiezaAction(formData: FormData) {
  await exigirEditorMaestros();
  const id = String(formData.get("id") ?? "");
  const piezaId = String(formData.get("piezaId") ?? "");
  if (!id || !piezaId) throw new Error("Falta el adjunto.");

  const adjunto = await getAdjuntoPieza(id);
  if (!adjunto) return;

  await eliminarAdjuntoPieza(id);
  if (!(await archivoEnUso(adjunto.pathname))) await eliminarAdjunto(adjunto.pathname);
  revalidatePath(`/maestros/pieza/${piezaId}`);
}

// ── Alta de piezas en un conjunto (diciembre 2026) ──────────────────────────

/** "+ Agregar pieza" desde Ingeniería → máquina → conjunto. Deja la pieza lista para cargarle la hoja de ruta. */
export async function crearPiezaEnConjuntoAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const configuracionId = String(formData.get("configuracionId") ?? "");
  const conjuntoId = String(formData.get("conjuntoId") ?? "");
  const volver = `/maestros/${configuracionId}/${conjuntoId}`;
  const t = (k: string) => String(formData.get(k) ?? "").trim();
  const revision = t("revision").replace(/\s+/g, "").toUpperCase();
  if (revision && !/^[A-Z]\d+$/.test(revision)) redirect(`${volver}?error=${encodeURIComponent("La revisión va con una letra y un número, por ejemplo A1.")}`);
  let piezaId: string;
  try {
    const r = await crearPiezaEnConjunto(
      {
        codigo: t("codigo"),
        nombre: t("nombre"),
        tipo: t("tipo") === "comprada" ? "comprada" : "fabricada",
        cantidad: Number(t("cantidad") || "1"),
        material: t("material") || null,
        numeroPlano: t("numeroPlano") || null,
        revision: revision || null,
        conjuntoId,
        configuracionId,
        tamano: t("tamano"),
        instrumentacion: t("instrumentacion"),
        grupoId: t("grupoId") || null,
      },
      u.id,
    );
    piezaId = r.piezaId;
  } catch (e) {
    redirect(`${volver}?error=${encodeURIComponent(e instanceof Error ? e.message : "No se pudo agregar la pieza.")}`);
  }
  revalidatePath("/maestros", "layout");
  redirect(`/maestros/pieza/${encodeURIComponent(piezaId)}?ok=${encodeURIComponent("Pieza agregada. Cargale la hoja de ruta: los pasos, con sus centros y tiempos.")}`);
}

export async function actualizarCantidadEnConfiguracionAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const piezaId = String(formData.get("piezaId") ?? "");
  const configuracionId = String(formData.get("configuracionId") ?? "");
  const conjuntoId = String(formData.get("conjuntoId") ?? "");
  const volver = `/maestros/${configuracionId}/${conjuntoId}`;
  let error: string | null = null;
  try {
    await actualizarCantidadEnConfiguracion(piezaId, configuracionId, Number(formData.get("cantidad")), u.id);
  } catch (e) {
    error = e instanceof Error ? e.message : "No se pudo guardar.";
  }
  revalidatePath("/maestros", "layout");
  redirect(error ? `${volver}?error=${encodeURIComponent(error)}` : volver);
}

export async function quitarPiezaDeConfiguracionAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const piezaId = String(formData.get("piezaId") ?? "");
  const configuracionId = String(formData.get("configuracionId") ?? "");
  const conjuntoId = String(formData.get("conjuntoId") ?? "");
  const volver = `/maestros/${configuracionId}/${conjuntoId}`;
  let error: string | null = null;
  try {
    await quitarPiezaDeConfiguracion(piezaId, configuracionId, u.id);
  } catch (e) {
    error = e instanceof Error ? e.message : "No se pudo quitar.";
  }
  revalidatePath("/maestros", "layout");
  redirect(error ? `${volver}?error=${encodeURIComponent(error)}` : `${volver}?ok=${encodeURIComponent("Pieza quitada de esta máquina. No se borra: queda con su historial y se puede volver a agregar. Las órdenes ya lanzadas no cambian.")}`);
}

/** Comentarios 03/12: archivar como versión anterior (reemplaza a "Quitar") y volverla a hacer vigente. */
export async function archivarPiezaEnConfiguracionAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const piezaId = String(formData.get("piezaId") ?? "");
  const configuracionId = String(formData.get("configuracionId") ?? "");
  const conjuntoId = String(formData.get("conjuntoId") ?? "");
  const restaurar = formData.get("restaurar") === "1";
  if (restaurar) await restaurarPiezaEnConfiguracion(piezaId, configuracionId, u.id);
  else await archivarPiezaEnConfiguracion(piezaId, configuracionId, u.id);
  revalidatePath("/maestros", "layout");
  redirect(`/maestros/${configuracionId}/${conjuntoId}?ok=${encodeURIComponent(restaurar ? "La pieza vuelve a ser vigente en esta máquina." : "Pieza archivada como versión anterior: no entra en órdenes nuevas, se puede pedir como repuesto.")}`);
}

// Comentarios 03/12: ingeniería crea y renombra conjuntos y máquinas.
// Un error interno de la base no se muestra tal cual.
const msj = (e: unknown, def: string) => encodeURIComponent(e instanceof Error && !e.message.startsWith("Failed query") ? e.message : `${def} Probá de nuevo.`);

export async function crearConjuntoAction(formData: FormData) {
  await exigirEditorMaestros();
  const configuracionId = String(formData.get("configuracionId") ?? "");
  let id: string;
  try {
    id = await crearConjunto({ codigo: String(formData.get("codigo") ?? ""), nombre: String(formData.get("nombre") ?? ""), configuracionId, opcional: formData.get("opcional") === "1" });
  } catch (e) {
    redirect(`/maestros/${configuracionId}?error=${msj(e, "No se pudo crear el conjunto.")}`);
  }
  revalidatePath("/maestros", "layout");
  redirect(`/maestros/${configuracionId}/${id}?ok=${encodeURIComponent("Conjunto creado. Agregale sus piezas.")}`);
}

export async function renombrarConjuntoAction(formData: FormData) {
  await exigirEditorMaestros();
  const volver = String(formData.get("volver") ?? "/maestros");
  try {
    await renombrarConjunto(String(formData.get("conjuntoId") ?? ""), String(formData.get("nombre") ?? ""));
  } catch (e) {
    redirect(`${volver}?error=${msj(e, "No se pudo renombrar.")}`);
  }
  revalidatePath("/maestros", "layout");
  redirect(volver);
}

export async function crearMaquinaAction(formData: FormData) {
  await exigirEditorMaestros();
  let id: string;
  try {
    id = await crearMaquinaCopiando({ desdeId: String(formData.get("desdeId") ?? ""), codigo: String(formData.get("codigo") ?? ""), nombre: String(formData.get("nombre") ?? "") });
  } catch (e) {
    redirect(`/maestros?error=${msj(e, "No se pudo crear la máquina.")}`);
  }
  revalidatePath("/", "layout");
  redirect(`/maestros/${id}?ok=${encodeURIComponent("Máquina creada con las piezas de la que copiaste. Ajustá lo que cambia.")}`);
}

export async function renombrarMaquinaAction(formData: FormData) {
  await exigirEditorMaestros();
  const id = String(formData.get("configuracionId") ?? "");
  try {
    await renombrarMaquina(id, String(formData.get("nombre") ?? ""));
  } catch (e) {
    redirect(`/maestros/${id}?error=${msj(e, "No se pudo renombrar.")}`);
  }
  revalidatePath("/", "layout");
  redirect(`/maestros/${id}`);
}

/** Comentarios 03/12: «Entendido» en el aviso de cambio de hoja de ruta (Gestión o la pantalla de la orden). */
export async function marcarAvisoRutaVistoAction(formData: FormData) {
  const u = await getUsuarioDePlanta();
  await marcarAvisoRutaVisto(String(formData.get("id") ?? ""), u.id);
  const volver = String(formData.get("volver") ?? "/gestion");
  revalidatePath(volver);
  redirect(volver.startsWith("/") ? volver : "/gestion");
}

/** Reunión 23/12: la misma pieza en otro material, con su propio código. */
export async function crearEnOtroMaterialAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const piezaId = String(formData.get("piezaId") ?? "");
  let id: string;
  try {
    id = await crearEnOtroMaterial(piezaId, { codigo: String(formData.get("codigo") ?? ""), material: String(formData.get("material") ?? "") }, u.id);
  } catch (e) {
    redirect(`/maestros/pieza/${encodeURIComponent(piezaId)}?error=${msj(e, "No se pudo crear la pieza.")}`);
  }
  revalidatePath("/maestros", "layout");
  redirect(`/maestros/pieza/${encodeURIComponent(id)}?ok=${encodeURIComponent("Pieza creada con la misma hoja de ruta y tiempos. Ajustá lo que cambia. Al pedir la máquina se elige cuál lleva.")}`);
}

/** Comentarios 04/12: producción decide si una orden en curso aplica el cambio de ingeniería o sigue como se lanzó. */
export async function decidirCambioAction(formData: FormData) {
  const u = await getUsuarioDePlanta();
  const volver = String(formData.get("volver") ?? "/gestion");
  const destino = volver.startsWith("/") ? volver : "/gestion";
  let texto: string;
  try {
    texto = await decidirCambio(String(formData.get("id") ?? ""), formData.get("decision") === "aplicar" ? "aplicar" : "mantener", u.id);
  } catch (e) {
    redirect(`${destino}?error=${encodeURIComponent(e instanceof Error ? e.message : "No se pudo guardar la decisión.")}`);
  }
  revalidatePath("/", "layout");
  redirect(`${destino}?ok=${encodeURIComponent(texto)}`);
}

/** Comentarios 11/12: marcar o desmarcar una pieza como opcional en una máquina. */
export async function marcarOpcionalAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const piezaId = String(formData.get("piezaId") ?? "");
  const configuracionId = String(formData.get("configuracionId") ?? "");
  const conjuntoId = String(formData.get("conjuntoId") ?? "");
  await marcarOpcional(piezaId, configuracionId, formData.get("opcional") === "1", u.id);
  revalidatePath("/maestros", "layout");
  redirect(`/maestros/${configuracionId}/${conjuntoId}`);
}

/** Comentarios 11/12: quitar un conjunto entero de una máquina. */
export async function quitarConjuntoAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const configuracionId = String(formData.get("configuracionId") ?? "");
  const conjuntoId = String(formData.get("conjuntoId") ?? "");
  const n = await quitarConjuntoDeConfiguracion(configuracionId, conjuntoId, u.id);
  revalidatePath("/", "layout");
  redirect(`/maestros/${configuracionId}?ok=${encodeURIComponent(`Conjunto quitado de esta máquina (${n} pieza${n === 1 ? "" : "s"}). Las piezas no se borran y las órdenes ya lanzadas no cambian.`)}`);
}
