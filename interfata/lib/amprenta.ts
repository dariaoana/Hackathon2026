// Amprenta de pe telefon (WebAuthn / passkey). Amprenta ramane in telefon: browserul
// semneaza o provocare a casei cu o cheie pe care telefonul o deblocheaza doar cu amprenta.
// Serverul (deploy/acces.py) pastreaza doar cheia publica, in baza de date a casei.

const b64uInBuffer = (s: string) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0)).buffer;
};
const bufferInB64u = (b: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Merge amprenta pe acest dispozitiv? (https + un cititor biometric: amprenta, fata) */
export async function amprentaDisponibila(): Promise<'da' | 'fara-https' | 'fara-senzor'> {
  if (typeof window === 'undefined' || !window.isSecureContext || !window.PublicKeyCredential) return 'fara-https';
  try {
    return (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()) ? 'da' : 'fara-senzor';
  } catch {
    return 'fara-senzor';
  }
}

async function cerere(cale: string, corp: unknown) {
  const r = await fetch(cale, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corp ?? {}) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(String(d.detail ?? 'Eroare'));
  return d;
}

function mesajEroareBrowser(e: unknown): string {
  const n = (e as { name?: string })?.name;
  if (n === 'NotAllowedError') return 'Anulat sau amprenta nu a fost confirmata.';
  if (n === 'InvalidStateError') return 'Acest telefon e deja inregistrat pentru aceasta persoana.';
  if (n === 'SecurityError') return 'Pagina trebuie deschisa pe adresa https a casei (Tailscale).';
  return e instanceof Error ? e.message : 'Eroare necunoscuta';
}

/** Inregistrare: codul vine din QR-ul de pe ecranul casei. */
export async function inregistreazaAmprenta(cod: string): Promise<{ ok: boolean; mesaj: string }> {
  try {
    const { publicKey: o, nume } = await cerere('/acces/inregistrare/start', { cod });
    const cred = (await navigator.credentials.create({
      publicKey: {
        ...o,
        challenge: b64uInBuffer(o.challenge),
        user: { ...o.user, id: b64uInBuffer(o.user.id) },
        excludeCredentials: (o.excludeCredentials ?? []).map((c: { id: string; type: 'public-key' }) => ({ ...c, id: b64uInBuffer(c.id) })),
      },
    })) as PublicKeyCredential | null;
    if (!cred) return { ok: false, mesaj: 'Inregistrarea a fost anulata.' };
    const r = cred.response as AuthenticatorAttestationResponse;
    await cerere('/acces/inregistrare/final', {
      raspuns: {
        id: cred.id, rawId: bufferInB64u(cred.rawId), type: cred.type,
        response: { clientDataJSON: bufferInB64u(r.clientDataJSON), attestationObject: bufferInB64u(r.attestationObject) },
      },
    });
    return { ok: true, mesaj: `Gata! Amprenta lui ${nume} de pe acest telefon poate deschide usa.` };
  } catch (e) {
    return { ok: false, mesaj: mesajEroareBrowser(e) };
  }
}

export type ConectareAmprenta =
  | { ok: true; token: string; rol: string; nume: string; id: number | null; accesRedus: boolean; minor: boolean }
  | { ok: false; blocat: boolean; mesaj: string };

/** Conectarea in aplicatie cu amprenta (in locul PIN-ului): serverul verifica semnatura,
 *  backend-ul da token-ul de sesiune (15 minute, aceleasi drepturi ca la PIN). */
export async function conecteazaCuAmprenta(): Promise<ConectareAmprenta> {
  try {
    const { publicKey: o } = await cerere('/acces/login/start', {});
    const cred = (await navigator.credentials.get({
      publicKey: { ...o, challenge: b64uInBuffer(o.challenge) },
    })) as PublicKeyCredential | null;
    if (!cred) return { ok: false, blocat: false, mesaj: 'Anulat.' };
    const r = cred.response as AuthenticatorAssertionResponse;
    const d = await cerere('/acces/login/final', {
      raspuns: {
        id: cred.id, rawId: bufferInB64u(cred.rawId), type: cred.type,
        response: {
          clientDataJSON: bufferInB64u(r.clientDataJSON), authenticatorData: bufferInB64u(r.authenticatorData),
          signature: bufferInB64u(r.signature), userHandle: r.userHandle ? bufferInB64u(r.userHandle) : null,
        },
      },
    });
    if (!d?.token) return { ok: false, blocat: false, mesaj: 'Casa nu a raspuns.' };
    return { ok: true, token: String(d.token), rol: String(d.rol), nume: String(d.nume), id: d.id ?? null, accesRedus: d.acces_redus === true, minor: d.minor === true };
  } catch (e) {
    const mesaj = mesajEroareBrowser(e);
    return { ok: false, blocat: /Prea multe/.test(mesaj), mesaj };
  }
}

/** Deschiderea usii: telefonul cere amprenta, serverul verifica si deschide usa. */
export async function deschideCuAmprenta(): Promise<{ ok: boolean; mesaj: string }> {
  try {
    const { publicKey: o } = await cerere('/acces/usa/start', {});
    const cred = (await navigator.credentials.get({
      publicKey: { ...o, challenge: b64uInBuffer(o.challenge) },
    })) as PublicKeyCredential | null;
    if (!cred) return { ok: false, mesaj: 'Anulat.' };
    const r = cred.response as AuthenticatorAssertionResponse;
    const d = await cerere('/acces/usa/final', {
      raspuns: {
        id: cred.id, rawId: bufferInB64u(cred.rawId), type: cred.type,
        response: {
          clientDataJSON: bufferInB64u(r.clientDataJSON), authenticatorData: bufferInB64u(r.authenticatorData),
          signature: bufferInB64u(r.signature), userHandle: r.userHandle ? bufferInB64u(r.userHandle) : null,
        },
      },
    });
    return { ok: true, mesaj: String(d.mesaj ?? 'Usa s-a deschis.') };
  } catch (e) {
    return { ok: false, mesaj: mesajEroareBrowser(e) };
  }
}
