import css from '../styles/content.css?inline';

export function applyStyles(shadow: ShadowRoot) {
  try {
    // Constructable sheets aren't subject to the page's style-src CSP.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    shadow.adoptedStyleSheets = [sheet];
  } catch {
    const style = document.createElement('style');
    style.textContent = css;
    shadow.appendChild(style);
  }
}
