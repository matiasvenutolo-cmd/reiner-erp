"use server";

import { redirect } from "next/navigation";
import { revalidatePath, revalidateTag } from "next/cache";
import { getUsuarioActual, getUsuarioDeServicio } from "@/lib/session";
import { subirAdjunto } from "@/lib/blob";
import {
  actualizarItem,
  actualizarMaquina,
  agregarItem,
  agregarRecordatorio,
  cerrarInforme,
  cerrarPendiente,
  crearCliente,
  crearInforme,
  crearMaquina,
  eliminarBorrador,
  eliminarMaquina,
  esBorrador,
  guardarBorrador,
  ponerFechaAviso,
  reabrirInforme,
  type CambiosBorrador,
  type MaquinaInput,
} from "@/lib/data/servicio";
import { CAMPOS_FICHA, type Ficha, type Frecuencia } from "@/lib/servicio/reglas";

/** Servicio técnico (18/12). Las pantallas de oficina usan formularios; la carga en la tablet llama directo. */
const t = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

function refrescar() {
  revalidatePath("/servicio-tecnico", "layout");
  revalidateTag("contadores", { expire: 0 });
}

async function correr(fd: FormData, volverA: string, fn: (usuarioId: string) => Promise<string | { ok: string; ir?: string }>) {
  const u = await getUsuarioDeServicio();
  let destino = volverA;
  let q: string;
  try {
    const r = await fn(u.id);
    const ok = typeof r === "string" ? r : r.ok;
    if (typeof r !== "string" && r.ir) destino = r.ir;
    q = `ok=${encodeURIComponent(ok)}`;
  } catch (e) {
    q = `error=${encodeURIComponent(e instanceof Error ? e.message : "No se pudo guardar.")}`;
  }
  refrescar();
  redirect(`${destino}${destino.includes("?") ? "&" : "?"}${q}`);
}

function leerMaquina(fd: FormData): MaquinaInput {
  const ficha: Ficha = {};
  for (const c of CAMPOS_FICHA) (ficha as Record<string, string>)[c.campo] = t(fd, `ficha_${c.campo}`);
  return {
    clienteId: t(fd, "clienteId"),
    identificacion: t(fd, "identificacion"),
    numeroSerie: t(fd, "numeroSerie"),
    modeloTexto: t(fd, "modeloTexto"),
    fabricante: t(fd, "fabricante"),
    modeloId: t(fd, "modeloId") || null,
    planta: t(fd, "planta"),
    frecuencia: t(fd, "frecuencia") as Frecuencia,
    ficha,
    notas: t(fd, "notas"),
  };
}

export async function crearMaquinaAction(fd: FormData) {
  await correr(fd, "/servicio-tecnico/maquinas/nueva", async () => {
    const m = leerMaquina(fd);
    if (m.clienteId === "_nuevo") m.clienteId = await crearCliente(t(fd, "clienteNuevo"));
    const id = await crearMaquina(m);
    return { ok: "Máquina dada de alta.", ir: `/servicio-tecnico/maquinas/${id}` };
  });
}

export async function actualizarMaquinaAction(fd: FormData) {
  const id = t(fd, "id");
  await correr(fd, `/servicio-tecnico/maquinas/${id}`, async () => {
    await actualizarMaquina(id, leerMaquina(fd));
    return "Ficha guardada.";
  });
}

export async function eliminarMaquinaAction(fd: FormData) {
  const id = t(fd, "id");
  await correr(fd, `/servicio-tecnico/maquinas/${id}`, async () => {
    await eliminarMaquina(id);
    return { ok: "Máquina eliminada.", ir: "/servicio-tecnico/maquinas" };
  });
}

export async function crearInformeAction(fd: FormData) {
  await correr(fd, `/servicio-tecnico/informes/nuevo?maquina=${encodeURIComponent(t(fd, "maquinaId"))}`, async (usuarioId) => {
    const id = await crearInforme({ maquinaId: t(fd, "maquinaId"), tipo: t(fd, "tipo"), fecha: t(fd, "fecha"), tecnicoNombre: t(fd, "tecnicoNombre"), usuarioId });
    return { ok: "Informe creado. Se guarda solo a medida que cargás.", ir: `/servicio-tecnico/informes/${id}` };
  });
}

export async function agregarRecordatorioAction(fd: FormData) {
  const maquinaId = t(fd, "maquinaId");
  await correr(fd, t(fd, "volverA") || `/servicio-tecnico/maquinas/${maquinaId}`, async (usuarioId) => {
    await agregarRecordatorio({ maquinaId, texto: t(fd, "texto"), fechaAviso: t(fd, "fechaAviso"), prioridad: t(fd, "prioridad"), usuarioId });
    return "Recordatorio agregado: aparece en el tablero cuando llega la fecha.";
  });
}

export async function ponerFechaAvisoAction(fd: FormData) {
  await correr(fd, t(fd, "volverA") || "/servicio-tecnico", async () => {
    // «Quitar» manda `quitar`: el campo de fecha viaja igual en el formulario.
    const fecha = t(fd, "quitar") ? "" : t(fd, "fechaAviso");
    await ponerFechaAviso(t(fd, "id"), fecha || null);
    return fecha ? "Fecha de aviso guardada." : "Fecha de aviso quitada.";
  });
}

export async function cerrarPendienteAction(fd: FormData) {
  await correr(fd, t(fd, "volverA") || "/servicio-tecnico", async (usuarioId) => {
    await cerrarPendiente(t(fd, "id"), t(fd, "comentario"), usuarioId);
    return "Pendiente cerrado.";
  });
}

export async function reabrirInformeAction(fd: FormData) {
  const id = t(fd, "id");
  const u = await getUsuarioActual();
  if (u.rol !== "direccion") redirect(`/servicio-tecnico/informes/${id}?error=${encodeURIComponent("Sólo dirección puede reabrir un informe cerrado.")}`);
  await correr(fd, `/servicio-tecnico/informes/${id}`, async (usuarioId) => {
    await reabrirInforme(id, usuarioId, t(fd, "motivo"));
    return "Informe reabierto: corregilo y volvé a cerrarlo.";
  });
}

export async function eliminarBorradorAction(fd: FormData) {
  await correr(fd, "/servicio-tecnico", async () => {
    const maquinaId = await eliminarBorrador(t(fd, "id"));
    return { ok: "Borrador eliminado.", ir: `/servicio-tecnico/maquinas/${maquinaId}` };
  });
}

export async function actualizarItemAction(fd: FormData) {
  await correr(fd, `/servicio-tecnico/plantilla?seccion=${t(fd, "seccion")}`, async () => {
    const [codigo, ...nombre] = t(fd, "conjunto").split("|");
    await actualizarItem(t(fd, "id"), {
      texto: t(fd, "texto"),
      nivel: Number(t(fd, "nivel")),
      conjuntoCodigo: codigo ?? "",
      conjuntoNombre: nombre.join("|"),
      condicion: t(fd, "condicion"),
      tolerancia: t(fd, "tolerancia"),
      activo: fd.get("activo") === "on",
    });
    return "Ítem guardado. Los informes ya creados no cambian.";
  });
}

export async function agregarItemAction(fd: FormData) {
  await correr(fd, `/servicio-tecnico/plantilla?seccion=${t(fd, "seccion")}`, async () => {
    await agregarItem({ seccion: t(fd, "seccion"), grupo: t(fd, "grupo"), texto: t(fd, "texto"), nivel: Number(t(fd, "nivel")), tipoRespuesta: t(fd, "tipoRespuesta"), tolerancia: t(fd, "tolerancia") });
    return "Ítem agregado a la plantilla.";
  });
}

// ── Tablet: se llaman directo desde la pantalla de carga ────────────────────

/** Sin sesión, getUsuarioActual redirige al login: en la tablet eso se muestra como aviso, sin perder lo cargado. */
function mensaje(e: unknown, porDefecto: string): string {
  if (e instanceof Error && e.message.includes("NEXT_REDIRECT")) return "Se cerró la sesión: volvé a entrar en otra pestaña. Lo cargado queda guardado en la tablet.";
  return e instanceof Error ? e.message : porDefecto;
}

export type ResultadoGuardar = { ok: true; version: number; pisoOtro: boolean } | { ok: false; error: string };

export async function guardarBorradorAction(id: string, cambios: CambiosBorrador, versionBase: number): Promise<ResultadoGuardar> {
  try {
    const u = await getUsuarioDeServicio();
    const r = await guardarBorrador(id, cambios, versionBase, u.id);
    return { ok: true, ...r };
  } catch (e) {
    return { ok: false, error: mensaje(e, "No se pudo guardar.") };
  }
}

export async function subirFotoAction(fd: FormData): Promise<{ ok: true; pathname: string } | { ok: false; error: string }> {
  try {
    await getUsuarioDeServicio();
    const archivo = fd.get("foto");
    if (!(archivo instanceof File) || archivo.size === 0) throw new Error("No llegó la foto.");
    if (archivo.size > 8 * 1024 * 1024) throw new Error("La foto es muy pesada (más de 8 MB).");
    if (!archivo.type.startsWith("image/")) throw new Error("El archivo no es una imagen.");
    const informeId = t(fd, "informeId");
    if (!(await esBorrador(informeId))) throw new Error("El informe ya no está en borrador: la foto no se guardó.");
    const { pathname } = await subirAdjunto(`servicio/${informeId}`, "foto.jpg", archivo);
    return { ok: true, pathname };
  } catch (e) {
    return { ok: false, error: mensaje(e, "No se pudo subir la foto.") };
  }
}

export async function cerrarInformeAction(id: string): Promise<{ ok: true; numero: string } | { ok: false; error: string }> {
  try {
    const u = await getUsuarioDeServicio();
    const numero = await cerrarInforme(id, u.id);
    refrescar();
    return { ok: true, numero };
  } catch (e) {
    return { ok: false, error: mensaje(e, "No se pudo cerrar.") };
  }
}
