// Empresa de la petición en curso (Flux es multiempresa). Cada ruta corre «dentro» de una empresa y todo lo que lee o
// escribe (ajustes, entrenamiento, chats, equipos, memoria, herramientas, consumo de IA) queda filtrado por ella.
// Sin contexto (scripts, instalaciones de una sola empresa) se usa la empresa 1: así lo existente sigue igual.
import { AsyncLocalStorage } from "node:async_hooks";

const als = (globalThis.__fluxTenant ??= new AsyncLocalStorage());

export const DEFAULT_COMPANY = 1;
export const COMPANY_COOKIE = "flux_company";
export const companyId = () => als.getStore()?.id ?? DEFAULT_COMPANY;
/** Ejecuta `fn` como la empresa `id`. */
/** waPhone: id del número de WhatsApp de la empresa (si tiene uno propio). */
export const runAs = (id, fn, waPhone = null) => als.run({ id: Number(id) || DEFAULT_COMPANY, waPhone }, fn);
export const companyWaPhone = () => als.getStore()?.waPhone ?? null;
