import { NextResponse } from 'next/server';

// Proxy catre backend-ul de pe Raspberry Pi (Persoana 2). Browserul vorbeste doar cu
// interfata; adresa backend-ului (PI_API_URL) ramane pe server.
// Sunt permise DOAR rutele de mai jos.
const PERMISE: Record<'GET' | 'POST', RegExp[]> = {
  POST: [/^comenzi$/, /^ajutor$/, /^auth\/pin$/, /^alerte\/\d+\/confirma$/, /^remindere$/, /^locatari$/, /^locatari\/\d+\/sterge$/],
  GET: [/^remindere$/, /^locatari$/, /^jurnal$/],
};

type Ctx = { params: Promise<{ cale: string[] }> };

async function proxy(metoda: 'GET' | 'POST', req: Request, { params }: Ctx) {
  const cale = (await params).cale.join('/');
  if (!PERMISE[metoda].some((r) => r.test(cale))) return NextResponse.json({ ok: false }, { status: 404 });

  const baza = process.env.PI_API_URL;
  if (!baza) return NextResponse.json({ ok: false, motiv: 'PI_API_URL lipseste' }, { status: 503 });

  const auth = req.headers.get('authorization');
  try {
    const r = await fetch(`${baza}/${cale}`, {
      method: metoda,
      headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) },
      body: metoda === 'POST' ? await req.text() : undefined,
      cache: 'no-store',
    });
    return new NextResponse(await r.text(), { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/json' } });
  } catch {
    return NextResponse.json({ ok: false, motiv: 'backend indisponibil' }, { status: 502 });
  }
}

export const GET = (req: Request, ctx: Ctx) => proxy('GET', req, ctx);
export const POST = (req: Request, ctx: Ctx) => proxy('POST', req, ctx);
