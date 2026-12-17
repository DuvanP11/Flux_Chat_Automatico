import { convFor, getViewer, withTenant } from "@/lib/access.js";
import { getMedia, inlineSafe } from "@/lib/media.js";
import { embedOrigins } from "@/next.config.mjs";

export const dynamic = "force-dynamic";

/**
 * Sirve un archivo de un chat (solo con sesión: lo exige el middleware).
 * Fotos, audios, videos y PDF se muestran en Flux; cualquier otro tipo se descarga y nunca se interpreta como página
 * (CSP sandbox + nosniff), así un archivo malicioso no puede ejecutar nada dentro de Flux.
 */
async function getHandler(req, { params }) {
  const { id } = await params;
  const f = await getMedia(id);
  if (!f) return new Response("No encontrado", { status: 404 });
  // FluxLink: solo quien puede ver el chat ve sus archivos (los del Laboratorio son del administrador).
  try { const v = await getViewer(req); await convFor(v, f.conv_id); /* también el administrador: solo archivos de la empresa actual */ } catch { return new Response("No encontrado", { status: 404 }); }
  const inline = inlineSafe(f.mime) && new URL(req.url).searchParams.get("dl") !== "1";
  const name = (f.name || `archivo-${f.id}`).replace(/["\r\n]/g, "");
  const headers = {
    "content-type": inline ? f.mime : "application/octet-stream",
    "content-length": String(f.data.length),
    "content-disposition": `${inline ? "inline" : "attachment"}; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    "x-content-type-options": "nosniff",
    // sandbox: el archivo no puede ejecutar nada. Los PDF van sin él porque el visor de PDF del navegador lo necesita.
    "content-security-policy": `default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'${embedOrigins.map((o) => " " + o).join("")}${f.mime === "application/pdf" && inline ? "" : "; sandbox"}`,
    "referrer-policy": "same-origin",
    "cache-control": "private, max-age=31536000, immutable",
    "accept-ranges": "none",
  };
  return new Response(f.data, { headers });
}

export const GET = withTenant(getHandler);
