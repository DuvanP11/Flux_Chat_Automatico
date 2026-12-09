import { createHmac, timingSafeEqual } from "node:crypto";

/** WhatsApp Business (Meta Cloud API). Sin las variables de entorno no envía nada. */
const GRAPH = "https://graph.facebook.com/v25.0";
export function waConfig() {
  const token = process.env.WHATSAPP_TOKEN?.trim(), phoneId = process.env.WHATSAPP_PHONE_ID?.trim();
  return token && phoneId ? { token, phoneId } : null;
}
export const waStatus = () => ({ configured: !!waConfig() && !!process.env.WHATSAPP_APP_SECRET?.trim() && !!process.env.WHATSAPP_VERIFY_TOKEN?.trim() });

export async function sendText(to, body) {
  const cfg = waConfig(); if (!cfg) throw new Error("WhatsApp no está configurado.");
  const res = await fetch(`${GRAPH}/${cfg.phoneId}/messages`, {
    method: "POST", headers: { authorization: `Bearer ${cfg.token}`, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: String(to).replace(/\D/g, ""), type: "text", text: { body } }), signal: AbortSignal.timeout(20_000),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.messages?.[0]?.id) throw new Error(`WhatsApp respondió ${res.status} (código ${j.error?.code ?? "?"}).`);
  return j.messages[0].id;
}

export function verifySignature(raw, header) {
  const secret = process.env.WHATSAPP_APP_SECRET?.trim();
  if (!secret || !header?.startsWith("sha256=")) return false;
  const good = createHmac("sha256", secret).update(raw).digest(), given = Buffer.from(header.slice(7), "hex");
  return given.length === good.length && timingSafeEqual(given, good);
}

/** Textos entrantes del webhook (audios, imágenes y demás se ignoran por ahora). */
export function parseInbound(body) {
  const out = [];
  for (const e of body?.entry ?? []) for (const ch of e?.changes ?? []) {
    const v = ch?.value; const names = Object.fromEntries((v?.contacts ?? []).map((c) => [c.wa_id, c.profile?.name]));
    for (const m of v?.messages ?? []) {
      const text = m.type === "text" ? m.text?.body : m.type === "button" ? m.button?.text : m.type === "interactive" ? (m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title) : null;
      if (m.from && m.id && text?.trim()) out.push({ from: m.from, id: m.id, text: text.trim().slice(0, 2000), name: names[m.from] ?? null });
    }
  }
  return out;
}
