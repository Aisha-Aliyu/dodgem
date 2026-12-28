/** @typedef {import("../town/plan.js").Draft} Draft */
/** @typedef {import("./school.js").Classroom} Classroom */
/** @typedef {ReturnType<typeof import("./exam.js").examine>} ExamResult */

/** A worker that can be asked something. */
class Room {
  #worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  /** @type {Map<number, { resolve: (answer: any) => void, reject: (error: Error) => void }>} */
  #waiting = new Map();
  #questions = 0;

  constructor() {
    this.#worker.addEventListener("message", ({ data }) => {
      this.#waiting.get(data.id)?.resolve(data.answer);
      this.#waiting.delete(data.id);
    });
    this.#worker.addEventListener("error", ({ message }) => {
      for (const { reject } of this.#waiting.values())
        reject(new Error(`A lesson went wrong: ${message}`));
      this.#waiting.clear();
    });
  }

  /** @param {object} message */
  tell(message) {
    this.#worker.postMessage(message);
  }

  /** @param {object} question @returns {Promise<any>} */
  ask(question) {
    const id = this.#questions++;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject });
      this.#worker.postMessage({ id, ...question });
    });
  }
}

/** The place where cars practice, away from the picture so that it stays smooth. */
export class Rooms {
  #rooms;
  #version = 0;

  /** @param {number} count */
  constructor(count) {
    this.#rooms = Array.from({ length: count }, () => new Room());
  }

  /** @param {Draft} draft */
  setTown(draft) {
    this.#version++;
    for (const room of this.#rooms) room.tell({ kind: "town", version: this.#version, draft });
  }

  /** Rooms for one generation. They stay in the same town, even if it changes halfway. */
  open() {
    const version = this.#version;
    return this.#rooms.map(
      (room) =>
        /** @type {Classroom} */ (
          (notes, brains) => room.ask({ kind: "lessons", version, notes, brains })
        ),
    );
  }

  /** @param {Float32Array} weights @returns {Promise<ExamResult>} */
  examine(weights) {
    return this.#rooms[0].ask({ kind: "exam", weights });
  }
}
