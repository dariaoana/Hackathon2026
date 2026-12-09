// Fara 'use client': il foloseste layout-ul (server) ca script inline in <head>.
// Ruleaza in <head>, inainte sa apara pagina: fara nicio clipa cu bara de scroll vizibila.
export const SCRIPT_KIOSK = `try{var k=new URLSearchParams(location.search).has('kiosk');if(k)sessionStorage.setItem('kiosk','1');if(k||sessionStorage.getItem('kiosk')==='1')document.documentElement.classList.add('kiosk')}catch(e){}`;
