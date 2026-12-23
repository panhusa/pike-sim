import { WATERS, type WaterId } from "../sim/waters";

/** What the banners say about the angler: in a boat overhead, or on the bank. */
export const anglerText = (id: WaterId): { arrive: string; hooked: string } =>
  WATERS[id].bank
    ? { arrive: "Somebody is fishing from the bank", hooked: "Mash Strike and swim away from the bank" }
    : { arrive: "A boat is overhead", hooked: "Mash Strike and swim away from the boat" };
