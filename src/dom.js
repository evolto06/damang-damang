const elements = new Map(
  [...document.querySelectorAll('[id]')].map((element) => [element.id, element]),
);
export const byId = (id) => elements.get(id);

// The HUD runs every frame, so skip writes that would only cause layout work.
export function setText(element, value) {
  if (element.textContent !== value) element.textContent = value;
}
export function setAttribute(element, name, value) {
  value = String(value);
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}
export function setStyle(element, name, value) {
  if (element.style[name] !== value) element.style[name] = value;
}
export function setData(element, name, value) {
  value = String(value);
  if (element.dataset[name] !== value) element.dataset[name] = value;
}
export function setHidden(element, value) {
  if (element.hidden !== value) element.hidden = value;
}
