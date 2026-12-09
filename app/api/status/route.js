import { aiStatus } from "@/lib/ai.js";
import { usingCloudDb } from "@/lib/db.js";
import { authEnabled } from "@/lib/session.js";
import { waStatus } from "@/lib/whatsapp.js";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ ai: await aiStatus(), whatsapp: waStatus(), db: usingCloudDb() ? "turso" : "local", login: authEnabled() });
}
