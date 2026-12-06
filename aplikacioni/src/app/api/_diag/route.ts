import { getSql } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const url = process.env.DATABASE_URL;
  const info: Record<string, unknown> = {
    hasDb: Boolean(url),
    len: url ? url.length : 0,
    host: (() => {
      try {
        return new URL(url as string).host;
      } catch {
        return null;
      }
    })(),
  };
  try {
    const sql = getSql();
    const rows = await sql`select count(*)::int as n from udhetimet`;
    return Response.json({ ...info, ok: true, count: rows[0].n });
  } catch (e) {
    const err = e as Error;
    return Response.json(
      { ...info, ok: false, name: err.name, error: err.message },
      { status: 500 }
    );
  }
}
