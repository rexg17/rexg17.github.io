(() => {
  const root = document.documentElement;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const text = document.body.dataset;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const here = document.currentScript.src;
  const store = (kind, key, value) => {
    try {
      const s = window[kind];
      if (value === undefined) return s.getItem(key);
      s.setItem(key, value);
    } catch { /* storage blocked: the page works without it */ }
    return null;
  };

  const stage = $("#stage"), view = $("#view");
  const steps = $$(".step");
  const sectors = $$("[data-stop]");
  let car = null, position = 0, queued = false, driving = false;

  /* ---------- start lights (once per visit, click or Esc skips) ---------- */
  let introOpen = false;
  if (!reduced && scrollY < 40 && !store("sessionStorage", "intro")) {
    introOpen = true;
    const intro = document.createElement("div");
    intro.className = "intro";
    intro.setAttribute("aria-hidden", "true");
    intro.innerHTML = '<div class="lights"><i></i><i></i><i></i><i></i><i></i></div><p>Rhuan Kheviny</p><small></small>';
    intro.querySelector("small").textContent = text.skipintro;
    document.body.append(intro);
    const lamps = [...intro.querySelectorAll("i")];
    const timers = lamps.map((lamp, i) => setTimeout(() => lamp.classList.add("on"), 260 * (i + 1)));
    const close = () => {
      if (!introOpen) return;
      introOpen = false;
      timers.forEach(clearTimeout);
      intro.classList.add("out");
      setTimeout(() => intro.remove(), 450);
      removeEventListener("keydown", close);
      car?.launch();
    };
    timers.push(setTimeout(() => lamps.forEach((l) => l.classList.remove("on")), 1900), setTimeout(close, 2150));
    intro.addEventListener("click", close);
    addEventListener("keydown", close);
    store("sessionStorage", "intro", "1");
  }

  /* ---------- shift lights follow the scroll ---------- */
  const leds = $$(".rpm i");
  const shiftLights = () => {
    const max = root.scrollHeight - innerHeight;
    const lit = Math.round((max > 0 ? scrollY / max : 0) * leds.length);
    leds.forEach((led, i) => led.classList.toggle("on", i < lit));
  };

  /* ---------- tour: scroll position drives the camera ---------- */
  // on narrow screens the stage covers the top, so the reading line sits below it
  const eyeLine = () => {
    const covered = innerWidth < 900 ? stage.getBoundingClientRect().height : 0;
    return covered + (innerHeight - covered) * 0.55;
  };
  const measure = () => {
    queued = false;
    shiftLights();
    if (driving) return;
    const eye = eyeLine();
    const centres = steps.map((s) => {
      const r = s.getBoundingClientRect();
      return r.top + r.height / 2;
    });
    let p = 0;
    if (eye >= centres[centres.length - 1]) p = centres.length - 1;
    else for (let i = 0; i < centres.length - 1; i++) {
      if (eye >= centres[i] && eye < centres[i + 1]) {
        // hold each position for a while, move in the middle of the gap
        const t = (eye - centres[i]) / (centres[i + 1] - centres[i]);
        p = i + Math.min(1, Math.max(0, (t - 0.2) / 0.6));
      }
    }
    position = p;
    sectors.forEach((b, i) => b.toggleAttribute("aria-current", i === Math.round(p)));
    car?.scroll(p);
    syncDoor();
  };
  function syncDoor() {
    if (car) $("#door").setAttribute("aria-pressed", String(car.doorOpen()));
  }
  const onScroll = () => {
    if (!queued) { queued = true; requestAnimationFrame(measure); }
  };
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onScroll);
  measure();
  sectors.forEach((button) => button.addEventListener("click", () => {
    const i = Number(button.dataset.stop);
    const r = steps[i].getBoundingClientRect();
    const top = i ? scrollY + r.top + r.height / 2 - eyeLine() : 0;
    scrollTo({ top, behavior: reduced ? "auto" : "smooth" });
  }));

  /* ---------- engine sound, off until asked for ---------- */
  let audio = null, onStage = true;
  const soundButton = $("#sound");
  function startEngine() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return null;
    const ctx = new Context();
    const out = ctx.createGain(), filter = ctx.createBiquadFilter();
    out.gain.value = 0;
    filter.type = "lowpass";
    filter.connect(out).connect(ctx.destination);
    const voices = [["sawtooth", 1, 1], ["square", 0.502, 0.55]].map(([type, pitch, level]) => {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = type;
      gain.gain.value = level;
      osc.connect(gain).connect(filter);
      osc.start();
      return { osc, pitch };
    });
    return {
      ctx,
      set(speed) {
        const now = ctx.currentTime;
        const idle = speed < 5;
        const revs = idle ? 38 : 50 + ((speed % 46) / 46) * 70 + Math.floor(speed / 46) * 7;
        voices.forEach(({ osc, pitch }) => osc.frequency.setTargetAtTime(revs * pitch, now, 0.05));
        filter.frequency.setTargetAtTime(220 + speed * 3, now, 0.08);
        out.gain.setTargetAtTime(onStage ? (idle ? 0.025 : 0.05) : 0, now, 0.15);
      },
      mute() { out.gain.setTargetAtTime(0, ctx.currentTime, 0.05); },
    };
  }
  soundButton.addEventListener("click", () => {
    if (audio) { audio.ctx.close(); audio = null; }
    else { audio = startEngine(); audio?.set(shownSpeed); }
    soundButton.setAttribute("aria-pressed", String(!!audio));
    soundButton.textContent = audio ? text.soundon : text.soundoff;
  });
  new IntersectionObserver(([e]) => {
    onStage = e.isIntersecting;
    if (!onStage) audio?.mute();
  }).observe(view);
  document.addEventListener("visibilitychange", () => {
    if (audio) audio.ctx[document.hidden ? "suspend" : "resume"]();
  });

  /* ---------- dashboard ---------- */
  const speedOut = $("#speed"), gearOut = $("#gear");
  const metresOut = $("#metres"), hitsOut = $("#hits"), recordOut = $("#record");
  let record = Number(store("localStorage", "run")) || 0, shownSpeed = 0;
  recordOut.textContent = record;
  const write = (node, value) => {
    const string = String(value);
    if (node.textContent !== string) node.textContent = string;
  };
  function dashboard(state) {
    shownSpeed = state.speed;
    write(speedOut, state.speed);
    write(gearOut, state.speed < 1 ? "N" : Math.min(8, Math.floor(state.speed / 42) + 1));
    audio?.set(state.speed);
    if (!state.driving) return;
    write(metresOut, Math.floor(state.metres));
    write(hitsOut, state.hits);
    if (Math.floor(state.clean) > record) {
      record = Math.floor(state.clean);
      write(recordOut, record);
    }
    stage.classList.toggle("bumped", state.bumped);
  }

  /* ---------- 3D car ---------- */
  const controls = $("#controls"), loadButton = $("#load"), status = $("#status");
  const canRender = !!document.createElement("canvas").getContext("webgl2");

  async function load() {
    loadButton.hidden = true;
    status.hidden = false;
    status.textContent = text.loading;
    try {
      const { mount } = await import(new URL("car3d.js", here));
      car = await mount({
        host: view,
        url: new URL("assets/car/car.glb", here).href,
        reduced,
        progress: position,
        labels: steps.map((s) => s.dataset.sector),
        hold: introOpen,
        onProgress: (n) => { status.textContent = `${text.loading} ${n}%`; },
        onState: dashboard,
      });
      if (!introOpen) car.launch();
      view.classList.add("ready");
      view.tabIndex = 0;
      view.car = car;
      controls.hidden = false;
      $("#hud").hidden = false;
      status.hidden = true;
      measure();
    } catch (error) {
      console.error(error);
      status.textContent = text.failed;
    }
  }

  if (canRender) {
    const net = navigator.connection;
    const thrifty = net && (net.saveData || /2g|3g/.test(net.effectiveType));
    if (thrifty || navigator.deviceMemory < 4) {
      loadButton.hidden = false;
      loadButton.addEventListener("click", load, { once: true });
    } else {
      load();
    }
  }

  $$("[data-paint]").forEach((button) => button.addEventListener("click", () => {
    car?.paint(button.dataset.paint);
    $$("[data-paint]").forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
  }));
  $("#door").addEventListener("click", () => {
    car?.toggleDoor();
    syncDoor();
  });
  const pauseButton = $("#pause");
  pauseButton.hidden = reduced;
  pauseButton.addEventListener("click", () => {
    const paused = pauseButton.getAttribute("aria-pressed") !== "true";
    pauseButton.setAttribute("aria-pressed", String(paused));
    pauseButton.textContent = paused ? text.play : text.pause;
    car?.pause(paused);
    if (paused) audio?.mute();
  });

  /* ---------- drive mode ---------- */
  const driveButton = $("#drive"), runPanel = $("#run"), touch = $("#touch"), gas = $("#gas");
  const outside = $$(".top, .steps, .paper, .night, .finish, footer");
  let lane = 0;
  const setLane = (value) => {
    lane = Math.max(-1, Math.min(1, value));
    car?.steer(lane * 0.86);
  };
  function setDrive(on) {
    if (!car || driving === on) return;
    driving = on;
    stage.classList.toggle("driving", on);
    stage.classList.remove("bumped");
    root.classList.toggle("locked", on);
    outside.forEach((el) => { el.inert = on; });
    runPanel.hidden = touch.hidden = !on;
    lane = 0;
    car.drive(on);
    if (on) view.focus({ preventScroll: true });
    else {
      store("localStorage", "run", String(record));
      // the paused state still applies after leaving
      car.pause(pauseButton.getAttribute("aria-pressed") === "true");
      driveButton.focus({ preventScroll: true });
      measure();
    }
  }
  driveButton.addEventListener("click", () => setDrive(true));
  $("#exit").addEventListener("click", () => setDrive(false));
  $$("[data-lane]").forEach((button) => button.addEventListener("click", () => setLane(lane + Number(button.dataset.lane))));
  gas.addEventListener("pointerdown", () => car?.boost(true));
  ["pointerup", "pointercancel", "pointerleave"].forEach((type) => gas.addEventListener(type, () => car?.boost(false)));

  const BOOST_KEYS = [" ", "ArrowUp", "w", "W"];
  addEventListener("keydown", (e) => {
    if (!driving) return;
    if (e.key === "Escape") { setDrive(false); return; }
    if (e.target.closest("button") && (e.key === " " || e.key === "Enter")) {
      if (e.target === gas) { e.preventDefault(); car.boost(true); }
      return;
    }
    const move = { ArrowLeft: -1, a: -1, A: -1, ArrowRight: 1, d: 1, D: 1 }[e.key];
    if (move) { e.preventDefault(); if (!e.repeat) setLane(lane + move); }
    else if (BOOST_KEYS.includes(e.key)) { e.preventDefault(); car.boost(true); }
    else if (e.key === "ArrowDown") e.preventDefault();
  });
  addEventListener("keyup", (e) => { if (driving && BOOST_KEYS.includes(e.key)) car.boost(false); });
  addEventListener("blur", () => car?.boost(false));

  /* ---------- pointer on the car ---------- */
  let grab = null;
  const across = (e) => {
    const r = view.getBoundingClientRect();
    return ((e.clientX - r.left) / r.width) * 2 - 1;
  };
  view.addEventListener("pointerdown", (e) => {
    if (!car || e.button !== 0) return;
    grab = e.clientX;
    view.setPointerCapture(e.pointerId);
    car.boost(true);
    if (driving) car.steer(across(e) * 1.25);
  });
  view.addEventListener("pointermove", (e) => {
    if (!car) return;
    if (driving) {
      if (e.pointerType === "mouse" || grab !== null) car.steer(across(e) * 1.25);
    } else if (grab !== null) {
      car.orbit(-(e.clientX - grab) * 0.008);
      grab = e.clientX;
    } else if (e.pointerType === "mouse") {
      // gentle steering that follows the pointer over the right side of the scene
      car.steer((across(e) - 0.3) * 1.4);
    }
  });
  const release = () => { grab = null; car?.boost(false); };
  ["pointerup", "pointercancel"].forEach((type) => view.addEventListener(type, release));
  view.addEventListener("pointerleave", () => { if (!driving) car?.steer(0); });
  view.addEventListener("keydown", (e) => {
    const dir = { ArrowLeft: 1, ArrowRight: -1 }[e.key];
    if (!dir || !car || driving) return;
    e.preventDefault();
    car.orbit(dir * 0.2);
  });

  /* ---------- reaction test ---------- */
  const pad = $("#pad");
  const lamps = $$("#game-lights i");
  const lastOut = $("#last"), bestOut = $("#best");
  let state = "idle", timers = [], started = 0, readyAt = 0;
  let best = Number(store("localStorage", "best")) || 0;
  if (best) bestOut.textContent = `${best} ms`;

  const finish = (message) => {
    timers.forEach(clearTimeout);
    lamps.forEach((l) => l.classList.remove("on"));
    state = "idle";
    readyAt = performance.now() + 450;
    pad.textContent = message;
  };
  function press() {
    const now = performance.now();
    if (state === "idle") {
      if (now < readyAt) return;
      state = "wait";
      pad.textContent = text.wait;
      timers = lamps.map((lamp, i) => setTimeout(() => lamp.classList.add("on"), 600 * (i + 1)));
      timers.push(setTimeout(() => {
        lamps.forEach((l) => l.classList.remove("on"));
        state = "go";
        pad.textContent = text.go;
        started = performance.now();
      }, 3600 + Math.random() * 2200));
    } else if (state === "wait") {
      finish(text.early);
    } else {
      const ms = Math.round(now - started);
      lastOut.textContent = `${ms} ms`;
      if (!best || ms < best) {
        best = ms;
        bestOut.textContent = `${ms} ms`;
        store("localStorage", "best", String(ms));
      }
      finish(`${ms} ms · ${text.again}`);
    }
  }
  // pointerdown measures the press itself; click with detail 0 covers keyboard users.
  pad.addEventListener("pointerdown", (e) => { if (e.button === 0) press(); });
  pad.addEventListener("click", (e) => { if (e.detail === 0) press(); });
})();
