/** @type {import('next').NextConfig} */
export default {
  // Export static: `npm run build` produce folderul out/ (~1,3 MB de HTML/JS/CSS).
  // Pe Raspberry Pi nu ruleaza Node.js: backend-ul (FastAPI) serveste out/.
  output: 'export',
  // remindere/index.html in loc de remindere.html: merge cu orice server static
  trailingSlash: true,
};
