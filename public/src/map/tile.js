/** @typedef {import("../geometry.js").Point} Point */

/**
 * A road the way a map tile has it.
 *
 * @typedef {object} TileRoad
 * @property {string} kind motorway, trunk, primary, secondary, tertiary, minor and so on
 * @property {Point[]} line from 0 to 1 across the tile, and down it
 */

/** The layer that has the roads, in the OpenMapTiles layout. */
const LAYER = "transportation";

/**
 * Reads a file in the format of Protocol Buffers: a list of numbered fields, and
 * every number takes as many bytes as it needs.
 */
class Reader {
  /** @param {Uint8Array} bytes */
  constructor(bytes) {
    this.bytes = bytes;
    this.at = 0;
  }

  get isDone() {
    return this.at >= this.bytes.length;
  }

  number() {
    let value = 0;
    for (let shift = 0; shift < 35; shift += 7) {
      const byte = this.bytes[this.at++];
      if (byte === undefined) throw new RangeError("The tile ends too early.");
      // Not with bits, because those only reach up to two billion.
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value;
    }
    throw new RangeError("A number in the tile is too big.");
  }

  part() {
    const length = this.number();
    if (this.at + length > this.bytes.length) throw new RangeError("The tile ends too early.");
    this.at += length;
    return this.bytes.subarray(this.at - length, this.at);
  }

  text() {
    return new TextDecoder().decode(this.part());
  }

  /** @param {number} type */
  skip(type) {
    if (type === 0) while ((this.bytes[this.at++] ?? 0) > 127);
    else if (type === 1) this.at += 8;
    else if (type === 2) this.part();
    else if (type === 5) this.at += 4;
    else throw new RangeError("The tile has a field that doesn't exist.");
  }
}

/**
 * Goes through all fields of one part of the file.
 *
 * @param {Uint8Array} bytes
 * @param {Record<number, (reader: Reader) => void>} fields what to do with each of them
 */
function read(bytes, fields) {
  const reader = new Reader(bytes);
  while (!reader.isDone) {
    const head = reader.number();
    const field = fields[head >> 3];
    if (field === undefined) reader.skip(head & 7);
    else field(reader);
  }
}

/** @param {Uint8Array} bytes */
function numbers(bytes) {
  const reader = new Reader(bytes);
  /** @type {number[]} */
  const values = [];
  while (!reader.isDone) values.push(reader.number());
  return values;
}

/**
 * Follows the pen that draws a feature. It gets commands: go to a spot, or draw
 * a line to it, so many times.
 *
 * @param {readonly number[]} commands
 * @param {number} size of the tile
 * @returns {Point[][]}
 */
function trace(commands, size) {
  /** @type {Point[][]} */
  const lines = [];
  let [x, y, at] = [0, 0, 0];
  /** @param {number} value */
  const signed = (value) => (value % 2 === 1 ? -(value + 1) / 2 : value / 2);
  while (at < commands.length) {
    const [command, count] = [commands[at] & 7, commands[at] >> 3];
    at++;
    if (command === 7) continue;
    for (let k = 0; k < count && at + 1 < commands.length; k++) {
      x += signed(commands[at++]);
      y += signed(commands[at++]);
      if (command === 1) lines.push([]);
      lines[lines.length - 1]?.push({ x: x / size, y: y / size });
    }
  }
  return lines;
}

/**
 * Finds the roads in a map tile (Mapbox Vector Tile). Everything else in it stays unread.
 *
 * @param {Uint8Array} bytes
 * @returns {TileRoad[]}
 */
export function readRoads(bytes) {
  /** @type {TileRoad[]} */
  const roads = [];
  read(bytes, {
    3: (tile) => {
      let name = "";
      let size = 4096;
      /** @type {Uint8Array[]} */
      const features = [];
      /** @type {string[]} */
      const keys = [];
      /** @type {string[]} */
      const values = [];
      read(tile.part(), {
        1: (layer) => {
          name = layer.text();
        },
        2: (layer) => features.push(layer.part()),
        3: (layer) => keys.push(layer.text()),
        4: (layer) => {
          let value = "";
          read(layer.part(), {
            1: (reader) => {
              value = reader.text();
            },
          });
          values.push(value);
        },
        5: (layer) => {
          size = layer.number();
        },
      });
      if (name !== LAYER) return;
      for (const feature of features) {
        let type = 0;
        /** @type {number[]} */
        let tags = [];
        /** @type {number[]} */
        let commands = [];
        read(feature, {
          2: (reader) => {
            tags = numbers(reader.part());
          },
          3: (reader) => {
            type = reader.number();
          },
          4: (reader) => {
            commands = numbers(reader.part());
          },
        });
        if (type !== 2) continue;
        let kind = "";
        for (let i = 0; i + 1 < tags.length; i += 2)
          if (keys[tags[i]] === "class") kind = values[tags[i + 1]] ?? "";
        for (const line of trace(commands, size)) if (line.length > 1) roads.push({ kind, line });
      }
    },
  });
  return roads;
}
