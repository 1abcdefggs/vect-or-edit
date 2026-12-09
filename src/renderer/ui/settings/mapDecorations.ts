/**
 * Registry of the Map's view decorations. One entry per part (no fixed count); each part has a class
 * `deco-off-<id>` that the CSS reads to draw that part in its plain form. The button turns every
 * registered part off at once and back on. The state lives on the tree element, so it lasts while the page is open.
 */

const parts: string[] = [];

/** Adds a part to the registry (once); the CSS needs a matching `.deco-off-<id>` rule */
export function registerDecoration(id: string): void {
  if (!parts.includes(id)) parts.push(id);
}

/** The registered part ids, in registration order */
export function decorationIds(): readonly string[] {
  return parts;
}

const offClass = (id: string): string => `deco-off-${id}`;

/** True while every registered part is off (and at least one is registered) */
export function allDecorationsOff(box: Element): boolean {
  return parts.length > 0 && parts.every((id) => box.classList.contains(offClass(id)));
}

/** Turns every registered part off (the skeleton) or back on */
export function setDecorationsOff(box: Element, off: boolean): void {
  for (const id of parts) box.classList.toggle(offClass(id), off);
}

// First parts; which ones stay is decided later
registerDecoration('glyphs');
registerDecoration('group');
registerDecoration('link');
registerDecoration('weight');
