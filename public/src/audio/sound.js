/** How loud everything is together. */
const VOLUME = 0.9;
/** The languages of the satnav, with the best one first. */
const VOICES = ["en-NG", "en-GB", "en"];
/** Seconds that a sound that never stops needs to get louder or quieter. */
const GLIDE = 0.06;

/**
 * What a car sounds like right now.
 *
 * @typedef {object} Ride
 * @property {"car" | "danfo" | "keke"} shape
 * @property {number} speed in meters per second
 * @property {number} gas from 0 to 1
 * @property {number} brake from 0 to 1
 * @property {number} slide how much the tires slide, from 0
 * @property {"road" | "pavement" | "grass"} ground
 * @property {boolean} isBlinking
 */

/** Nobody drives. @type {Ride} */
const SILENCE = {
  shape: "car",
  speed: 0,
  gas: 0,
  brake: 0,
  slide: 0,
  ground: "road",
  isBlinking: false,
};

/**
 * How a motor sounds: its tone in hertz when it turns slowly and fast, the speeds
 * in meters per second at which it takes the next gear, and how loud it is while it waits.
 */
const MOTORS = {
  // Electric cars have one gear, and wait without a sound.
  car: { low: 92, high: 395, gears: [14.5], idle: 0 },
  danfo: { low: 31, high: 98, gears: [3.4, 7, 10.6, 14.5], idle: 0.9 },
  keke: { low: 23, high: 84, gears: [2.8, 5.8, 9.4, 14.5], idle: 1 },
};

/** The tone of a motor at some speed. @param {keyof typeof MOTORS} shape @param {number} speed */
export function motorTone(shape, speed) {
  const { low, high, gears } = MOTORS[shape];
  const gear = Math.max(
    0,
    gears.findIndex((most) => speed < most),
  );
  const start = gears[gear - 1] ?? 0;
  const from = gear === 0 ? low : low + 0.42 * (high - low);
  return (
    from +
    ((high - from) * Math.min(speed, gears[gear]) - start * (high - from)) / (gears[gear] - start)
  );
}

/** Every sound is made of a few waves and some noise. There are no recordings. */
export class Sound {
  isOn = true;
  /** @type {AudioContext | undefined} */
  #context;
  /** @type {GainNode | undefined} */
  #out;
  /** @type {AudioBuffer | undefined} */
  #noise;
  /** @type {ReturnType<Sound["buildEngine"]> | undefined} */
  #engine;
  /** @type {{ gain: GainNode } | undefined} */
  #horn;
  #tick = 0;
  #nextBird = 0;
  #nextScratch = 0;

  /** Browsers only allow sound after somebody has touched the page. */
  wake() {
    if (this.#context !== undefined) {
      if (this.isOn && this.#context.state !== "running") this.#context.resume();
      return;
    }
    const context = new AudioContext({ latencyHint: "interactive" });
    this.#context = context;
    const limit = context.createDynamicsCompressor();
    limit.threshold.value = -14;
    limit.ratio.value = 8;
    this.#out = context.createGain();
    this.#out.gain.value = this.isOn ? VOLUME : 0;
    this.#out.connect(limit).connect(context.destination);
    this.#noise = context.createBuffer(1, 2 * context.sampleRate, context.sampleRate);
    const samples = this.#noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = 2 * Math.random() - 1;
    this.#engine = this.buildEngine(context, this.#out);
    this.#horn = this.#buildHorn(context, this.#out);
    context.resume();
    // Chrome only starts to look for its voices when somebody asks.
    globalThis.speechSynthesis?.getVoices();
  }

  /** @param {boolean} isOn */
  turn(isOn) {
    this.isOn = isOn;
    if (!isOn) globalThis.speechSynthesis?.cancel();
    this.wake();
    const context = this.#context;
    this.#out?.gain.setTargetAtTime(isOn ? VOLUME : 0, context?.currentTime ?? 0, 0.05);
  }

  /** Nobody wants to hear a page that they can't see. @param {boolean} isHidden */
  hide(isHidden) {
    if (isHidden) this.#context?.suspend();
    else if (this.isOn) this.#context?.resume();
  }

  /**
   * The motor, the tires on the road, and the brakes.
   *
   * @param {AudioContext} context
   * @param {AudioNode} out
   */
  buildEngine(context, out) {
    /** @param {number} [volume] @param {AudioNode} [to] */
    const louder = (volume = 0, to = out) => {
      const gain = context.createGain();
      gain.gain.value = volume;
      gain.connect(to);
      return gain;
    };
    /** @param {BiquadFilterType} type @param {number} frequency @param {number} q @param {AudioNode} to */
    const filter = (type, frequency, q, to) => {
      const node = context.createBiquadFilter();
      node.type = type;
      node.frequency.value = frequency;
      node.Q.value = q;
      node.connect(to);
      return node;
    };
    /** @param {OscillatorType} type @param {AudioNode} to */
    const wave = (type, to) => {
      const tone = context.createOscillator();
      tone.type = type;
      tone.connect(to);
      tone.start();
      return tone.frequency;
    };
    /** @param {BiquadFilterType} type @param {number} frequency @param {number} q */
    const hiss = (type, frequency, q) => {
      const gain = louder();
      const color = filter(type, frequency, q, gain);
      this.#hiss(true).connect(color);
      return { frequency: color.frequency, gain: gain.gain };
    };
    // Two saws that don't quite agree sound like something with pistons, or with coils.
    const motor = louder();
    const muffler = filter("lowpass", 500, 1.4, motor);
    const whine = louder();
    return {
      motor: {
        gain: motor.gain,
        muffler: muffler.frequency,
        first: wave("sawtooth", muffler),
        second: wave("sawtooth", louder(0.6, muffler)),
      },
      whine: { gain: whine.gain, frequency: wave("sine", whine) },
      road: hiss("bandpass", 500, 0.7),
      rumble: hiss("lowpass", 240, 1),
      squeal: hiss("bandpass", 1900, 9),
    };
  }

  /** @param {AudioContext} context @param {AudioNode} out */
  #buildHorn(context, out) {
    const [filter, gain] = [context.createBiquadFilter(), context.createGain()];
    filter.frequency.value = 1700;
    gain.gain.value = 0;
    filter.connect(gain).connect(out);
    for (const frequency of [392, 494]) {
      const tone = context.createOscillator();
      tone.type = "sawtooth";
      tone.frequency.value = frequency;
      tone.connect(filter);
      tone.start();
    }
    return { gain };
  }

  /** @param {boolean} [forever] */
  #hiss(forever = false) {
    const context = /** @type {AudioContext} */ (this.#context);
    const source = context.createBufferSource();
    source.buffer = this.#noise ?? null;
    source.loop = forever;
    source.start(0, Math.random());
    return source;
  }

  /** @param {boolean} isDown */
  honk(isDown) {
    const time = this.#context?.currentTime ?? 0;
    this.#horn?.gain.gain.setTargetAtTime(isDown ? 0.3 : 0, time, 0.012);
  }

  /**
   * Keeps up with the car. Nothing at all means that nobody drives.
   *
   * @param {Ride} [ride]
   */
  drive(ride) {
    const [context, engine] = [this.#context, this.#engine];
    if (context === undefined || engine === undefined) return;
    const { shape, speed, gas, brake, slide, ground, isBlinking } = ride ?? SILENCE;
    const now = context.currentTime;
    /** @param {AudioParam} part @param {number} value */
    const set = (part, value) => part.setTargetAtTime(value, now, GLIDE);
    const share = Math.min(1, speed / 14);
    const { idle } = MOTORS[shape];
    const tone = motorTone(shape, speed);
    const pull = ride === undefined ? 0 : (0.4 + 0.6 * gas) * Math.min(1, idle + speed / 2);
    set(engine.motor.first, tone);
    set(engine.motor.second, tone * 1.504);
    set(engine.motor.muffler, 480 + 800 * share + 600 * gas * Math.min(1, speed));
    set(engine.motor.gain, pull * (0.12 + 0.05 * share));
    set(engine.whine.frequency, 5.02 * tone);
    set(engine.whine.gain, shape === "car" ? pull * 0.03 * share : 0);
    set(engine.road.frequency, 380 + 900 * share);
    set(engine.road.gain, 0.3 * share * share);
    set(engine.rumble.gain, ground === "road" ? 0 : 0.8 * Math.min(1, speed / 3));
    set(engine.rumble.frequency, ground === "grass" ? 190 : 290);
    const squeal = Math.max(brake > 0.9 ? 0.3 : 0, Math.min(1, slide * 1.5));
    set(engine.squeal.gain, speed > 3 ? 0.4 * squeal : 0);
    if (!isBlinking) this.#tick = 0;
    else if (now > this.#tick) {
      this.#beep(this.#tick === 0 || Math.round(now * 2.6) % 2 ? 1250 : 980, 0.03, 0.12, "square");
      this.#tick = now + 0.38;
    }
  }

  /** Now and then, a bird somewhere in the trees. */
  sing() {
    const now = this.#context?.currentTime ?? 0;
    if (now < this.#nextBird || this.#context === undefined) return;
    this.#nextBird = now + 4 + 9 * Math.random();
    const high = 2400 + 1500 * Math.random();
    for (let k = 0; k < 2 + 3 * Math.random(); k++)
      this.#beep(high, 0.07, 0.03, "sine", now + 0.13 * k, high * (1.1 + 0.25 * Math.random()));
  }

  /** A pencil on the mat. @param {number} meters since the last time */
  scratch(meters) {
    const now = this.#context?.currentTime ?? 0;
    if (now < this.#nextScratch) return;
    this.#nextScratch = now + 0.05;
    this.#burst(0.1, Math.min(0.14, 0.04 * meters), 2900, 1700);
  }

  /** Something pops up. @param {number} delay in seconds */
  pop(delay) {
    const now = this.#context?.currentTime ?? 0;
    const high = 300 + 420 * Math.random();
    this.#beep(high, 0.09, 0.16, "sine", now + delay, high * 1.9);
  }

  /**
   * @param {number} frequency
   * @param {number} seconds
   * @param {number} volume
   * @param {OscillatorType} type
   * @param {number} [start]
   * @param {number} [end] where the frequency goes
   */
  #beep(
    frequency,
    seconds,
    volume,
    type,
    start = this.#context?.currentTime ?? 0,
    end = frequency,
  ) {
    const [context, out] = [this.#context, this.#out];
    if (context === undefined || out === undefined) return;
    const [tone, gain] = [context.createOscillator(), context.createGain()];
    tone.type = type;
    tone.frequency.setValueAtTime(frequency, start);
    tone.frequency.exponentialRampToValueAtTime(end, start + seconds);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + Math.min(0.008, seconds / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    tone.connect(gain).connect(out);
    tone.start(start);
    tone.stop(start + seconds + 0.02);
  }

  /**
   * A short hiss.
   *
   * @param {number} seconds
   * @param {number} volume
   * @param {number} from where its color starts, in hertz
   * @param {number} to
   */
  #burst(seconds, volume, from, to) {
    const [context, out] = [this.#context, this.#out];
    if (context === undefined || out === undefined) return;
    const now = context.currentTime;
    const [filter, gain] = [context.createBiquadFilter(), context.createGain()];
    filter.frequency.setValueAtTime(from, now);
    filter.frequency.exponentialRampToValueAtTime(to, now + seconds);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
    const source = this.#hiss();
    source.connect(filter).connect(gain).connect(out);
    source.stop(now + seconds);
  }

  click() {
    this.#beep(900, 0.045, 0.28, "triangle", undefined, 620);
  }

  /** Two beeps that nobody likes. */
  warn() {
    const now = this.#context?.currentTime ?? 0;
    for (const start of [now, now + 0.17]) this.#beep(233, 0.13, 0.55, "square", start);
  }

  /** The car hits something. @param {number} force from 0 to 1 */
  bump(force) {
    this.#beep(130, 0.16 + 0.1 * force, 0.6 * force + 0.25, "triangle", undefined, 42);
    this.#burst(0.1 + 0.45 * force, 1.1 * force, 900 + 2600 * force, 140);
    if (force < 0.7) return;
    for (const frequency of [617, 1130, 1871]) this.#beep(frequency, 0.35, 0.16, "triangle");
  }

  /** Somebody behind has waited long enough. */
  impatience() {
    const now = this.#context?.currentTime ?? 0;
    for (const [start, seconds] of [
      [0, 0.12],
      [0.18, 0.4],
    ])
      for (const frequency of [330, 415])
        this.#beep(frequency, seconds, 0.25, "sawtooth", now + start);
  }

  /** One star after the other. @param {number} count */
  win(count) {
    const now = this.#context?.currentTime ?? 0;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    for (let k = 0; k <= count; k++) {
      const start = now + (k === count ? 0.25 * k + 0.05 : 0.25 * k);
      if (k === count && count < 3) break;
      this.#beep(notes[k], 0.6, 0.3, "triangle", start);
      this.#beep(2 * notes[k], 0.4, 0.12, "sine", start);
    }
  }

  /** The voice of the satnav. @param {string} text */
  speak(text) {
    if (!this.isOn || this.#context === undefined || typeof speechSynthesis === "undefined") return;
    // Some browsers have voices that send every word to a server. This one stays on the device.
    const voices = speechSynthesis.getVoices().filter(({ localService }) => localService);
    const [voice] = VOICES.flatMap((lang) =>
      voices.filter((one) => one.lang.replace("_", "-").startsWith(lang)),
    );
    if (voice === undefined) return;
    const words = new SpeechSynthesisUtterance(text);
    words.voice = voice;
    words.lang = voice.lang;
    words.rate = 1.05;
    words.volume = 0.9;
    speechSynthesis.cancel();
    speechSynthesis.speak(words);
  }
}
