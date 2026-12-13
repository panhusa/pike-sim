/** Multiplayer HUD: lake code, leaderboard, and name tags over the other players' pike. */
import type { PikeScene } from "../render/scene";
import type { PikeState } from "../sim/pike";
import type { Simulation } from "../sim/simulation";

export interface OnlinePlayer {
  pikeId: number;
  name: string;
  score: number;
}

export class OnlineHud {
  private boardAcc = 0;
  constructor(
    private readonly room: HTMLElement,
    private readonly board: HTMLElement,
    private readonly tags: HTMLElement,
  ) {}

  clear(): void {
    this.room.textContent = "";
    this.board.replaceChildren();
    this.tags.replaceChildren();
  }

  /** Tags every frame; the board a few times a second. `roomLabel` heads the board, `myPoints` is the live local score. */
  update(players: readonly OnlinePlayer[], s: Simulation, pl: PikeState, v: PikeScene, roomLabel: string, myPoints: number): void {
    const want: HTMLElement[] = [];
    for (const p of players) {
      if (p.pikeId === pl.id) continue;
      const pk = s.pikes.find((k) => k.id === p.pikeId);
      if (!pk || !pk.alive) continue;
      const at = v.project({ x: pk.pos.x, y: pk.pos.y + (pk.lengthCm / 100) * 0.25 + 0.05, z: pk.pos.z });
      if (!at.visible) continue;
      const d = document.createElement("div");
      d.className = "tag";
      d.textContent = `${p.name} · ${Math.round(pk.lengthCm)} cm`;
      d.style.left = `${at.x}px`;
      d.style.top = `${at.y}px`;
      want.push(d);
    }
    this.tags.replaceChildren(...want);
    this.boardAcc -= 1;
    if (this.boardAcc > 0) return;
    this.boardAcc = 15; // the board text changes slowly: rebuild a few times a second
    this.room.textContent = roomLabel;
    const rows = [...players].sort((a, b) => b.score - a.score).map((p) => {
      const r = document.createElement("div");
      if (p.pikeId === pl.id) r.className = "me";
      const n = document.createElement("span");
      n.textContent = p.pikeId === pl.id ? `${p.name} (you)` : p.name;
      const sc = document.createElement("b");
      sc.textContent = (p.pikeId === pl.id ? myPoints : p.score).toLocaleString("en");
      r.append(n, sc);
      return r;
    });
    this.board.replaceChildren(...rows);
  }
}
