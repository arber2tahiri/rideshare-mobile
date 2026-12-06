# Java 12 · Një vend, një pranim i sigurt

Projekti: https://github.com/arber2tahiri/rideshare-mobile

## Rasti im

Rasti 3 · Vendi i fundit, vetëm një fitues

Kodi personal i rastit: P12-785
GitHub: arber2tahiri

## Çfarë ndërtova

Pranimi i kërkesës u forcua në server, pa ndryshuar skemën. Rruga
`POST /api/kerkesa/[id]` tani:

- pranon vetëm `id` numerike pozitive (`/^[1-9]\d*$/` dhe
  `Number.isSafeInteger`); `abc`, `0`, numra negativë dhe vlera jashtë
  intervalit refuzohen me `400` para çdo leximi ose shkrimi në databazë;
- pranon vetëm `vendim` me vlerën `pranuar` ose `refuzuar`; çdo fushë tjetër
  në trup (`vende`, `rol`, `ownerId`) injorohet;
- merr identitetin vetëm nga sesioni i nënshkruar (`session.user.login`), pa
  rrugë rezervë nga emri i shfaqur;
- e lexon pronarin nga udhëtimi (`shofer_id` ose `pronari`), jo nga klienti.
  Nëse udhëtimi nuk ka pronar ose sesioni nuk përputhet, kthen `403`; kushti i
  pronësisë përsëritet edhe brenda SQL-së;
- e bën uljen e vendit pretendimin atomik: `UPDATE udhetimet ... WHERE vende >
  0 RETURNING vende`. Statusi `pranuar` dhe njoftimi shkruhen vetëm nëse kjo
  ulje ka ndodhur vërtet, në të njëjtin transaksion. Kështu nuk mbështetemi te
  kufizimi `CHECK (vende >= 0)` si zëvendësim i rrjedhës;
- pas një pretendimi të dështuar rilexon gjendjen e re për të dalluar `409`
  (nuk ka më vende / kërkesa u trajtua) nga përsëritja idempotente;
- përsëritja e së njëjtës ID kthen `200` me `tashme: true`, vendet aktuale dhe
  nuk ul vend përsëri, nuk shton njoftim të dytë.

Kodet e përgjigjes: `400` hyrje e pavlefshme, `401` pa sesion, `403` jo
shofer pronar, `404` kërkesë e panjohur, `409` pa vende ose konflikt, `500`
gabim databaze. U hoq edhe rruga rezervë e panelit që kthente kërkesat e të
gjithë shoferëve kur shoferi nuk kishte kërkesa.

## Skedarët e ndryshuar

- `aplikacioni/src/app/api/kerkesa/[id]/route.ts` — validimi i ID-së dhe i
  `vendim`, identiteti nga sesioni, hartëzimi i kodit të gabimit në HTTP.
- `aplikacioni/src/lib/kerkesa.ts` — pronari i detyrueshëm, pretendimi atomik
  i vendit me kusht `vende > 0`, rileximi i gjendjes pas dështimit,
  përsëritja idempotente dhe heqja e rrugës rezervë të panelit.
- `aplikacioni/src/app/api/kerkesa/route.ts` dhe
  `aplikacioni/src/app/api/udhetimet/[id]/gjendja/route.ts` — identiteti
  merret vetëm nga `login` i sesionit.
- `aplikacioni/src/app/page.tsx`,
  `aplikacioni/src/app/udhetimi/[id]/kerkesa/page.tsx` dhe
  `aplikacioni/src/components/KerkesaButoni.tsx` — pastrim i gabimeve të
  lint-it që dolën gjatë verifikimit (Link, thonjëza, gjendja fillestare).
- `aplikacioni/scripts/java12-test.mjs` — skripti i provës me sesione të
  nënshkruara, të dhëna fiktive `J12-*` dhe verifikim direkt në Neon.
- Skema nuk ndryshoi.

## Provat

Provat u ekzekutuan në serverin lokal Next.js (`http://localhost:3100`)
kundër bazës reale Neon, me skriptin `scripts/java12-test.mjs`. Sesionet u
nënshkruan me të njëjtin `NEXTAUTH_SECRET` që serveri lokal përdor për
`getServerSession`; identitetet ishin shoferi pronar `arber2tahiri`,
udhëtarët `j12-arta` dhe `j12-lira`, dhe shoferi tjetër `j12-hacker`.
Të dhënat e provës u fshinë në fund.

### Rasti 1 — Pranimi i vlefshëm dhe përsëritja

Udhëtimi `J12-A`, 2 vende, pronar `arber2tahiri`; kërkesa `14` nga
`j12-arta`. Trupi i pranimit përmbante edhe `vende: 99`, `rol: "shofer"` dhe
`ownerId: "j12-hacker"` për të provuar se klienti nuk ka autoritet.

Pritshmëria: pranimi kalon, vendet 2 → 1, vetëm një njoftim; përsëritja nuk
ul vend dhe nuk shton njoftim.

Vëzhgimi: Kaloj — `POST /api/kerkesa/14` ktheu `200`
`{"sukses":true,"vendim":"pranuar","tashme":false,"vende":1}`. Vendet shkuan
**2 → 1**, statusi u bë `pranuar`, u krijua **1** njoftim. Përsëritja e së
njëjtës ID ktheu `200` `{"sukses":true,"tashme":true,"vende":1}`; vendet
mbetën **1** dhe njoftimet mbetën **1**. Leximi i udhëtarit
(`GET /api/udhetimet/J12-A/gjendja`) ktheu `200` me `vende = 1`.

### Rasti 2 — Serveri refuzon veprimin e palejuar

Pritshmëria: pa sesion `401`; udhëtar ose shofer tjetër `403`; ID e
pavlefshme `400`; ID e panjohur `404`; udhëtim pa pronar `403`; të dhënat
nuk ndryshojnë.

Vëzhgimi: Kaloj —
- udhëtari `j12-arta` pranonte kërkesën `15` të vet → **403**;
- shoferi tjetër `j12-hacker` (rol `shofer`) → **403**;
- pa cookie sesioni → **401**;
- `abc`, `0` dhe `99999999999999999999` → **400**;
- `999999` → **404**;
- `vendim: "ndoshta"` → **400**;
- udhëtimi `J12-C` pa pronar, kërkesa `17` → **403**.

Pas të gjitha provave, `J12-B` kishte ende **1** vend dhe status
`ne_pritje`; `J12-C` kishte ende **1** vend dhe status `ne_pritje`.

### Rasti 3 — Vendi i fundit, dy kërkesa paralelisht

Udhëtimi `J12-B`, 1 vend, pronar `arber2tahiri`; kërkesat `15` (`j12-arta`)
dhe `16` (`j12-lira`). Të dy pranimet u nisën me `Promise.all`, pa pritur
përgjigjen e së parës.

Pritshmëria: vetëm një pranim, vendet 0, tjetra mbetet `ne_pritje`, një
njoftim.

Vëzhgimi: Kaloj — rendi normal ktheu statuset **409** dhe **200**; në
databazë mbetën **1 pranuar + 1 në pritje**, **0 vende** dhe **1 njoftim**.
Pastaj u rivendos vetëm testi (1 vend, kërkesat u fshinë dhe u krijuan
përsëri si `18` dhe `19`) dhe u provua rendi i kundërt: statuset **200** dhe
**409**, me të njëjtën gjendje përfundimtare **1 pranuar + 1 në pritje, 0
vende, 1 njoftim**. Fituesi ndryshoi sipas rendit, numri i pranimeve mbeti 1.

## Verifikim teknik

- `npx tsc --noEmit` — pa gabime.
- `npm run lint` — pa gabime.
- `npm run build` — Compiled successfully; rruga `/api/kerkesa/[id]` del si
  dinamike.
- `node scripts/java12-test.mjs` — **38/38 kontrolle kaluan**, 0 dështuan.

## Kufizimet

- Sesionet e provës u nënshkruan lokalisht me `NEXTAUTH_SECRET` në vend të
  kalimit nëpër GitHub OAuth, sepse hapja e shfletuesit nuk automatizohet.
  Serveri verifikoi të njëjtin cookie të nënshkruar dhe i lexoi identitetet
  nga sesioni; kodi i autorizimit është i njëjti si në prodhim.
- Provat u bënë me server lokal dhe bazë reale Neon, jo me ngarkesë prodhimi.
- Garanca provohet me dy thirrje HTTP paralelisht; nuk është test stresi.
- Të dhënat `J12-*` ishin fiktive dhe u fshinë pas provës; të dhënat reale
  nuk u prekën.

## Versionet

Para: https://github.com/arber2tahiri/rideshare-mobile/commit/4e9e25f25584ad2d6be1e01be7388d3e00d228e8
Pas: https://github.com/arber2tahiri/rideshare-mobile/commit/08c0ec4f6fe160c336d1bc5f1978add22d9f2e47

## Ndihma nga AI

Kontratën e rrugës, kontrollin e pronësisë, pretendimin atomik të vendit dhe
skriptin e provës i ndërtova me ndihmën e asistentit AI (OpenCode), duke
ndjekur modelin ekzistues të `kerkesa` dhe `GjendjaUdhetimit`. Skripti u
ekzekutua kundër Neon-it real dhe të 38 kontrollet u verifikuan; vëzhgimet në
raport janë marrë nga ai ekzekutim.
