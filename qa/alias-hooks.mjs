/**
 * Teaches plain Node the import aliases Vite resolves.
 *
 * The app imports `services/auth.service`, `utils/permission` and so on —
 * bare specifiers that Vite maps to `src/`, and that Node would otherwise try
 * to load from node_modules. Without this, any test that imports a module
 * which uses an alias fails with ERR_MODULE_NOT_FOUND.
 *
 * Loaded with `--import ./qa/alias-hooks.mjs`. Tests that import only
 * relative paths do not need it, but it is harmless to them.
 */
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SRC = new URL("../src/", import.meta.url);

// The top-level folders under src/ that are importable as bare specifiers.
// Vite's config treats src/ as a root, so anything directly inside it counts.
const ALIASES = new Set([
  "components",
  "constants",
  "contexts",
  "hooks",
  "pages",
  "routes",
  "services",
  "styles",
  "utils",
]);

/** Node needs the extension; the source omits it. Try the usual ones. */
const withExtension = (url) => {
  if (existsSync(fileURLToPath(url))) return url;
  for (const ext of [".js", ".jsx", ".mjs", "/index.js", "/index.jsx"]) {
    const candidate = new URL(url.href + ext);
    if (existsSync(fileURLToPath(candidate))) return candidate;
  }
  return url; // let Node report the failure with its own message
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    const top = specifier.split("/")[0];
    if (ALIASES.has(top)) {
      return {
        url: withExtension(new URL(specifier, SRC)).href,
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});
