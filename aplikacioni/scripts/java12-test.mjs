// Prova reale për Java 12 kundër serverit lokal dhe Neon.
// Krijon të dhëna fiktive J12-*, lëshon kërkesa me sesione të nënshkruara
// nga i njëjti sekret i NextAuth, dhe verifikon gjendjen në databazë.
//
// Përdorimi:
//   1) npm run dev -- -p 3100
//   2) node scripts/java12-test.mjs
//
// Skripti lexon .env.local (i cili është i papublikuar) për DATABASE_URL,
// DATABASE_URL_UNPOOLED dhe NEXTAUTH_SECRET. Nuk printon sekrete.

import fs from "node:fs";
import path from "node:path";
import { neon } from "@neondatabase/serverless";
import { encode } from "next-auth/jwt";

const BASE_URL = process.env.BASE_URL || "http://localhost:3100";

function lexoEnv(skedari) {
  const env = {};
  for (const rresht of fs.readFileSync(skedari, "utf8").split(/\r?\n/)) {
    const m = rresht.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    env[m[1]] = v;
  }
  return env;
}

const env = lexoEnv(path.join(process.cwd(), ".env.local"));
const secret = env.NEXTAUTH_SECRET;
const dbUrl = env.DATABASE_URL_UNPOOLED || env.DATABASE_URL;
if (!secret) throw new Error("NEXTAUTH_SECRET mungon në .env.local");
if (!dbUrl) throw new Error("DATABASE_URL mungon në .env.local");

const db = neon(dbUrl);
const OWNER = "arber2tahiri";
const ARTA = "j12-arta";
const LIRA = "j12-lira";
const HACKER = "j12-hacker";
const COOKIE = "next-auth.session-token";

async function cookiePër(login) {
  const token = await encode({
    secret,
    token: { sub: login, name: login, login },
    maxAge: 60 * 60,
  });
  return `${COOKIE}=${token}`;
}

async function api(rruga, { login, body, method = "POST" } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (login) headers.Cookie = await cookiePër(login);
  const res = await fetch(`${BASE_URL}${rruga}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

async function vendet(id) {
  const [r] = await db`SELECT vende FROM udhetimet WHERE id = ${id}`;
  return r ? Number(r.vende) : null;
}

async function gjendjaKerkeses(id) {
  const [r] = await db`SELECT status FROM kerkesa WHERE id = ${id}`;
  return r ? String(r.status) : null;
}

async function nrNjoftimeve(kerkesaId) {
  const [r] = await db`SELECT COUNT(*)::int AS n FROM njoftimet WHERE kerkesa_id = ${kerkesaId}`;
  return Number(r.n);
}

const rezultatet = [];
function kontrollo(emri, kushti, detaji) {
  rezultatet.push({ emri, ok: Boolean(kushti), detaji });
  const shenja = kushti ? "PASS" : "FAIL";
  console.log(`  [${shenja}] ${emri} — ${detaji}`);
}

function pritKusht(emri, kushti, detaji) {
  kontrollo(emri, kushti, detaji);
  if (!kushti) throw new Error(`Dështoi: ${emri}`);
}

async function pastro() {
  await db`DELETE FROM udhetimet WHERE id LIKE 'J12-%'`;
  await db`DELETE FROM profilet WHERE github_login IN (${ARTA}, ${LIRA}, ${HACKER})`;
}

async function pergatit() {
  await pastro();
  await db`
    INSERT INTO profilet (github_login, roli) VALUES
      (${ARTA}, 'udhetar'),
      (${LIRA}, 'udhetar'),
      (${HACKER}, 'shofer'),
      (${OWNER}, 'shofer')
    ON CONFLICT (github_login) DO UPDATE SET roli = EXCLUDED.roli
  `;
  await db`
    INSERT INTO udhetimet (id, nisja, destinacioni, ora, vendtakimi, vende, pronari, shofer_id)
    VALUES
      ('J12-A', 'J12-A', 'AAB', '23:58', 'Testi A', 2, ${OWNER}, ${OWNER}),
      ('J12-B', 'J12-B', 'AAB', '23:59', 'Testi B', 1, ${OWNER}, ${OWNER}),
      ('J12-C', 'J12-C', 'AAB', '23:57', 'Testi C', 1, NULL, NULL)
  `;
}

async function idKerkese(udhetimiId, login) {
  const [r] = await db`
    SELECT id FROM kerkesa
    WHERE udhetimi_id = ${udhetimiId} AND udhetari_login = ${login}
  `;
  return r ? Number(r.id) : null;
}

async function krijoTeGjithaKerkesat() {
  for (const [login, udhetimiId] of [
    [ARTA, "J12-A"],
    [ARTA, "J12-B"],
    [LIRA, "J12-B"],
    [ARTA, "J12-C"],
  ]) {
    const r = await api("/api/kerkesa", {
      login,
      body: { udhetimiId },
    });
    pritKusht(
      `kërkesa ${udhetimiId} nga ${login}`,
      r.status === 200 && r.json?.sukses === true,
      `HTTP ${r.status}`
    );
  }
  return {
    a: await idKerkese("J12-A", ARTA),
    b1: await idKerkese("J12-B", ARTA),
    b2: await idKerkese("J12-B", LIRA),
    c: await idKerkese("J12-C", ARTA),
  };
}

async function rasti1(idA) {
  console.log("\nRasti 1 · Pranimi i vlefshëm dhe përsëritja");
  const para = await vendet("J12-A");
  const r = await api(`/api/kerkesa/${idA}`, {
    login: OWNER,
    // Fushat e klientit nuk duhet të kenë autoritet.
    body: { vendim: "pranuar", vende: 99, rol: "shofer", ownerId: HACKER },
  });
  const pas = await vendet("J12-A");
  const statusi = await gjendjaKerkeses(idA);
  const njoftimet = await nrNjoftimeve(idA);

  pritKusht("HTTP 200", r.status === 200, `HTTP ${r.status}`);
  pritKusht("sukses", r.json?.sukses === true, JSON.stringify(r.json));
  pritKusht("vendet 2 → 1", para === 2 && pas === 1, `${para} → ${pas}`);
  pritKusht("vetëm 1 vend u ul", r.json?.vende === 1, `vende=${r.json?.vende}`);
  pritKusht("statusi pranuar", statusi === "pranuar", String(statusi));
  pritKusht("1 njoftim", njoftimet === 1, `${njoftimet}`);

  const r2 = await api(`/api/kerkesa/${idA}`, {
    login: OWNER,
    body: { vendim: "pranuar", vende: 99 },
  });
  const pas2 = await vendet("J12-A");
  const njoftimet2 = await nrNjoftimeve(idA);
  pritKusht("përsëritja HTTP 200", r2.status === 200, `HTTP ${r2.status}`);
  pritKusht("përsëritja tashme=true", r2.json?.tashme === true, JSON.stringify(r2.json));
  pritKusht("vendet mbetën 1", pas2 === 1, `${pas2}`);
  pritKusht("nuk u shtua njoftim", njoftimet2 === 1, `${njoftimet2}`);

  const lex = await api("/api/udhetimet/J12-A/gjendja", {
    login: ARTA,
    method: "GET",
  });
  pritKusht(
    "udhëtari lexon të njëjtat vende",
    lex.status === 200 && lex.json?.udhetimi?.vende === 1,
    `HTTP ${lex.status} vende=${lex.json?.udhetimi?.vende}`
  );

  return { idA, para, pas, pas2, njoftimet: njoftimet2 };
}

async function rasti2(idB1, idC) {
  console.log("\nRasti 2 · Serveri refuzon veprimin e palejuar");

  const siUdhetar = await api(`/api/kerkesa/${idB1}`, {
    login: ARTA,
    body: { vendim: "pranuar" },
  });
  pritKusht("udhëtari merr 403", siUdhetar.status === 403, `HTTP ${siUdhetar.status}`);

  const siShoferTjeter = await api(`/api/kerkesa/${idB1}`, {
    login: HACKER,
    body: { vendim: "pranuar" },
  });
  pritKusht(
    "shoferi tjetër merr 403",
    siShoferTjeter.status === 403,
    `HTTP ${siShoferTjeter.status}`
  );

  const paSesion = await api(`/api/kerkesa/${idB1}`, {
    body: { vendim: "pranuar" },
  });
  pritKusht("pa sesion merr 401", paSesion.status === 401, `HTTP ${paSesion.status}`);

  for (const [id, emri] of [
    ["abc", "ID jo numerike"],
    ["0", "ID zero"],
    ["99999999999999999999", "ID jashtë intervalit"],
  ]) {
    const r = await api(`/api/kerkesa/${id}`, {
      login: OWNER,
      body: { vendim: "pranuar" },
    });
    pritKusht(`${emri} → 400`, r.status === 400, `HTTP ${r.status}`);
  }

  const nukEkziston = await api("/api/kerkesa/999999", {
    login: OWNER,
    body: { vendim: "pranuar" },
  });
  pritKusht("ID e panjohur → 404", nukEkziston.status === 404, `HTTP ${nukEkziston.status}`);

  const vendimGaber = await api(`/api/kerkesa/${idB1}`, {
    login: OWNER,
    body: { vendim: "ndoshta" },
  });
  pritKusht("vendim i pavlefshëm → 400", vendimGaber.status === 400, `HTTP ${vendimGaber.status}`);

  const paPronar = await api(`/api/kerkesa/${idC}`, {
    login: OWNER,
    body: { vendim: "pranuar" },
  });
  pritKusht("udhëtim pa pronar → 403", paPronar.status === 403, `HTTP ${paPronar.status}`);

  const vendetB = await vendet("J12-B");
  const statusiB = await gjendjaKerkeses(idB1);
  const vendetC = await vendet("J12-C");
  const statusiC = await gjendjaKerkeses(idC);
  pritKusht("J12-B e paprekur", vendetB === 1 && statusiB === "ne_pritje", `vende=${vendetB} status=${statusiB}`);
  pritKusht("J12-C e paprekur", vendetC === 1 && statusiC === "ne_pritje", `vende=${vendetC} status=${statusiC}`);

  return { vendetB, statusiB, vendetC, statusiC };
}

async function rasti3Runde(rendi) {
  const idB1 = await idKerkese("J12-B", ARTA);
  const idB2 = await idKerkese("J12-B", LIRA);
  const [x, y] = await Promise.all([
    api(`/api/kerkesa/${rendi === "normal" ? idB1 : idB2}`, {
      login: OWNER,
      body: { vendim: "pranuar" },
    }),
    api(`/api/kerkesa/${rendi === "normal" ? idB2 : idB1}`, {
      login: OWNER,
      body: { vendim: "pranuar" },
    }),
  ]);
  const teDy = [x, y];
  const fitues = teDy.filter((r) => r.status === 200 && r.json?.sukses === true);
  const humbes = teDy.filter((r) => r.status === 409);

  const [stat] = await db`
    SELECT
      COUNT(*) FILTER (WHERE status = 'pranuar')::int AS pranuar,
      COUNT(*) FILTER (WHERE status = 'ne_pritje')::int AS ne_pritje
    FROM kerkesa WHERE udhetimi_id = 'J12-B'
  `;
  const vende = await vendet("J12-B");
  const njoftimet = await db`
    SELECT COUNT(*)::int AS n FROM njoftimet n
    JOIN kerkesa k ON k.id = n.kerkesa_id WHERE k.udhetimi_id = 'J12-B'
  `;

  pritKusht(
    `[${rendi}] vetëm 1 fitues`,
    fitues.length === 1,
    `fitues=${fitues.length} statuset=${teDy.map((r) => r.status).join(",")}`
  );
  pritKusht(
    `[${rendi}] humbësi merr 409`,
    humbes.length === 1,
    `409=${humbes.length}`
  );
  pritKusht(
    `[${rendi}] DB: 1 pranuar + 1 në pritje`,
    stat.pranuar === 1 && stat.ne_pritje === 1,
    `pranuar=${stat.pranuar} ne_pritje=${stat.ne_pritje}`
  );
  pritKusht(`[${rendi}] vendet 0`, vende === 0, `vende=${vende}`);
  pritKusht(`[${rendi}] 1 njoftim`, Number(njoftimet[0].n) === 1, `${njoftimet[0].n}`);

  return {
    rendi,
    statuset: teDy.map((r) => r.status),
    fituesi: fitues[0]?.json?.vende,
    pranuar: stat.pranuar,
    ne_pritje: stat.ne_pritje,
    vende,
    njoftimet: Number(njoftimet[0].n),
  };
}

async function rasti3() {
  console.log("\nRasti 3 · Vendi i fundit, dy kërkesa paralelisht");
  const r1 = await rasti3Runde("normal");

  // Rivendos vetëm të dhënat fiktive të testit dhe provo rendin tjetër.
  await db`DELETE FROM kerkesa WHERE udhetimi_id = 'J12-B'`;
  await db`UPDATE udhetimet SET vende = 1 WHERE id = 'J12-B'`;
  for (const login of [ARTA, LIRA]) {
    const r = await api("/api/kerkesa", {
      login,
      body: { udhetimiId: "J12-B" },
    });
    pritKusht(
      `ri-krijimi i kërkesës nga ${login}`,
      r.status === 200 && r.json?.sukses === true,
      `HTTP ${r.status}`
    );
  }
  const r2 = await rasti3Runde("kundërt");

  return [r1, r2];
}

try {
  console.log(`Serveri: ${BASE_URL}`);
  console.log("Po përgatiten të dhënat fiktive J12-* ...");
  await pergatit();
  const ids = await krijoTeGjithaKerkesat();
  console.log(`ID-të: A=${ids.a} B1=${ids.b1} B2=${ids.b2} C=${ids.c}`);

  const p1 = await rasti1(ids.a);
  const p2 = await rasti2(ids.b1, ids.c);
  const p3 = await rasti3();

  console.log("\n=== PËRMBLEDHJE ===");
  console.log(
    JSON.stringify(
      {
        rasti1: p1,
        rasti2: p2,
        rasti3: p3,
        kontrolle: rezultatet.length,
        kaluan: rezultatet.filter((r) => r.ok).length,
        deshtuan: rezultatet.filter((r) => !r.ok).length,
      },
      null,
      2
    )
  );

  const deshtuan = rezultatet.filter((r) => !r.ok);
  if (deshtuan.length > 0) {
    console.error(`\n${deshtuan.length} kontrolle dështuan.`);
    process.exitCode = 1;
  } else {
    console.log(`\nTë gjitha ${rezultatet.length} kontrollet kaluan.`);
  }
} finally {
  await pastro();
}
