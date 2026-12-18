/**
 * Servicio técnico (18/12) — el documento que se carga en la tablet. Se guarda entero en `st_informe.datos`
 * en cada cambio (y en la tablet mientras no hay señal), así el borrador nunca queda a medias.
 */
import type { Ficha, Prioridad, Respuesta, RolFirma } from "./reglas";

export type Hallazgo = { texto: string; conjunto: string; prioridad: Prioridad };
export type Repuesto = { descripcion: string; cantidad: string; provistoCliente: boolean };
export type Foto = { pathname: string; itemId: string | null; nombre: string };
export type Firma = { nombre: string; imagen: string; fecha: string };

export type Correctivo = Partial<{
  solicitado_por: string;
  desperfecto_informado: string;
  estado_encontrado: string[];
  estado_final: string;
  hora_salida_taller: string;
  hora_regreso_taller: string;
  tiempo_en_laboratorio: string;
}>;

export type DatosInforme = {
  respuestas: Record<string, Respuesta>;
  cuestionario: string[];
  resumenDiagnostico: string;
  notasDiagnostico: string;
  resumenServicio: string;
  notasServicio: string;
  /** Una por línea: cada una queda como pendiente al cerrar. */
  recomendaciones: string;
  repuestos: Repuesto[];
  hallazgos: Hallazgo[];
  logbook: { estado: "" | "sin_novedades" | "novedades"; texto: string };
  correctivo: Correctivo;
  /** Ficha DNI cargada en el informe (Diagnóstico o máquina sin identificar): al cerrar pasa a la máquina. */
  ficha: Ficha;
  identificacion: string;
  numeroSerie: string;
  firmas: Partial<Record<RolFirma, Firma>>;
  fotos: Foto[];
};

export function datosVacios(parcial: Partial<DatosInforme> = {}): DatosInforme {
  return {
    respuestas: {},
    cuestionario: [],
    resumenDiagnostico: "",
    notasDiagnostico: "",
    resumenServicio: "",
    notasServicio: "",
    recomendaciones: "",
    repuestos: [],
    hallazgos: [],
    logbook: { estado: "", texto: "" },
    correctivo: {},
    ficha: {},
    identificacion: "",
    numeroSerie: "",
    firmas: {},
    fotos: [],
    ...parcial,
  };
}

export const ESTADO_ENCONTRADO = ["Bueno", "En línea", "Fuera de línea", "Sin mantenimiento", "Seguridades alteradas", "Sin limpieza", "Deterioro general", "Inoperable - alto riesgo"];
export const ESTADO_FINAL = ["Quedó funcionando", "Quedó funcionando con observaciones", "Quedó detenida", "Otros"];
