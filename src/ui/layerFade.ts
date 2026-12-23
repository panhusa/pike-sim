/** Shows a full-screen layer at some strength (0..1). At 0 it is hidden: the browser draws even a see-through layer. */
export class LayerFade {
  private shown = -1;
  constructor(private readonly el: { style: Pick<CSSStyleDeclaration, "opacity" | "visibility"> }) {}

  /** Small changes are skipped: every write makes the browser redraw the layer. */
  set(strength01: number): void {
    const v = Math.min(1, Math.max(0, strength01 || 0));
    if (v === this.shown || (v > 0 && v < 1 && this.shown > 0 && Math.abs(v - this.shown) < 0.03)) return;
    this.shown = v;
    this.el.style.opacity = String(v);
    this.el.style.visibility = v > 0 ? "visible" : "hidden";
  }
}
