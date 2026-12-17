import { withTenant } from "@/lib/access.js";
import { aiStatus } from "@/lib/ai.js";
import { usingCloudDb } from "@/lib/db.js";
import { authEnabled } from "@/lib/session.js";
import { waStatus } from "@/lib/whatsapp.js";

export const dynamic = "force-dynamic";

async function getHandler() {
  return Response.json({ ai: await aiStatus(), whatsapp: waStatus(), db: usingCloudDb() ? "turso" : "local", login: authEnabled() });
}

export const GET = withTenant(getHandler);
