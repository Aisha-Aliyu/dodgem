/**
 * @param {string} selector
 * @param {ParentNode} [root]
 * @returns {HTMLElement}
 */
export function find(selector, root = document) {
  const element = root.querySelector(selector);
  if (!(element instanceof HTMLElement)) throw new Error(`There is no ${selector} on this page.`);
  return element;
}

/**
 * @param {string} selector
 * @returns {HTMLButtonElement}
 */
export function findButton(selector) {
  return /** @type {HTMLButtonElement} */ (find(selector));
}

/**
 * @param {keyof HTMLElementTagNameMap} name
 * @param {string} look class name
 * @param {string} [text]
 */
export function make(name, look, text = "") {
  const element = document.createElement(name);
  if (look !== "") element.className = look;
  element.textContent = text;
  return element;
}

/**
 * Only touches the page when the text is new. Screen readers would repeat it otherwise.
 *
 * @param {HTMLElement} element
 * @param {string} text
 */
export function say(element, text) {
  if (element.textContent !== text) element.textContent = text;
}
