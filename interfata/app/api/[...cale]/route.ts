import { NextResponse } from 'next/server';

// Proxy către backend-ul de pe Raspberry Pi (Persoana 2). Browserul vorbește doar cu
// interfața; adresa backend-ului (PI_API_URL) rămâne pe server.
// Sunt permise DOAR rutele de mai jos.
const PERMISE = [/^comenzi$/, /^ajutor$/, /^auth\/pin$/, /^alerte\/\d+\/confirma$/];

export async function POST(req: Request, { params }: { params: Promise<{ cale: string[] }> }) {
  const cale = (await params).cale.join('/');
  if (!PERMISE.some((r) => r.test(cale))) return NextResponse.json({ ok: false }, { status: 404 });

  const baza = process.env.PI_API_URL;
  if (!baza) return NextResponse.json({ ok: false, motiv: 'PI_API_URL lipsește' }, { status: 503 });

  const auth = req.headers.get('authorization');
  try {
    const r = await fetch(`${baza}/${cale}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) },
      body: await req.text(),
      cache: 'no-store',
    });
    const corp = await r.text();
    return new NextResponse(corp, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/json' } });
  } catch {
    return NextResponse.json({ ok: false, motiv: 'backend indisponibil' }, { status: 502 });
  }
}
