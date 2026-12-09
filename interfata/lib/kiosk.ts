// Fara 'use client': layout-ul (server) le pune ca script inline in <head>, ca sa ruleze
// inainte de prima afisare (fara clipire de bara de scroll sau de tema gresita).

// Modul kiosk (ecranul Pi-ului): tinut minte pe durata ferestrei.
export const SCRIPT_KIOSK = `try{var k=new URLSearchParams(location.search).has('kiosk');if(k)sessionStorage.setItem('kiosk','1');if(k||sessionStorage.getItem('kiosk')==='1')document.documentElement.classList.add('kiosk')}catch(e){}`;

// Ecranul de pornire: ?pornire in adresa (kiosk.sh, la pornirea Pi-ului) il arata mereu;
// altfel, daca s-a vazut deja in aceasta fereastra, nu-l mai aratam (fara clipire).
export const SCRIPT_PORNIT = `try{if(new URLSearchParams(location.search).has('pornire'))sessionStorage.removeItem('casa-pornit');else if(sessionStorage.getItem('casa-pornit'))document.documentElement.classList.add('pornit')}catch(e){}`;

// Tema si luminozitatea salvate (lib/tema.tsx). Automata: intunecata intre 20:00 si 07:00.
export const SCRIPT_TEMA = `try{var t=localStorage.getItem('casa-tema')||'automata',h=new Date().getHours(),d=t==='intunecata'||(t==='automata'&&(h>=20||h<7));if(d)document.documentElement.classList.add('dark');var l=parseFloat(localStorage.getItem('casa-luminozitate'));if(l&&l>=0.6&&l<=1.3&&Math.abs(l-1)>0.01)document.documentElement.style.setProperty('--luminozitate',String(l))}catch(e){}`;
