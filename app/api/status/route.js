import { aiStatus } from "@/lib/ai.js";
import { waStatus } from "@/lib/whatsapp.js";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ ai: aiStatus(), whatsapp: waStatus() });
}
