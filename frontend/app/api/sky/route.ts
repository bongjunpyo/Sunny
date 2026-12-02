import { getSeoulSky } from "@/lib/server/kma-sky";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(await getSeoulSky(), { headers: { "Cache-Control": "no-store" } });
}
