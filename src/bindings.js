const move = (fighter, value) => Object.freeze({ kind: 'move', fighter, value });
const act = (fighter, value) => Object.freeze({ kind: 'action', fighter, value });

export const BINDINGS = Object.freeze({
  bot: Object.freeze({
    KeyA: move(0, -1),
    KeyD: move(0, 1),
    ArrowLeft: move(0, -1),
    ArrowRight: move(0, 1),
    KeyJ: act(0, 'bite'),
    KeyK: act(0, 'shoot'),
    KeyS: act(0, 'drop'),
    ArrowDown: act(0, 'drop'),
    KeyC: act(0, 'web'),
    ShiftLeft: act(0, 'dash'),
    ShiftRight: act(0, 'dash'),
    Space: act(0, 'dash'),
  }),
  pvp: Object.freeze({
    KeyA: move(0, -1),
    KeyD: move(0, 1),
    KeyS: act(0, 'drop'),
    KeyW: act(0, 'web'),
    KeyQ: act(0, 'bite'),
    KeyE: act(0, 'shoot'),
    KeyF: act(0, 'dash'),
    ArrowLeft: move(1, -1),
    ArrowRight: move(1, 1),
    ArrowDown: act(1, 'drop'),
    ArrowUp: act(1, 'web'),
    Comma: act(1, 'bite'),
    Period: act(1, 'shoot'),
    Slash: act(1, 'dash'),
  }),
});
