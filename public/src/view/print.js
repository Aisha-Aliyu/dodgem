/**
 * Draws what is printed on the cutting mat: the ruler numbers and the name.
 *
 * @param {number} half half the width of the square with the grid, in meters
 * @param {number} sheet half the width of the whole mat
 */
export function printMat(half, sheet) {
  const canvas = document.createElement("canvas");
  const size = 2048;
  canvas.width = size;
  canvas.height = size;
  const pen = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d"));
  pen.fillStyle = "#000";
  pen.fillRect(0, 0, size, size);
  pen.fillStyle = "#fff";
  const scale = size / (2 * sheet);
  /** @param {number} meters */
  const at = (meters) => (meters + sheet) * scale;
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  pen.font = `600 ${2.7 * scale}px Overpass, sans-serif`;
  const gap = half + 2.1;
  for (let k = 0; k <= 16; k++) {
    const meters = k * 10 - half;
    pen.fillText(`${k}`, at(meters), at(gap));
    pen.fillText(`${k}`, at(meters), at(-gap));
    pen.fillText(`${k}`, at(-gap), at(-meters));
    pen.fillText(`${k}`, at(gap), at(-meters));
  }
  return canvas;
}
