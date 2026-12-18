/**
 * Servicio técnico (18/12) — reglas puras, sin base: qué partes e ítems lleva un informe, el semáforo de cada
 * máquina y cuándo le toca el próximo servicio. Fuente: "Módulo Servicio Técnico · Especificación etapa 1",
 * "Utilizacion de check list.xlsx" y el manual "Servicios y Alcances REINER S.A.".
 */
import { diasEntre } from "@/lib/fecha";

// ── Plantilla ────────────────────────────────────────────────────────────────

export type Seccion = "diagnostico" | "metrologia" | "servicio";
export type TipoRespuesta = "BRM" | "VALOR+BM" | "SI_NO";
export type Condicion = "" | "requiere_hidraulica" | "requiere_celda_carga";

export type ItemPlantilla = {
  id: string;
  seccion: Seccion;
  grupo: string;
  nivel: number;
  texto: string;
  tipoRespuesta: TipoRespuesta;
  conjuntoCodigo: string;
  conjuntoNombre: string;
  condicion: Condicion;
  tolerancia: string;
  orden: number;
};

export const PARTES = [
  "caratula",
  "dni",
  "informe_diagnostico",
  "cuestionario",
  "checklist_diagnostico",
  "checklist_metrologia",
  "informe_servicio",
  "checklist_servicio",
  "hallazgos",
  "logbook",
] as const;
export type Parte = (typeof PARTES)[number];

export const PARTE_LABEL: Record<Parte, string> = {
  caratula: "Carátula",
  dni: "DNI",
  informe_diagnostico: "Informe diagnóstico",
  cuestionario: "Cuestionario",
  checklist_diagnostico: "Checklist diagnóstico",
  checklist_metrologia: "Checklist metrología",
  informe_servicio: "Informe servicio",
  checklist_servicio: "Checklist servicio",
  hallazgos: "Hallazgos",
  logbook: "Logbook",
};

export const SECCION_DE_PARTE: Partial<Record<Parte, Seccion>> = {
  checklist_diagnostico: "diagnostico",
  checklist_metrologia: "metrologia",
  checklist_servicio: "servicio",
};

export const CONDICION_LABEL: Record<Exclude<Condicion, "">, string> = {
  requiere_hidraulica: "la máquina no tiene hidráulica",
  requiere_celda_carga: "la máquina no tiene celda de carga",
};

// ── Ficha DNI ────────────────────────────────────────────────────────────────

export type Ficha = Partial<{
  control_peso: string;
  celda_carga: "si" | "no" | "";
  material_levas: string;
  tipo_punzones: "B" | "D" | "";
  cantidad_estaciones: string;
  hidraulica: "si" | "no" | "";
  lubricacion: string;
  tipo_motorizacion: string;
  tipo_lectura_posicion: string;
  box_accesos: string;
}>;

export const CAMPOS_FICHA: { campo: keyof Ficha; etiqueta: string; tipo: "texto" | "si_no" | "bd" | "numero" }[] = [
  { campo: "tipo_punzones", etiqueta: "Tipo de punzones (B o D)", tipo: "bd" },
  { campo: "cantidad_estaciones", etiqueta: "Cantidad de estaciones", tipo: "numero" },
  { campo: "control_peso", etiqueta: "Control de peso", tipo: "texto" },
  { campo: "celda_carga", etiqueta: "Celda de carga", tipo: "si_no" },
  { campo: "hidraulica", etiqueta: "Hidráulica", tipo: "si_no" },
  { campo: "lubricacion", etiqueta: "Lubricación", tipo: "texto" },
  { campo: "material_levas", etiqueta: "Material de las levas", tipo: "texto" },
  { campo: "tipo_motorizacion", etiqueta: "Tipo de motorización", tipo: "texto" },
  { campo: "tipo_lectura_posicion", etiqueta: "Tipo de lectura de posición", tipo: "texto" },
  { campo: "box_accesos", etiqueta: "Tamaño del box y accesos del laboratorio", tipo: "texto" },
];

/** Si el ítem se muestra para esta ficha. Sólo se oculta cuando la ficha dice "no": sin dato, se muestra. */
export function cumpleCondicion(item: Pick<ItemPlantilla, "condicion">, ficha: Ficha): boolean {
  if (item.condicion === "requiere_hidraulica") return ficha.hidraulica !== "no";
  if (item.condicion === "requiere_celda_carga") return ficha.celda_carga !== "no";
  return true;
}

export type TipoServicioConfig = { codigo: string; nombre: string; nivelMax: number; partes: Parte[] };

export type ArmadoInforme = {
  partes: Parte[];
  items: ItemPlantilla[];
  ocultos: { id: string; texto: string; motivo: string }[];
};

/**
 * Partes e ítems de un informe nuevo. El nivel es acumulativo (Mensual = nivel 1, Trimestral = 1 y 2, Anual =
 * 1 a 3); Diagnóstico lleva todo diagnóstico y metrología. La ficha DNI va también en un Correctivo si la máquina
 * no está identificada (manual, punto 5).
 */
export function armarInforme(tipo: TipoServicioConfig, plantilla: ItemPlantilla[], ficha: Ficha, opciones: { sinIdentificar?: boolean } = {}): ArmadoInforme {
  const partes = [...tipo.partes];
  if (opciones.sinIdentificar && !partes.includes("dni")) partes.splice(1, 0, "dni");
  const secciones = new Set(partes.map((p) => SECCION_DE_PARTE[p]).filter(Boolean));
  const items: ItemPlantilla[] = [];
  const ocultos: ArmadoInforme["ocultos"] = [];
  for (const it of [...plantilla].sort((a, b) => a.orden - b.orden)) {
    if (!secciones.has(it.seccion) || it.nivel > tipo.nivelMax) continue;
    if (cumpleCondicion(it, ficha)) items.push(it);
    else ocultos.push({ id: it.id, texto: it.texto, motivo: CONDICION_LABEL[it.condicion as Exclude<Condicion, "">] });
  }
  return { partes: PARTES.filter((p) => partes.includes(p)), items, ocultos };
}

/** Tipos que deberían tener un diagnóstico previo (manual, puntos 1 a 4). */
export const TIPOS_PREVENTIVOS = ["mensual", "trimestral", "anual"];
export const TIPO_DIAGNOSTICO = "diagnostico";
export const TIPO_CORRECTIVO = "correctivo_urgente";

// ── Respuestas ───────────────────────────────────────────────────────────────

export type Valor = "B" | "R" | "M" | "SI" | "NO";
export type Respuesta = { v?: Valor; valor?: string; obs?: string };

export function respondido(r: Respuesta | undefined): boolean {
  return !!r && (!!r.v || !!r.valor?.trim());
}

export function contarRespuestas(items: Pick<ItemPlantilla, "id">[], respuestas: Record<string, Respuesta>) {
  let hechos = 0, m = 0, r = 0;
  for (const it of items) {
    const x = respuestas[it.id];
    if (respondido(x)) hechos++;
    if (x?.v === "M") m++;
    if (x?.v === "R") r++;
  }
  return { hechos, total: items.length, m, r };
}

// ── Número NN-AA ─────────────────────────────────────────────────────────────

export function numeroInforme(correlativo: number, anio: number): string {
  return `${String(correlativo).padStart(2, "0")}-${String(anio % 100).padStart(2, "0")}`;
}

// ── Firmas ───────────────────────────────────────────────────────────────────

export const FIRMAS = [
  { rol: "operario_mantenimiento", etiqueta: "Operario / técnico de mantenimiento", parte: "cliente" },
  { rol: "tecnico_responsable", etiqueta: "Técnico responsable (Reiner)", parte: "reiner" },
  { rol: "supervisor_produccion", etiqueta: "Supervisor de producción", parte: "cliente" },
  { rol: "gerente_produccion", etiqueta: "Gerente de producción", parte: "cliente" },
] as const;
export type RolFirma = (typeof FIRMAS)[number]["rol"];

/** Lo que falta para cerrar: el manual pide la firma del técnico y la del responsable del laboratorio. */
export function faltaParaCerrar(firmas: Partial<Record<RolFirma, { imagen?: string } | undefined>>): string | null {
  // Cuenta la firma dibujada: escribir sólo el nombre no alcanza.
  const firmo = (rol: RolFirma) => !!firmas[rol]?.imagen;
  if (!firmo("tecnico_responsable")) return "Falta la firma del técnico responsable de Reiner.";
  if (!FIRMAS.some((f) => f.parte === "cliente" && firmo(f.rol))) return "Falta al menos una firma del laboratorio.";
  return null;
}

// ── Semáforo y próximo servicio ──────────────────────────────────────────────

export type Nivel = "critica" | "comprometida" | "atencion" | "normal";
export const NIVEL_ORDEN: Record<Nivel, number> = { critica: 3, comprometida: 2, atencion: 1, normal: 0 };
export const NIVEL_LABEL: Record<Nivel, string> = { critica: "Crítica", comprometida: "Comprometida", atencion: "Atención", normal: "Normal" };

export type Frecuencia = "" | "mensual" | "trimestral" | "anual";
export const FRECUENCIA_LABEL: Record<Frecuencia, string> = { "": "Sin servicio contratado", mensual: "Mensual", trimestral: "Trimestral", anual: "Anual" };
const MESES: Record<Exclude<Frecuencia, "">, number> = { mensual: 1, trimestral: 3, anual: 12 };

export const ESTADOS_MAQUINA = ["operativa", "con_observaciones", "detenida", "fuera_de_servicio"] as const;
export type EstadoMaquina = (typeof ESTADOS_MAQUINA)[number];
export const ESTADO_MAQUINA_LABEL: Record<EstadoMaquina, string> = {
  operativa: "Operativa",
  con_observaciones: "Operativa con observaciones",
  detenida: "Detenida",
  fuera_de_servicio: "Fuera de servicio",
};

export const PRIORIDADES = ["urgente", "proximo_servicio", "anual", "normal"] as const;
export type Prioridad = (typeof PRIORIDADES)[number];
export const PRIORIDAD_LABEL: Record<Prioridad, string> = {
  urgente: "Urgente",
  proximo_servicio: "Próximo servicio",
  anual: "Mantenimiento anual",
  normal: "Normal",
};

/** Suma meses a una fecha YYYY-MM-DD (el 31 pasa al último día del mes). */
export function sumarMeses(fecha: string, meses: number): string {
  const [a, m, d] = fecha.split("-").map(Number);
  const total = a * 12 + (m - 1) + meses;
  const anio = Math.floor(total / 12), mes = (total % 12) + 1;
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  return `${anio}-${String(mes).padStart(2, "0")}-${String(Math.min(d, ultimo)).padStart(2, "0")}`;
}

export type EntradaSemaforo = {
  estado: EstadoMaquina;
  tieneDiagnostico: boolean;
  frecuencia: Frecuencia;
  /** Informes cerrados de la máquina, cualquier orden. */
  informes: { tipo: string; fecha: string | null; m: number; r: number; /** anio·10000 + correlativo: desempata dos informes del mismo día. */ orden?: number }[];
  pendientes: { tipo: string; prioridad: string; fechaAviso: string | null }[];
};

export type Semaforo = {
  nivel: Nivel;
  motivos: { nivel: Nivel; texto: string }[];
  ultimoServicio: string | null;
  proximoServicio: string | null;
  /** Negativo = vencido hace N días. */
  diasParaServicio: number | null;
};

const PREVENTIVOS = new Set(["diagnostico", "mensual", "trimestral", "anual"]);
const s = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/**
 * Qué tan comprometida está la máquina, con el motivo escrito (reglas a validar con Reiner):
 * Crítica: detenida o fuera de servicio, o un hallazgo urgente abierto.
 * Comprometida: ítems en M en el último informe, un correctivo en los últimos 30 días o el servicio vencido hace más de 30 días.
 * Atención: ítems en R, pendientes abiertos, servicio vencido o por vencer en 15 días, recordatorio vencido o sin diagnóstico previo.
 */
export function calcularSemaforo(e: EntradaSemaforo, hoy: string): Semaforo {
  const motivos: Semaforo["motivos"] = [];
  // Más nuevo primero; dos informes del mismo día se ordenan por número (el último cargado manda).
  const conFecha = e.informes.filter((i) => i.fecha).sort((a, b) => (a.fecha! !== b.fecha! ? (a.fecha! < b.fecha! ? 1 : -1) : (b.orden ?? 0) - (a.orden ?? 0)));
  const ultimo = conFecha[0];

  if (e.estado === "detenida" || e.estado === "fuera_de_servicio") motivos.push({ nivel: "critica", texto: `Quedó ${ESTADO_MAQUINA_LABEL[e.estado].toLowerCase()} en el último informe` });
  const urgentes = e.pendientes.filter((p) => p.prioridad === "urgente").length;
  if (urgentes) motivos.push({ nivel: "critica", texto: `${s(urgentes, "hallazgo urgente abierto", "hallazgos urgentes abiertos")}` });

  if (ultimo?.m) motivos.push({ nivel: "comprometida", texto: `${s(ultimo.m, "ítem", "ítems")} en M (malo) en el último informe` });
  const correctivo = conFecha.find((i) => i.tipo === TIPO_CORRECTIVO && diasEntre(i.fecha!, hoy) <= 30);
  if (correctivo) {
    const dias = Math.max(0, diasEntre(correctivo.fecha!, hoy));
    motivos.push({ nivel: "comprometida", texto: dias === 0 ? "Correctivo urgente hoy" : `Correctivo urgente hace ${s(dias, "día", "días")}` });
  }

  const ultimoPrev = conFecha.find((i) => PREVENTIVOS.has(i.tipo));
  const ultimoServicio = ultimoPrev?.fecha ?? null;
  let proximoServicio: string | null = null, diasParaServicio: number | null = null;
  if (e.frecuencia) {
    proximoServicio = ultimoServicio ? sumarMeses(ultimoServicio, MESES[e.frecuencia]) : hoy;
    diasParaServicio = diasEntre(hoy, proximoServicio);
    if (!ultimoServicio) motivos.push({ nivel: "atencion", texto: `Servicio ${FRECUENCIA_LABEL[e.frecuencia].toLowerCase()} sin ningún preventivo registrado` });
    else if (diasParaServicio < -30) motivos.push({ nivel: "comprometida", texto: `Servicio ${FRECUENCIA_LABEL[e.frecuencia].toLowerCase()} vencido hace ${s(-diasParaServicio, "día", "días")}` });
    else if (diasParaServicio < 0) motivos.push({ nivel: "atencion", texto: `Servicio ${FRECUENCIA_LABEL[e.frecuencia].toLowerCase()} vencido hace ${s(-diasParaServicio, "día", "días")}` });
    else if (diasParaServicio <= 15) motivos.push({ nivel: "atencion", texto: diasParaServicio === 0 ? "El servicio vence hoy" : `El servicio vence en ${s(diasParaServicio, "día", "días")}` });
  }

  if (ultimo?.r) motivos.push({ nivel: "atencion", texto: `${s(ultimo.r, "ítem", "ítems")} en R (regular) en el último informe` });
  const abiertos = e.pendientes.filter((p) => p.tipo !== "recordatorio" && p.prioridad !== "urgente").length;
  if (abiertos) motivos.push({ nivel: "atencion", texto: s(abiertos, "pendiente abierto", "pendientes abiertos") });
  const recordatorios = e.pendientes.filter((p) => p.tipo === "recordatorio" && p.fechaAviso && p.fechaAviso <= hoy).length;
  if (recordatorios) motivos.push({ nivel: "atencion", texto: s(recordatorios, "recordatorio vencido", "recordatorios vencidos") });
  if (!e.tieneDiagnostico) motivos.push({ nivel: "atencion", texto: "Sin diagnóstico previo" });

  motivos.sort((a, b) => NIVEL_ORDEN[b.nivel] - NIVEL_ORDEN[a.nivel]);
  return { nivel: motivos[0]?.nivel ?? "normal", motivos, ultimoServicio, proximoServicio, diasParaServicio };
}

/** Una recomendación por línea, sin viñetas ni líneas vacías. */
export function lineas(texto: string | undefined): string[] {
  return (texto ?? "")
    .split("\n")
    .map((l) => l.replace(/^\s*[-•*·]\s*/, "").trim())
    .filter(Boolean);
}
