// Stilul paginilor de urgență (în flash, PROGMEM). Aceleași culori ca tema întunecată
// a interfeței principale (interfata/app/globals.css): 0d1b2a · 1b263b · 778da9 · e0e1dd,
// stările 2a9d8f (OK) · e9c46a (atenție) · e76f51 (alertă).
// Fără fonturi externe, fără imagini, fără JavaScript: pagina trebuie să meargă pe orice
// telefon, direct de pe placă, și pe ecranul casei (prin Raspberry Pi), cu lumina redusă.
#pragma once
#include <pgmspace.h>

const char CSS[] PROGMEM =
  ":root{color-scheme:dark}"
  "body{margin:0;font:18px/1.45 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;background:#0d1b2a;color:#e0e1dd}"
  "header{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:12px}"
  ".pl{display:inline-flex;align-items:center;gap:8px;padding:8px 14px;border-radius:999px;background:#1b263b;"
  "font-size:16px;font-weight:600;box-shadow:inset 0 1px 0 #ffffff12,0 10px 24px -12px #000}"
  ".pt{width:9px;height:9px;border-radius:50%;background:#e9c46a}"
  ".b{margin:8px 12px;padding:12px 16px;border-radius:20px;font-weight:700}"
  ".r{background:#e76f51;color:#fff}.g{background:#e9c46a;color:#264653}"
  ".i{background:#1b263b;color:#c5cfdc;font-weight:500;font-size:16px}"
  "main{padding:4px 12px;display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}"
  ".c{background:#1b263b;border-radius:22px;padding:14px 16px;box-shadow:inset 0 1px 0 #ffffff12,0 18px 36px -24px #000}"
  ".c h2{display:flex;align-items:center;gap:8px;margin:0 0 4px;font-size:19px;font-weight:600;letter-spacing:-.01em}"
  ".c h2:before{content:'';flex:none;width:10px;height:10px;border-radius:50%;background:#778da9}"
  ".c p{margin:2px 0;color:#8fa1bd}.c b{color:#e0e1dd}"
  ".ok h2:before{background:#3fb3a3}.df h2:before{background:#e9c46a}"
  ".al{background:#4a1f1a;box-shadow:inset 0 0 0 2px #e76f51}.al h2:before{background:#e76f51}.al p{color:#ffd9cf}"
  ".v{grid-template-columns:repeat(auto-fit,minmax(240px,1fr))}.v .c p{display:flex;justify-content:space-between;gap:12px}"
  "nav{display:flex;flex-wrap:wrap;gap:8px;padding:12px}form{display:inline}"
  ".bt,button{display:inline-flex;align-items:center;justify-content:center;min-height:52px;padding:0 22px;border:0;"
  "border-radius:999px;font:600 18px system-ui,sans-serif;color:#fff;text-decoration:none;"
  "background:linear-gradient(180deg,#33b3a4,#2a9d8f);box-shadow:inset 0 1px 0 #ffffff33,0 10px 22px -12px #2a9d8f}"
  ".sec{background:#1b263b;color:#e0e1dd;box-shadow:inset 0 1px 0 #ffffff12,0 10px 24px -12px #000}"
  "footer{padding:8px 16px 16px;color:#778da9;font-size:13px}"
  // iconița bateriei: contur + umplere pe procent (verde / galben sub 50% / roșu sub 20%)
  ".ic{position:relative;display:inline-block;width:1.9em;height:.95em;margin-right:.35em;padding:2px;"
  "border:2px solid currentColor;border-radius:.3em;box-sizing:border-box;vertical-align:-.12em}"
  ".ic:after{content:'';position:absolute;right:-.32em;top:25%;width:.18em;height:50%;background:currentColor;border-radius:0 2px 2px 0}"
  ".ic i{display:block;height:100%;border-radius:2px;background:#3fb3a3}"
  ".ic .bg{background:#e9c46a}.ic .br{background:#e76f51}.ic .bn{background:#778da9;opacity:.5}"
  // STANDBY (ecranul casei pe baterie): doar ora și bateria, aproape negru, fără animații
  ".sb{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2vh;"
  "padding:4vh 4vw;box-sizing:border-box;background:#02060b;color:#aab6c6;text-align:center;text-decoration:none}"
  ".ceas{font-size:min(28vw,56vh);font-weight:200;line-height:.9;letter-spacing:-.05em;color:#d5dbe3;font-variant-numeric:tabular-nums}"
  ".bat{font-size:min(7vw,9vh);color:#8fa1bd;font-variant-numeric:tabular-nums}"
  ".ind{font-size:14px;color:#3a4859}"
  ".sbal{background:#7a1c12;color:#fff}.sbal .ceas{font-size:min(16vw,26vh);color:#fff}.sbal .bat,.sbal .ind{color:#ffd9cf}"
  ".mare{font-size:min(8vw,11vh);font-weight:700;line-height:1.1}.sub{font-size:min(5vw,6vh)}";
