/** Small DOM helpers shared by the menus. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids);
  return el;
}

export const button = (label: string, onClick: () => void, cls = ""): HTMLButtonElement => {
  const b = h("button", { type: "button", textContent: label, className: cls });
  b.addEventListener("click", onClick);
  return b;
};

export const p = (text: string, cls = ""): HTMLParagraphElement => h("p", { textContent: text, className: cls });

export function options(sel: HTMLSelectElement, list: readonly (readonly [string, string])[]): HTMLSelectElement {
  sel.append(...list.map(([value, textContent]) => h("option", { value, textContent })));
  return sel;
}

/** What is on the overlay now may own things (the start screen's 3D scene); they go when it is replaced. */
let leave: (() => void) | null = null;

/** Replaces whatever the overlay shows. `onLeave` runs when this content goes. */
export function mount(root: HTMLElement, content: HTMLElement, onLeave: (() => void) | null = null): void {
  leave?.();
  leave = onLeave;
  root.replaceChildren(content);
  root.style.display = "flex";
}

export function hideOverlay(root: HTMLElement): void {
  leave?.();
  leave = null;
  root.style.display = "none";
  root.replaceChildren();
}
