/**
 * Icon tokens of a text, such as {gear}: the place where an icon stands inside a sentence.
 * The locale files keep the plain token, so a translation can put the icon where its grammar wants it;
 * the one place that draws a text (i18n.ts) swaps the token for the icon the named part of the window uses.
 */
const FONT_ICONS: Record<string, { name: string; className: string }> = {
  // The shared "settings key" colour (same class as the gears in the first-run window)
  gear: { name: 'settings', className: 'settings-key-icon' },
  modelIcon: { name: 'neurology', className: 'text-icon' }
};
// WHY copied from the heading: this icon is a drawing, not a font glyph, and the heading holds the only copy of it
const COLLECTION_ICON = 'collectionIcon';
const TOKEN = new RegExp(`\\{(${[...Object.keys(FONT_ICONS), COLLECTION_ICON].join('|')})\\}`);

export const hasIconToken = (text: string): boolean => TOKEN.test(text);

/** Text and token names in turn: the odd entries are the names of the tokens. */
export function splitIconTokens(text: string): string[] {
  return text.split(new RegExp(TOKEN, 'g'));
}

function icon(token: string): Element | null {
  if (token === COLLECTION_ICON) {
    const copy = document.querySelector('.sidebar-band__head .collection-group-icon')?.cloneNode(true) as Element | undefined;
    copy?.setAttribute('class', 'text-icon');
    return copy ?? null;
  }
  const { name, className } = FONT_ICONS[token];
  const span = document.createElement('span');
  span.className = `material-symbols-outlined ${className}`;
  span.setAttribute('aria-hidden', 'true');
  span.textContent = name;
  return span;
}

/** Text with each token replaced by its icon, as a fragment (no HTML parsing, so nothing to escape). */
export function withIcons(text: string): DocumentFragment {
  const frag = document.createDocumentFragment();
  splitIconTokens(text).forEach((part, index) => {
    if (index % 2 === 0) { if (part) frag.append(part); return; }
    const element = icon(part);
    // WHY the word joiner: a line must not end between an icon and the name it stands for
    if (element) frag.append(element, ...(part === 'gear' ? [] : ['\u2060']));
  });
  return frag;
}
