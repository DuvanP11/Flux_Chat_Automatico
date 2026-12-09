import { Poppins } from "next/font/google";
import Shell from "./components/Shell";
import "./globals.css";

const poppins = Poppins({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-poppins", display: "swap" });

export const metadata = {
  title: "Flux · Fluxa",
  description: "Bandeja de chats con el agente Flux de Fluxa",
  manifest: "/manifest.webmanifest",
  icons: { icon: [{ url: "/logo.svg", type: "image/svg+xml" }, { url: "/icons/icon-192.png", sizes: "192x192" }], apple: "/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Flux", statusBarStyle: "black-translucent" },
};
export const viewport = { themeColor: "#0e0f12", width: "device-width", initialScale: 1, viewportFit: "cover" };

// Aplica la paleta guardada antes de pintar (evita el parpadeo de colores).
const themeBoot = `try{var t=localStorage.getItem('flux-theme');if(t)document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }) {
  return (
    <html lang="es" className={poppins.variable} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeBoot }} /></head>
      <body><Shell>{children}</Shell></body>
    </html>
  );
}
