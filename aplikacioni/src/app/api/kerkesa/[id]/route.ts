import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { pergjigjuKerkeses } from "@/lib/kerkesa";

// Pranimi/refuzimi: kontratë e rreptë, identitet nga sesioni, pronësi nga
// udhëtimi. Trupi pranon vetëm `vendim`; çdo fushë tjetër (rol, ownerId,
// vende) injorohet.
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json(
      { gabim: "Nuk je i autentikuar." },
      { status: 401 }
    );
  }

  const shoferLogin =
    (session.user as { login?: string }).login?.trim() ?? "";
  if (!shoferLogin) {
    return NextResponse.json(
      { gabim: "Nuk mund të identifikohemi nga sesioni." },
      { status: 400 }
    );
  }

  const { id } = await params;
  if (!/^[1-9]\d*$/.test(id)) {
    return NextResponse.json(
      { gabim: "ID e kërkesës e pavlefshme." },
      { status: 400 }
    );
  }

  const kerkesaId = Number(id);
  if (!Number.isSafeInteger(kerkesaId)) {
    return NextResponse.json(
      { gabim: "ID e kërkesës e pavlefshme." },
      { status: 400 }
    );
  }

  const body = await req.json().catch(() => null);
  const vendim = body?.vendim;

  if (vendim !== "pranuar" && vendim !== "refuzuar") {
    return NextResponse.json(
      { gabim: "Vendim i pavlefshëm." },
      { status: 400 }
    );
  }

  const rez = await pergjigjuKerkeses(kerkesaId, shoferLogin, vendim);
  if (!rez.ok) {
    const statusi =
      rez.kodi === "pa_leje"
        ? 403
        : rez.kodi === "nuk_u_gjet"
          ? 404
          : rez.kodi === "pa_vende"
            ? 409
            : rez.kodi === "db"
              ? 500
              : 400;
    return NextResponse.json({ gabim: rez.arsyeja }, { status: statusi });
  }

  return NextResponse.json({
    sukses: true,
    vendim,
    tashme: rez.tashme ?? false,
    ...(rez.vende === undefined ? {} : { vende: rez.vende }),
  });
}
