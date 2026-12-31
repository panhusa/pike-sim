/**
 * "Start as" on the start screen: one button per stage with the animal drawn at that size, and what the stage means
 * underneath. Hover or focus shows a stage's story before you pick it; the pick is the new-life form's own.
 */
import { h } from "./dom";
import { silhouetteOf } from "./silhouette";
import { stageCmText, stageFor, stagesFor, type StageFacts } from "./stageFacts";

export interface StagePicker {
  el: HTMLElement;
  /** redraw for another species, or after the form changed the choice */
  show(species: string, value: string): void;
}

export function stagePicker(onPick: (value: string) => void, onPreview: (s: StageFacts | null) => void = () => undefined): StagePicker {
  const row = h("div", { className: "stages" });
  row.setAttribute("role", "radiogroup");
  row.setAttribute("aria-label", "Start as");
  const name = h("b"), hard = h("span", { className: "hard" }), meter = h("span", { className: "meter" });
  const note = h("p", { className: "stage-note" }), eats = h("li"), danger = h("li");
  const about = h("div", { className: "stage-about" }, h("div", { className: "stage-head" }, name, meter, hard), note, h("ul", {}, eats, danger));
  about.setAttribute("aria-live", "polite");
  let species = "pike", chosen: StageFacts | null = null, buttons: HTMLButtonElement[] = [];

  const describe = (s: StageFacts): void => {
    name.textContent = `${s.name}, ${stageCmText(s.cm)}`;
    hard.textContent = s.hardText;
    meter.replaceChildren(...Array.from({ length: 6 }, (_, i) => h("i", { className: i < s.hard ? "on" : "" })));
    meter.setAttribute("aria-label", `Difficulty ${s.hard} of 6`);
    note.textContent = s.note;
    eats.textContent = s.eats;
    danger.textContent = s.danger;
    about.classList.toggle("preview", s !== chosen);
  };
  const back = (): void => {
    if (chosen) describe(chosen);
    onPreview(null);
  };

  const build = (): void => {
    const all = stagesFor(species);
    const sil = silhouetteOf(species);
    const biggest = all[all.length - 1]!.cm;
    buttons = all.map((s) => {
      const shape = h("i");
      // the drawn length is the stage's length against the largest start: a larva is a speck beside a predator
      const w = Math.max(5, Math.round(46 * Math.sqrt(s.cm / biggest)));
      shape.style.cssText = `width:${w}px;aspect-ratio:${sil.aspect.toFixed(3)};-webkit-mask-image:url(${sil.url});mask-image:url(${sil.url})`;
      const b = h("button", { type: "button", className: "stage-pick" }, h("span", { className: "fig" }, shape), h("span", { textContent: s.name }), h("small", { textContent: stageCmText(s.cm) }));
      b.dataset.value = s.value;
      b.setAttribute("role", "radio");
      b.addEventListener("click", () => onPick(s.value));
      const peek = (): void => {
        describe(s);
        onPreview(s);
      };
      b.addEventListener("pointerenter", peek);
      b.addEventListener("focus", peek);
      b.addEventListener("pointerleave", back);
      b.addEventListener("blur", back);
      b.addEventListener("keydown", (e) => {
        const dir = e.code === "ArrowRight" || e.code === "ArrowDown" ? 1 : e.code === "ArrowLeft" || e.code === "ArrowUp" ? -1 : 0;
        if (!dir) return;
        // arrows here walk the stages, not the animals
        e.preventDefault();
        e.stopPropagation();
        const i = buttons.indexOf(b), next = buttons[Math.max(0, Math.min(buttons.length - 1, i + dir))]!;
        onPick(next.dataset.value!);
        next.focus();
      });
      return b;
    });
    row.replaceChildren(...buttons);
  };

  return {
    el: h("div", { className: "start-as" }, h("div", { className: "start-as-label", textContent: "Start as" }), row, about),
    show(next, value) {
      if (next !== species || !buttons.length) {
        species = next;
        build();
      }
      chosen = stageFor(species, value);
      for (const b of buttons) {
        const on = b.dataset.value === chosen.value;
        b.setAttribute("aria-checked", String(on));
        b.tabIndex = on ? 0 : -1;
      }
      describe(chosen);
    },
  };
}
