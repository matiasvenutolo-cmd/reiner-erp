import type { Usuario } from "@/lib/db/schema";

/**
 * Cada perfil entra a su pantalla (mejoras de usabilidad §1.1): el jefe de
 * planta al Plan de la semana, compras a Pedir esta semana, dirección a
 * ¿Llegamos?, ingeniería a Liberación de piezas. El acceso a todo lo demás
 * sigue igual: sólo cambia lo que se ve primero.
 */
export const HOME_POR_ROL: Record<Usuario["rol"], string> = {
  // Reorganización 30/10 §1: el jefe de planta entra a Gestión, dirección a Indicadores, compras a Compras.
  operario: "/taller",
  taller: "/gestion",
  ingenieria: "/maestros",
  direccion: "/indicadores",
  compras: "/compras",
  servicio_tecnico: "/servicio-tecnico",
};

/** Áreas del menú que cada perfil ve abiertas; las demás quedan colapsadas (se abren con un toque). */
export const AREAS_DEL_ROL: Record<Usuario["rol"], GrupoNav[]> = {
  operario: [],
  // 28/12: Tercerizados pasó a Gestión de stocks, así que esa área también queda abierta.
  taller: ["produccion", "stock"],
  ingenieria: ["produccion", "stock", "admin"],
  direccion: ["produccion", "stock"],
  compras: ["stock", "produccion"],
  servicio_tecnico: ["servicio"],
};

export const ROL_LABEL: Record<Usuario["rol"], string> = {
  operario: "Operario",
  taller: "Taller",
  ingenieria: "Ingeniería",
  direccion: "Dirección",
  compras: "Compras",
  servicio_tecnico: "Servicio técnico",
};

export type GrupoNav = "produccion" | "taller" | "compras" | "stock" | "ingenieria" | "servicio" | "admin";

// Mejoras 22/11: tres grandes áreas (Gestión de producción, Gestión de stocks e Ingeniería) y después Admin.
export const GRUPO_LABEL: Record<GrupoNav, string> = {
  produccion: "Gestión de producción",
  taller: "Taller",
  compras: "Compras",
  stock: "Gestión de stocks",
  ingenieria: "Ingeniería",
  servicio: "Servicio técnico",
  admin: "Admin",
};

export type ItemNav = { href: string; label: string; grupo?: GrupoNav; ayuda?: string; contador?: number; /** Adónde lleva el link, si no es `href` (ej. con filtros). */ url?: string };

type NavEntry = ItemNav & {
  roles: Usuario["rol"][];
  /** false = no tiene ítem propio en el menú: se llega por una pestaña de `dentroDe`. Igual habilita la ruta. */
  enMenu?: boolean;
  /** Ítem del menú que queda marcado al estar en esta ruta. */
  dentroDe?: string;
  /** Oculto del menú por defecto (reorganización 30/10): se puede volver a mostrar desde ADMIN. */
  oculta?: boolean;
};

const STAFF: Usuario["rol"][] = ["direccion", "ingenieria", "taller"];
const COMPRAS: Usuario["rol"][] = ["compras"];
/** Servicio técnico (18/12): lo cargan el técnico, dirección e ingeniería (Adrián y Julián lo prueban). */
const SERVICIO: Usuario["rol"][] = ["servicio_tecnico", "direccion", "ingenieria"];

/**
 * Estructura de navegación única. Un solo array gobierna menú y permisos: el
 * rol sólo filtra qué ve (pedido del cliente en Release 3: "todos los perfiles
 * deberían tener una estructura de navegación similar y consistente").
 *
 * Fase 3.2 (rediseño de usabilidad): el menú se ordena por área de trabajo y
 * las vistas que miran lo mismo desde otro ángulo pasan a ser pestañas de una
 * sola sección — Avance y "todas las piezas" dentro de Órdenes de trabajo,
 * las colas por centro dentro de Planificación, Compras de producción dentro
 * de Stock, Remitos dentro de Tercerizados. Las rutas y los roles de cada una
 * no cambiaron (`enMenu: false` sigue habilitando la ruta), así que los
 * permisos son exactamente los mismos que antes.
 */
const NAV_ITEMS: NavEntry[] = [
  // Reorganización 30/10 §1 — Producción en tres partes: Órdenes de trabajo (qué hay que hacer), Gestión
  // (quién lo hace) e Indicadores (cómo vamos, sólo consulta). Lo que sale del menú no se borra: queda
  // `oculta` y se vuelve a mostrar desde ADMIN → Mostrar u ocultar secciones. La ruta sigue habilitada.
  { href: "/proyectos", label: "Órdenes de trabajo", roles: STAFF, grupo: "produccion", ayuda: "Crear órdenes, ver qué hace falta y seguir cada orden" },
  { href: "/ot", label: "Órdenes de trabajo", roles: STAFF, grupo: "produccion", enMenu: false, dentroDe: "/proyectos" },
  { href: "/gestion", label: "Gestión", roles: STAFF, grupo: "produccion", ayuda: "Asignar tareas a operarios y ordenar prioridades" },
  // Mejoras 22/11: Ingeniería va dentro de Producción. Adentro: piezas y hojas de ruta, grilla de tiempos (con el
  // importar desde Excel) y centros y procesos (capacidad, dónde se hace cada proceso y sus valores por defecto).
  { href: "/maestros", label: "Ingeniería", roles: STAFF, grupo: "produccion", ayuda: "Piezas y hojas de ruta, grilla de tiempos, centros y procesos" },
  { href: "/maestros/importar", label: "Importar desde Excel", roles: STAFF, grupo: "produccion", enMenu: false, dentroDe: "/maestros" },
  { href: "/operaciones", label: "Centros y procesos", roles: STAFF, grupo: "produccion", enMenu: false, dentroDe: "/maestros" },
  { href: "/indicadores", label: "Indicadores", roles: STAFF, grupo: "produccion", ayuda: "Resumen, tiempos, paradas y rechazos. Sólo consulta" },

  // Mejoras 22/11 — Gestión de stocks: Stock (una entrada; materia prima, insumos, productos terminados y
  // movimientos son pestañas adentro), Compras y Proveedores.
  { href: "/stock", url: "/stock/finalizado?tipo=fabricada", label: "Stock", roles: STAFF, grupo: "stock", ayuda: "Materia prima, insumos, productos terminados y movimientos" },
  { href: "/stock/finalizado", label: "Productos terminados", roles: STAFF, grupo: "stock", enMenu: false, dentroDe: "/stock" },
  { href: "/stock/materia-prima", label: "Materia prima", roles: STAFF, grupo: "stock", enMenu: false, dentroDe: "/stock" },
  { href: "/stock/insumos", label: "Insumos", roles: STAFF, grupo: "stock", enMenu: false, dentroDe: "/stock" },
  // Prueba 1 (05/11): mientras dura la prueba, Julián (ingeniería) y Adrián (dirección) también entran a Compras.
  { href: "/compras", label: "Compras", roles: [...COMPRAS, "direccion", "ingenieria"], grupo: "stock", ayuda: "Cotizaciones, gastos y pagos" },
  // Comentarios 28/12: los servicios de terceros se gestionan como una compra, al lado de Compras y Proveedores.
  { href: "/tercerizados", label: "Tercerizados", roles: [...STAFF, ...COMPRAS], grupo: "stock", ayuda: "Servicios de terceros: cotizar, mandar con remito, registrar la vuelta y el costo" },
  { href: "/proveedores", label: "Proveedores", roles: [...STAFF, ...COMPRAS], grupo: "stock" },

  // Mejoras 22/11 — Ingeniería: una entrada; adentro, piezas y hojas de ruta y la grilla de tiempos (con el
  // importar desde Excel como botón de la grilla).


  // Servicio técnico (18/12): tablero con alertas, parque instalado en los clientes e informes desde la tablet.
  { href: "/servicio-tecnico", label: "Tablero", roles: SERVICIO, grupo: "servicio", ayuda: "Qué máquina está comprometida, qué servicio vence y qué hay que seguir" },
  { href: "/servicio-tecnico/maquinas", label: "Parque instalado", roles: SERVICIO, grupo: "servicio", ayuda: "Máquinas de cada cliente, su ficha y su historial" },
  { href: "/servicio-tecnico/clientes", label: "Clientes", roles: SERVICIO, grupo: "servicio", ayuda: "Datos de cada cliente y sus máquinas" },
  { href: "/servicio-tecnico/informes/nuevo", label: "Nuevo informe", roles: SERVICIO, grupo: "servicio" },
  { href: "/servicio-tecnico/informes", label: "Informes", roles: SERVICIO, grupo: "servicio", enMenu: false, dentroDe: "/servicio-tecnico/maquinas" },
  { href: "/servicio-tecnico/plantilla", label: "Plantilla de checklist", roles: SERVICIO, grupo: "servicio", enMenu: false, dentroDe: "/servicio-tecnico/maquinas" },

  { href: "/admin/calendario", label: "Calendario", roles: STAFF, grupo: "admin", ayuda: "Feriados, cierres y ausencias" },
  { href: "/usuarios", label: "Usuarios", roles: STAFF, grupo: "admin" },
  { href: "/admin/secciones", label: "Configuración", roles: STAFF, grupo: "admin", ayuda: "Horario del taller y opciones del sistema" },

  { href: "/taller", label: "Mi próxima tarea", roles: ["operario"] },
];

export type SeccionNav = { grupo: GrupoNav | null; items: ItemNav[]; abierta: boolean };

/** Si una sección del menú se ve: lo elegido en ADMIN → Mostrar u ocultar secciones, o el valor por defecto. */
export function seccionVisible(href: string, visibilidad: Record<string, boolean> = {}): boolean {
  const item = NAV_ITEMS.find((i) => i.href === href);
  return visibilidad[href] ?? !item?.oculta;
}

/** Secciones que se pueden mostrar u ocultar desde ADMIN (todas las que tienen ítem propio en el menú). */
export function seccionesConfigurables() {
  return NAV_ITEMS.filter((i) => i.enMenu !== false && !(i.roles.length === 1 && i.roles[0] === "operario")).map((i) => ({
    href: i.href,
    label: i.label,
    grupo: i.grupo ?? null,
    ayuda: i.ayuda,
    ocultaPorDefecto: !!i.oculta,
  }));
}

/** Menú del rol, agrupado por área en el orden de NAV_ITEMS. */
export function getMenu(rol: Usuario["rol"], contadores: Record<string, number> = {}, visibilidad: Record<string, boolean> = {}): SeccionNav[] {
  const secciones: SeccionNav[] = [];
  for (const item of NAV_ITEMS) {
    if (!item.roles.includes(rol) || item.enMenu === false || !seccionVisible(item.href, visibilidad)) continue;
    const grupo = item.grupo ?? null;
    let seccion = secciones.find((s) => s.grupo === grupo);
    if (!seccion) secciones.push((seccion = { grupo, items: [], abierta: !grupo || AREAS_DEL_ROL[rol].includes(grupo) }));
    seccion.items.push({ href: item.href, url: item.url, label: item.label, grupo: item.grupo, ayuda: item.ayuda, contador: contadores[item.href] || undefined });
  }
  return secciones;
}

/** Ítem del menú que corresponde a una ruta (las pestañas marcan a su sección). */
export function itemDelMenu(pathname: string): string | null {
  const entrada = NAV_ITEMS.filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`)).sort(
    (a, b) => b.href.length - a.href.length,
  )[0];
  if (!entrada) return pathname.startsWith("/remitos") ? "/tercerizados" : null;
  // Las fichas de una orden y la creación de órdenes viven dentro de Proyectos.
  return entrada.dentroDe ?? entrada.href;
}

/** Rutas accesibles por rol para el control de acceso real en proxy.ts (ver
 * docs/05-backlog-release-2.md §6) — antes cualquier rol podía entrar a
 * cualquier URL a mano, la navegación era sólo wayfinding. Se deriva de
 * NAV_ITEMS por prefijo, así una sola lista gobierna menú y autorización. */
export function rutaPermitida(rol: Usuario["rol"], pathname: string): boolean {
  if (pathname === "/" || pathname === "/login") return true;
  if (pathname === "/cambiar-clave") return rol !== "operario";

  // Release 3: Remitos se fusionó con Tercerizados (antes "Logística") en el
  // menú (docs/06-backlog-release-3.md §12), pero /remitos sigue existiendo
  // como historial + vista imprimible — accesible para todo el que ya puede
  // entrar a Tercerizados, aunque no tenga su propio ítem de menú.
  // Reorganización 30/10 §5.1: Compras gestiona Tercerizados, así que también entra a los remitos.
  if ([...STAFF, ...COMPRAS].includes(rol) && /^\/remitos(\/|$)/.test(pathname)) return true;

  return NAV_ITEMS.filter((item) => item.roles.includes(rol)).some(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
  );
}
