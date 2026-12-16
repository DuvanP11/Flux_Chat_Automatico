"use client";
import QRCode from "qrcode";
import { useEffect, useState } from "react";

/** Código QR con el logo de Flux al centro (corrección de errores alta, así el logo no impide leerlo). */
export default function QR({ value, size = 220, expired = false }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(value, { errorCorrectionLevel: "H", margin: 1, width: size * 2, color: { dark: "#0b0a33", light: "#ffffff" } })
      .then((u) => live && setSrc(u)).catch(() => live && setSrc(""));
    return () => { live = false; };
  }, [value, size]);
  return (
    <div className={`qr ${expired ? "expired" : ""}`} style={{ width: size + 24, height: size + 24 }}>
      {src ? <img src={src} alt="Código QR" width={size} height={size} /> : <span className="qr-wait" />}
      <span className="qr-logo" aria-hidden="true"><img src="/logo.svg" alt="" /></span>
    </div>
  );
}
