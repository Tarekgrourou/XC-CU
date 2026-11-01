/* Build-time side of src/shared/brand.json: injects the product name into the
 * extension manifest and replaces %BRAND_NAME% / %BRAND_SETTINGS_TITLE% in HTML. */

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const brand = JSON.parse(readFileSync(resolve(root, 'src/shared/brand.json'), 'utf8'));

const htmlTokens = {
  '%BRAND_NAME%': brand.name,
  '%BRAND_SETTINGS_TITLE%': `${brand.name} settings`,
};

/** Vite plugin: brand tokens in every HTML entry (popup, options, preview pages). */
export function brandHtml() {
  return {
    name: 'brand-html',
    transformIndexHtml(html) {
      return Object.entries(htmlTokens).reduce((out, [token, value]) => out.split(token).join(value), html);
    },
  };
}

/** Writes the brand fields into a built manifest.json. */
export function brandManifest(manifestPath) {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.name = brand.name;
  manifest.short_name = brand.shortName;
  manifest.description = brand.description;
  manifest.action = { ...manifest.action, default_title: brand.name };
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
}
