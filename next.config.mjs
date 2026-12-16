// Flux se puede mostrar dentro del panel de Fluxa (ventana emergente del módulo Chat), y solo ahí.
// FLUX_EMBED_ORIGINS: orígenes que pueden incrustar Flux, separados por espacio (p. ej. "https://fluxa-ia.com").
// Por defecto: https://fluxa-ia.com en producción y el panel local de Fluxa (puerto 8000) en desarrollo.
export const embedOrigins = (process.env.FLUX_EMBED_ORIGINS
  ?? (process.env.NODE_ENV === "production" ? "https://fluxa-ia.com https://www.fluxa-ia.com" : "http://localhost:8000 http://127.0.0.1:8000"))
  .split(/\s+/).filter((o) => /^https?:\/\/[\w.-]+(:\d+)?$/.test(o));

// En desarrollo, el celular abre Flux por la IP de este computador en la red (QR de FluxLink).
import { networkInterfaces } from "node:os";
const lanHosts = process.env.NODE_ENV === "production" ? [] : Object.values(networkInterfaces()).flat()
  .filter((i) => i && i.family === "IPv4" && !i.internal).map((i) => i.address);

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  allowedDevOrigins: lanHosts,
  devIndicators: false,
  serverExternalPackages: ["@libsql/client", "libsql"],
  async headers() {
    return [{
      // Los archivos de los chats (/api/media) llevan su propia política, más estricta (ver esa ruta).
      source: "/((?!api/media/).*)",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "same-origin" },
        // Reemplaza a X-Frame-Options: DENY. Nadie más puede meter Flux en un iframe.
        { key: "Content-Security-Policy", value: `frame-ancestors 'self'${embedOrigins.map((o) => " " + o).join("")}` },
      ],
    }];
  },
};
export default nextConfig;
