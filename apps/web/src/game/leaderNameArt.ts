/** Proportions of the counter face, shared by DOM portraits and the Pixi board. */
export function leaderNamePlacement(back: boolean) {
  // Place the name in the clear right-hand margin past the vertical morale-modifier numbers;
  // on the broken face, keep it above the bottom-right morale box.
  return { x: 0.87, y: back ? 0.34 : 0.5, fontSize: back ? 0.115 : 0.13 };
}
