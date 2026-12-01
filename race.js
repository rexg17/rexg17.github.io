(() => {
  "use strict";
  const root = document.documentElement;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const text = document.body.dataset;
  const store = (kind, key, value) => {
    try {
      const s = window[kind];
      if (value === undefined) return s.getItem(key);
      s.setItem(key, value);
    } catch (_) { /* storage blocked: the page works without it */ }
    return null;
  };

  /* ---------- start sequence (once per visit, click or Esc skips) ---------- */
  if (!reduced && !store("sessionStorage", "intro")) {
    const intro = document.createElement("div");
    intro.className = "intro";
    intro.setAttribute("aria-hidden", "true");
    intro.innerHTML = '<div class="lights"><i></i><i></i><i></i><i></i><i></i></div><p></p><small></small>';
    intro.querySelector("p").textContent = "Rhuan Kheviny";
    intro.querySelector("small").textContent = text.skip;
    document.body.append(intro);
    const lamps = [...intro.querySelectorAll("i")];
    const timers = lamps.map((lamp, i) => setTimeout(() => lamp.classList.add("on"), 220 * (i + 1)));
    const close = () => {
      timers.forEach(clearTimeout);
      intro.classList.add("out");
      setTimeout(() => intro.remove(), 500);
      removeEventListener("keydown", onKey);
    };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    timers.push(setTimeout(() => {
      lamps.forEach((l) => l.classList.remove("on"));
      intro.querySelector("p").textContent = "GO!";
    }, 1550), setTimeout(close, 1950));
    intro.addEventListener("click", close);
    addEventListener("keydown", onKey);
    store("sessionStorage", "intro", "1");
  }

  /* ---------- shift lights follow the scroll ---------- */
  const leds = $$(".rpm i");
  const progress = () => {
    const max = root.scrollHeight - innerHeight;
    const lit = Math.round((max > 0 ? scrollY / max : 0) * leds.length);
    leds.forEach((led, i) => led.classList.toggle("on", i < lit));
  };
  addEventListener("scroll", progress, { passive: true });
  addEventListener("resize", progress);
  progress();

  /* ---------- reveal on scroll ---------- */
  const targets = $$(".reveal");
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => entries.forEach((entry) => {
      if (entry.isIntersecting) { entry.target.classList.add("in"); io.unobserve(entry.target); }
    }), { threshold: 0.12 });
    targets.forEach((t) => io.observe(t));
  } else targets.forEach((t) => t.classList.add("in"));

  /* ---------- card tilt ---------- */
  if (!reduced && matchMedia("(hover: hover)").matches) {
    $$(".card").forEach((card) => {
      card.addEventListener("pointermove", (e) => {
        if (root.classList.contains("paused")) return;
        const r = card.getBoundingClientRect();
        card.style.setProperty("--ry", `${((e.clientX - r.left) / r.width - 0.5) * 5}deg`);
        card.style.setProperty("--rx", `${(0.5 - (e.clientY - r.top) / r.height) * 5}deg`);
      });
      card.addEventListener("pointerleave", () => {
        card.style.removeProperty("--rx");
        card.style.removeProperty("--ry");
      });
    });
  }

  /* ---------- night circuit: drive with mouse, touch or arrows; hold to boost ---------- */
  const canvas = $("#road");
  const ctx = canvas.getContext("2d");
  const hero = $(".hero");
  const speedOut = $("#speed");
  const gearOut = $("#gear");
  let w = 0, h = 0, travel = 0, speed = 180, steer = 0, wanted = 0, boost = false;
  let visible = true, paused = false, frame = 0, last = 0;
  const skyline = Array.from({ length: 46 }, (_, i) => ({ x: i / 46, wide: 0.012 + ((i * 7) % 5) * 0.004, tall: 0.03 + ((i * 13) % 11) * 0.011 }));
  const sparks = Array.from({ length: 34 }, () => ({ a: Math.random() * Math.PI * 2, d: Math.random() }));

  const quad = (color, points) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
  };

  function draw() {
    const narrow = w < 760;
    const horizon = h * (narrow ? 0.64 : 0.4);
    const centre = w * (narrow ? 0.5 : 0.68);
    const bend = Math.sin(travel * 0.045) * w * 0.22;
    const half = w * (narrow ? 0.62 : 0.42);

    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, "#05060d");
    sky.addColorStop(1, "#3a1030");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizon);
    skyline.forEach((b, i) => {
      const x = b.x * w, top = horizon - b.tall * h;
      ctx.fillStyle = "#0b0d18";
      ctx.fillRect(x, top, b.wide * w, horizon - top);
      ctx.fillStyle = i % 3 ? "#ffb300" : "#35d6ff";
      for (let y = top + 5; y < horizon - 4; y += 9) if ((i + Math.round(y)) % 4 === 0) ctx.fillRect(x + 3, y, 2, 3);
    });
    ctx.fillStyle = "#07110d";
    ctx.fillRect(0, horizon, w, h - horizon);

    const phase = travel % 1;
    const base = Math.floor(travel);
    const point = (depth) => {
      const s = 1 / depth;
      return { y: horizon + (h - horizon) * s, x: centre + bend * (1 - s) ** 2, r: half * s, s };
    };
    for (let i = 42; i >= 0; i--) {
      const far = point(Math.max(0.82, i + 1 - phase));
      const near = point(Math.max(0.82, i - phase));
      if (near.y <= far.y) continue;
      const odd = (i + base) & 1;
      const strip = (color, from, to) => quad(color, [[far.x + far.r * from, far.y], [far.x + far.r * to, far.y], [near.x + near.r * to, near.y], [near.x + near.r * from, near.y]]);
      quad(odd ? "#0a1711" : "#07110d", [[0, far.y], [w, far.y], [w, near.y], [0, near.y]]);
      strip(odd ? "#171b27" : "#141824", -1, 1);
      strip(odd ? "#ff2d3f" : "#f2f5fb", -1.13, -1);
      strip(odd ? "#ff2d3f" : "#f2f5fb", 1, 1.13);
      if (odd) { strip("#d9e1f2", -0.35, -0.325); strip("#d9e1f2", 0.325, 0.35); }
      if ((i + base) % 6 === 0) {
        for (const side of [-1.55, 1.55]) {
          const x = near.x + near.r * side, tall = (h - horizon) * 0.5 * near.s;
          ctx.fillStyle = "#26304a";
          ctx.fillRect(x, near.y - tall, Math.max(1, 5 * near.s), tall);
          ctx.fillStyle = side < 0 ? "#35d6ff" : "#ffb300";
          ctx.fillRect(x - 6 * near.s, near.y - tall, 16 * near.s, Math.max(2, 7 * near.s));
        }
      }
    }

    if (speed > 215) {
      ctx.strokeStyle = `rgba(255,255,255,${Math.min(0.5, (speed - 215) / 220)})`;
      ctx.lineWidth = 2;
      sparks.forEach((p) => {
        const from = p.d * w * 0.8, to = from + 40 + p.d * 90;
        ctx.beginPath();
        ctx.moveTo(centre + Math.cos(p.a) * from, horizon + Math.sin(p.a) * from);
        ctx.lineTo(centre + Math.cos(p.a) * to, horizon + Math.sin(p.a) * to);
        ctx.stroke();
      });
    }

    drawCar(centre + steer * half * 0.55, h - (narrow ? 96 : 70), Math.min(narrow ? w * 0.4 : w * 0.18, 250));
  }

  function drawCar(x, y, size) {
    const u = size / 100;
    ctx.save();
    ctx.translate(x, y + (speed > 200 ? Math.sin(travel * 9) * 0.8 : 0));
    ctx.rotate((wanted - steer) * 0.09);
    const box = (color, bx, by, bw, bh, r = 3) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(bx * u, by * u, bw * u, bh * u, r * u);
      else ctx.rect(bx * u, by * u, bw * u, bh * u);
      ctx.fill();
    };
    ctx.fillStyle = "rgba(0,0,0,.55)";
    ctx.beginPath();
    ctx.ellipse(0, 24 * u, 62 * u, 9 * u, 0, 0, Math.PI * 2);
    ctx.fill();
    box("#05060a", -52, -8, 22, 32, 7);
    box("#05060a", 30, -8, 22, 32, 7);
    quad("#c8102e", [[-34 * u, 18 * u], [-26 * u, -12 * u], [26 * u, -12 * u], [34 * u, 18 * u]]);
    quad("#ff2d3f", [[-18 * u, -12 * u], [-10 * u, -30 * u], [10 * u, -30 * u], [18 * u, -12 * u]]);
    box("#0b0e17", -9, -27, 18, 11, 5);
    box("#f2f5fb", -4, -12, 8, 30, 1);
    box("#11141f", -44, -34, 88, 7);
    box("#11141f", -30, -30, 4, 20, 1);
    box("#11141f", 26, -30, 4, 20, 1);
    box("#ff2d3f", -46, -38, 5, 15, 1);
    box("#ff2d3f", 41, -38, 5, 15, 1);
    box("#11141f", -32, 16, 64, 8);
    ctx.shadowColor = "#ff2d3f";
    ctx.shadowBlur = 22;
    box("#ff6672", -24, 5, 11, 5, 2);
    box("#ff6672", 13, 5, 11, 5, 2);
    if (boost) {
      ctx.shadowColor = "#35d6ff";
      for (const side of [-9, 3]) box("#aef0ff", side, 23, 6, 7 + Math.random() * 14, 3);
    }
    ctx.restore();
  }

  function tick(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    const goal = boost ? 322 : 188 + Math.sin(now / 1700) * 14;
    speed += (goal - speed) * dt * 1.8;
    steer += (wanted - steer) * Math.min(1, dt * 6);
    travel += speed * dt * 0.052;
    draw();
    speedOut.textContent = Math.round(speed);
    gearOut.textContent = Math.min(8, Math.max(1, Math.floor(speed / 40)));
    frame = requestAnimationFrame(tick);
  }

  function sync() {
    cancelAnimationFrame(frame);
    if (!paused && !reduced && visible && !document.hidden) { last = performance.now(); frame = requestAnimationFrame(tick); }
  }

  function resize() {
    const ratio = Math.min(2, devicePixelRatio || 1);
    w = hero.clientWidth;
    h = hero.clientHeight;
    canvas.width = w * ratio;
    canvas.height = h * ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    draw();
  }
  new ResizeObserver(resize).observe(hero);
  resize();
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); }).observe(hero);
  document.addEventListener("visibilitychange", sync);

  hero.addEventListener("pointermove", (e) => {
    const r = hero.getBoundingClientRect();
    wanted = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - (w < 760 ? 0.5 : 0.68)) * (w < 760 ? 2.6 : 3.4)));
  });
  hero.addEventListener("pointerdown", (e) => { if (!e.target.closest("a,button")) boost = true; });
  ["pointerup", "pointercancel", "blur"].forEach((name) => addEventListener(name, () => { boost = false; }));
  addEventListener("keydown", (e) => {
    if (!visible || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    wanted = Math.max(-1, Math.min(1, wanted + (e.key === "ArrowLeft" ? -0.25 : 0.25)));
  });

  const toggle = $("#motion");
  const setPaused = (value) => {
    paused = value;
    root.classList.toggle("paused", paused);
    toggle.textContent = paused ? text.play : text.pause;
    toggle.setAttribute("aria-pressed", String(paused));
    sync();
  };
  if (reduced) toggle.hidden = true;
  toggle.addEventListener("click", () => setPaused(!paused));
  setPaused(false);

  /* ---------- reaction test ---------- */
  const pad = $("#pad");
  const lamps = $$("#game-lights i");
  const lastOut = $("#last");
  const bestOut = $("#best");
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
