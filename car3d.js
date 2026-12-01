// The car on the night circuit. The page scroll moves the camera between four stops;
// drive mode switches to a chase camera with cones to avoid.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { DecalGeometry } from "three/addons/geometries/DecalGeometry.js";
import { buildTrack, LOOP } from "./track.js";

const CREAM = "#f1e6cc", BLUE = "#1236a8", ORANGE = "#f26a1b", NIGHT = "#0b1433";
// unpacked size of car.glb: a server that compresses it reports a smaller total than what arrives
const CAR_BYTES = 5767528;

const LIVERIES = {
  cream: { body: CREAM, trim: BLUE, wide: BLUE, thin: ORANGE, disc: BLUE, digits: CREAM },
  blue: { body: BLUE, trim: NIGHT, wide: CREAM, thin: ORANGE, disc: CREAM, digits: BLUE },
  night: { body: "#141a2b", trim: "#07090f", wide: ORANGE, thin: CREAM, disc: CREAM, digits: NIGHT },
};

// azimuth is measured from the nose of the car, elevation from the ground
const VIEWS = [
  { az: 34, el: 8, zoom: 1.0, door: 0, speed: 188 },
  { az: 82, el: 6, zoom: 1.04, door: 0, speed: 246 },
  { az: 60, el: 18, zoom: 0.9, door: 1, speed: 0 },
  { az: 150, el: 12, zoom: 1.02, door: 0, speed: 278 },
];

export async function mount({ host, url, reduced, progress = 0, labels = [], hold = false, onProgress, onState }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  let ratio = Math.min(devicePixelRatio, 1.6);
  renderer.setPixelRatio(ratio);
  renderer.toneMapping = THREE.NeutralToneMapping;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 1, 0.2, 800);

  const gltf = await new GLTFLoader().loadAsync(url, (e) => {
    onProgress?.(Math.min(100, Math.round((e.loaded / Math.max(e.total, CAR_BYTES)) * 100)));
  });
  await document.fonts?.load("italic 900 300px Archivo").catch(() => {});

  /* ---------- light: studio reflections tinted for the night, plus passing lamps ---------- */
  const pmrem = new THREE.PMREMGenerator(renderer);
  const studio = new RoomEnvironment();
  const glow = (tint, strength, w, h, x, y, z) => {
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(strength), side: THREE.DoubleSide }),
    );
    panel.position.set(x, y, z);
    panel.lookAt(0, 0, 0);
    studio.add(panel);
  };
  glow(ORANGE, 5, 9, 0.8, 0, 0.6, -4.5);
  glow("#5577ff", 3, 0.8, 5, 4.5, 2, 1);
  scene.environment = pmrem.fromScene(studio, 0.03).texture;
  scene.environmentIntensity = 0.62;
  const key = new THREE.DirectionalLight("#dfe6ff", 1.3);
  key.position.set(-5, 7, -3);
  const rim = new THREE.DirectionalLight(ORANGE, 1.1);
  rim.position.set(6, 2.5, 6);
  const lamps = [-1, 1].map((side) => {
    const lamp = new THREE.PointLight("#ffd29a", 0, 18, 1.8);
    lamp.position.set(side * 4.6, 3.6, 0);
    scene.add(lamp);
    return lamp;
  });
  scene.add(key, rim);

  const car = gltf.scene;
  car.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(car);
  const centre = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  car.position.set(-centre.x, -box.min.y, -centre.z);
  scene.add(car);
  car.updateMatrixWorld(true);

  /* ---------- materials and stripes ---------- */
  const stripes = { wide: { value: new THREE.Color() }, thin: { value: new THREE.Color() }, inverse: { value: new THREE.Matrix4() } };
  const body = new Set(), trim = new Set(), accents = new Set();

  const addStripes = (material) => {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.stripeWide = stripes.wide;
      shader.uniforms.stripeThin = stripes.thin;
      shader.uniforms.carInverse = stripes.inverse;
      // measured in the car's own space, so the stripes stay put while it steers
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying float vAcross;\nuniform mat4 carInverse;")
        .replace("#include <project_vertex>", "#include <project_vertex>\nvAcross = (carInverse * modelMatrix * vec4(transformed, 1.0)).x;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vAcross;\nuniform vec3 stripeWide;\nuniform vec3 stripeThin;")
        .replace("#include <color_fragment>", `#include <color_fragment>
          float across = abs(vAcross);
          float edge = max(fwidth(across), 0.001);
          float inWide = 1.0 - smoothstep(0.19 - edge, 0.19 + edge, across);
          float inThin = smoothstep(0.235 - edge, 0.235 + edge, across) - smoothstep(0.30 - edge, 0.30 + edge, across);
          diffuseColor.rgb = mix(mix(diffuseColor.rgb, stripeWide, inWide), stripeThin, inThin);`);
    };
    material.customProgramCacheKey = () => "stripes";
  };

  car.traverse((object) => {
    if (!object.isMesh) return;
    object.frustumCulled = false;
    const material = object.material;
    const name = material.name;
    if (name.startsWith("Paint")) {
      const set = name.startsWith("Paint 1") ? body : trim;
      if (!set.has(material)) {
        material.metalness = 0.12;
        material.roughness = 0.3;
        material.normalMap = null;
        material.clearcoat = 1;
        material.clearcoatRoughness = 0.06;
        addStripes(material);
        set.add(material);
      }
    } else if (name === "Glass") {
      material.transmission = 0;
      material.transparent = true;
      material.opacity = 0.34;
      material.depthWrite = false;
      material.color.set(NIGHT);
      material.roughness = 0.04;
    } else if (name.startsWith("Interior 3")) {
      accents.add(material);
    }
  });
  accents.forEach((m) => m.color.set(ORANGE));

  /* ---------- number 17 on both doors ---------- */
  const badge = document.createElement("canvas");
  badge.width = badge.height = 512;
  const badgeTexture = new THREE.CanvasTexture(badge);
  badgeTexture.colorSpace = THREE.SRGBColorSpace;
  badgeTexture.anisotropy = 8;
  const badgeMaterial = new THREE.MeshStandardMaterial({
    map: badgeTexture, transparent: true, depthWrite: false, roughness: 0.35,
    polygonOffset: true, polygonOffsetFactor: -4,
  });
  const drawBadge = ({ disc, digits }) => {
    const c = badge.getContext("2d");
    c.clearRect(0, 0, 512, 512);
    c.fillStyle = disc;
    c.beginPath();
    c.arc(256, 256, 246, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = digits;
    c.font = "italic 900 290px Archivo, 'Arial Black', sans-serif";
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    const m = c.measureText("17");
    c.fillText("17", 250, 256 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
    badgeTexture.needsUpdate = true;
  };

  const doors = ["BodyDoorLColor1", "BodyDoorRColor1"].map((name) => car.getObjectByName(name)).filter(Boolean)
    .map((node) => {
      const panels = [];
      node.traverse((o) => {
        if (!o.isMesh || !o.material.name.startsWith("Paint")) return;
        for (let p = o; p && p !== node; p = p.parent) if (/Mirror|Handle/.test(p.name)) return;
        panels.push(o);
      });
      const area = new THREE.Box3();
      panels.forEach((p) => area.expandByObject(p));
      const at = area.getCenter(new THREE.Vector3());
      const side = Math.sign(at.x) || 1;
      const ray = new THREE.Raycaster(new THREE.Vector3(side * 5, at.y, at.z), new THREE.Vector3(-side, 0, 0));
      const hit = ray.intersectObjects(panels, false)[0];
      if (hit) {
        const facing = new THREE.Euler(0, (side * Math.PI) / 2, 0);
        panels.forEach((panel) => {
          const geometry = new DecalGeometry(panel, hit.point, facing, new THREE.Vector3(0.52, 0.52, 0.5));
          if (!geometry.attributes.position?.count) return;
          const decal = new THREE.Mesh(geometry, badgeMaterial);
          scene.add(decal);
          node.attach(decal);
        });
      }
      return { node, side, closed: node.quaternion.clone() };
    });

  const nose = car.getObjectByName("BodyHeadlights");
  const front = nose && new THREE.Box3().setFromObject(nose).getCenter(new THREE.Vector3()).z < 0 ? -1 : 1;

  const wheels = ["WheelFrontL", "WheelFrontR", "WheelRearL", "WheelRearR"]
    .map((name) => car.getObjectByName(name)).filter(Boolean)
    .map((node) => {
      const axle = new THREE.Vector3(1, 0, 0).applyQuaternion(node.getWorldQuaternion(new THREE.Quaternion()));
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(node.parent.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();
      return { node, rest: node.quaternion.clone(), roll: (Math.sign(axle.x) || 1) * front, up, steers: node.name.includes("Front") };
    });

  /* ---------- the rig that moves: car, shadow, nose turned towards -Z ---------- */
  const rig = new THREE.Group();
  const flip = new THREE.Group();
  flip.rotation.y = front > 0 ? Math.PI : 0;
  flip.add(car);
  rig.add(flip);
  const shade = document.createElement("canvas");
  shade.width = shade.height = 256;
  const s = shade.getContext("2d");
  const fade = s.createRadialGradient(128, 128, 20, 128, 128, 126);
  fade.addColorStop(0, "rgba(0,0,0,.82)");
  fade.addColorStop(0.65, "rgba(0,0,0,.5)");
  fade.addColorStop(1, "rgba(0,0,0,0)");
  s.fillStyle = fade;
  s.fillRect(0, 0, 256, 256);
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(size.x * 1.45, size.z * 1.3),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shade), transparent: true, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.012;
  rig.add(shadow);
  scene.add(rig);

  const track = buildTrack(scene);

  /* ---------- state and render loop ---------- */
  const axisX = new THREE.Vector3(1, 0, 0), axisZ = new THREE.Vector3(0, 0, 1);
  const turn = new THREE.Quaternion(), yawTurn = new THREE.Quaternion();
  const goalAt = new THREE.Vector3(), goalLook = new THREE.Vector3(), look = new THREE.Vector3();
  let width = 1, height = 1, shift = 0, shiftShown = 0;
  let wanted = progress, shown = progress, orbit = 0, sector = -1;
  let doorChoice = null, doorShown = 0;
  let speed = 0, travel = 0, spin = 0, clock = 0, carX = 0, steer = 0, bend = 0, boostShown = 0;
  let boosting = false, paused = false, driving = false, held = hold, snap = true;
  let metres = 0, clean = 0, hits = 0, penalty = 0;
  let frame = 0, last = 0, visible = true, slow = 0, counted = 0;

  const moving = () => driving || (!paused && !reduced);
  const damp = (rate, dt) => 1 - Math.exp(-dt * rate);

  const viewAt = (p) => {
    const i = Math.min(VIEWS.length - 2, Math.max(0, Math.floor(p)));
    const t = THREE.MathUtils.smoothstep(p - i, 0, 1);
    const a = VIEWS[i], b = VIEWS[i + 1];
    const mix = (k) => a[k] + (b[k] - a[k]) * t;
    return { az: mix("az"), el: mix("el"), zoom: mix("zoom"), door: mix("door"), speed: mix("speed") };
  };

  const orbitPlace = (view, extra, aspect) => {
    const az = THREE.MathUtils.degToRad(view.az) + extra;
    const el = THREE.MathUtils.degToRad(view.el);
    const halfV = Math.tan(THREE.MathUtils.degToRad(13));
    const radius = Math.max(size.x, size.z) / 2;
    const distance = Math.max((radius * 1.24) / (halfV * aspect), (size.y * 1.05) / halfV) * view.zoom + radius * 0.35;
    goalAt.set(
      carX - Math.sin(az) * Math.cos(el) * distance,
      size.y * 0.42 + Math.sin(el) * distance,
      -Math.cos(az) * Math.cos(el) * distance,
    );
    goalLook.set(carX, size.y * 0.46, 0);
  };

  const chasePlace = (aspect) => {
    const far = aspect < 1 ? 15 : 11.5;
    goalAt.set(carX * 0.72, aspect < 1 ? 4.6 : 3.5, far);
    goalLook.set(carX * 0.45 + bend * 320, 0.7, -9);
  };

  const pose = (open, yaw) => {
    // only the door facing the camera opens
    const facing = (Math.sign(camera.position.x - carX) || 1) * (front > 0 ? -1 : 1);
    doors.forEach(({ node, side, closed }) => {
      const angle = side === facing ? -side * open * 0.95 : 0;
      node.quaternion.copy(closed).multiply(turn.setFromAxisAngle(axisZ, angle));
    });
    wheels.forEach(({ node, rest, roll, up, steers }) => {
      node.quaternion.copy(rest).multiply(turn.setFromAxisAngle(axisX, spin * roll));
      if (steers) node.quaternion.premultiply(yawTurn.setFromAxisAngle(up, yaw * 2.6));
    });
  };

  const tick = (now) => {
    frame = 0;
    const raw = (now - last) / 1000;
    const dt = Math.min(0.05, raw > 0 ? raw : 0.016);
    last = now;
    const run = moving();
    if (run) clock += dt;

    const still = reduced || paused;
    const k = reduced || snap ? 1 : damp(7, dt);
    const goal = reduced ? Math.round(wanted) : wanted;
    shown += (goal - shown) * k;
    const view = viewAt(shown);
    const doorWanted = driving ? 0 : doorChoice ?? view.door;

    let cruise = 0;
    if (driving) cruise = penalty > 0 ? 70 : boosting ? 320 : 205;
    else if (run && !held && doorWanted < 0.5) cruise = view.speed * (1 - doorWanted) + (boosting ? 75 : 0) + Math.sin(clock * 0.7) * 5;
    if (!run) speed = 0;
    else speed += (cruise - speed) * damp(cruise < speed ? 3.2 : 1.3, dt);
    penalty = Math.max(0, penalty - dt);

    const distance = speed * 0.17 * dt;
    travel = (travel + distance) % LOOP;
    spin += Math.min(speed * 0.1, 19) * dt;

    const parked = !driving && doorWanted > 0.5;
    const before = carX;
    const side = parked ? 0 : steer * (driving ? 4.4 : 1.2);
    carX += (side - carX) * (reduced || paused ? 1 : damp(driving ? 6.5 : 2.6, dt));
    const sway = (carX - before) / dt;
    const yaw = run ? THREE.MathUtils.clamp(-sway * 0.028, -0.16, 0.16) : 0;
    bend += ((run ? Math.sin(clock * (driving ? 0.23 : 0.13)) * (driving ? 0.0009 : 0.0005) : 0) - bend) * damp(2, dt);

    rig.position.set(carX, run ? Math.sin(clock * 31) * 0.003 * Math.min(1, speed / 200) : 0, 0);
    rig.rotation.set(0, yaw, run ? THREE.MathUtils.clamp(sway * 0.004, -0.025, 0.025) : 0);
    rig.updateMatrixWorld(true);
    stripes.inverse.value.copy(rig.matrixWorld).invert();

    const stop = Math.round(wanted);
    if (!driving && stop !== sector && labels[stop]) {
      sector = stop;
      track.sector(labels[stop], VIEWS[stop]?.speed === 0, !run);
    }

    shiftShown += ((driving ? 0 : shift) - shiftShown) * k;
    if (driving) chasePlace(width / height);
    else orbitPlace(view, orbit, (width * (1 - shift)) / height);
    const follow = reduced || snap ? 1 : damp(driving ? 5 : 8, dt);
    camera.position.lerp(goalAt, follow);
    look.lerp(goalLook, follow);
    camera.lookAt(look);
    boostShown += ((run ? THREE.MathUtils.clamp((speed - 225) / 90, 0, 1) : 0) - boostShown) * damp(5, dt);
    const base = driving ? (width < height ? 54 : 42) : 26;
    camera.fov += (base + boostShown * (driving ? 9 : 3) - camera.fov) * follow;
    if (shiftShown > 0.001) camera.setViewOffset(width, height, (-width * shiftShown) / 2, 0, width, height);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();

    const doorGoal = speed < 30 ? doorWanted : 0;
    doorShown += (doorGoal - doorShown) * k;
    pose(doorShown, yaw);

    const lampZ = ((travel % 18) + 18) % 18 - 9;
    lamps.forEach((lamp) => {
      lamp.position.z = lampZ;
      lamp.intensity = 34 * Math.max(0, 1 - Math.abs(lampZ) / 9);
    });
    track.update({
      camera, travel, bend, carX, boost: boostShown, distance, half: driving ? 10.5 : 17,
      pit: parked ? Math.max(0, 1 - speed / 70) : 0,
    });
    if (driving) {
      const touched = track.cones.step(distance, carX, bend);
      if (touched) { hits += touched; penalty = 0.9; clean = 0; }
      else clean += distance;
      metres += distance;
    }
    renderer.render(scene, camera);
    snap = false;
    onState?.({ speed: Math.round(speed), driving, metres, clean, hits, bumped: penalty > 0.5 });

    // lower the resolution on slow machines
    if (run && raw > 0 && raw < 0.2) {
      slow += raw;
      if (++counted === 90) {
        if (slow / counted > 0.027 && ratio > 0.75) { ratio = Math.max(0.75, ratio - 0.3); renderer.setPixelRatio(ratio); resize(); }
        slow = counted = 0;
      }
    }
    const unsettled = Math.abs(goal - shown) > 0.0005 || Math.abs(doorGoal - doorShown) > 0.002
      || camera.position.distanceToSquared(goalAt) > 0.0001;
    if (run || (still && unsettled)) request();
  };
  function request() {
    if (!frame && visible && !document.hidden) frame = requestAnimationFrame(tick);
  }

  function resize() {
    width = Math.max(1, host.clientWidth);
    height = Math.max(1, host.clientHeight);
    shift = width >= 900 ? 0.4 : 0;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    track.pointScale(height * ratio);
    request();
  }

  const apply = (name) => {
    const livery = LIVERIES[name] || LIVERIES.cream;
    body.forEach((m) => m.color.set(livery.body));
    trim.forEach((m) => m.color.set(livery.trim));
    stripes.wide.value.set(livery.wide);
    stripes.thin.value.set(livery.thin);
    drawBadge(livery);
    request();
  };

  apply("cream");
  track.redraw();
  host.append(renderer.domElement);
  new ResizeObserver(() => { snap ||= paused || reduced; resize(); }).observe(host);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) { last = performance.now(); request(); }
  }).observe(host);
  document.addEventListener("visibilitychange", () => { last = performance.now(); request(); });
  resize();
  renderer.domElement.addEventListener("webglcontextlost", () => host.classList.remove("ready"));
  renderer.domElement.addEventListener("webglcontextrestored", () => host.classList.add("ready"));

  return {
    paint: apply,
    scroll(p) {
      if (Math.round(p) !== Math.round(wanted)) { doorChoice = null; orbit = 0; }
      wanted = p;
      request();
    },
    orbit(radians) { if (!driving) { orbit += radians; request(); } },
    steer(value) { steer = THREE.MathUtils.clamp(value, -1, 1); request(); },
    boost(on) { boosting = on; },
    launch() { held = false; request(); },
    pause(on) { paused = on; request(); },
    drive(on) {
      driving = on;
      held = false;
      steer = 0;
      boosting = false;
      metres = clean = hits = penalty = 0;
      orbit = 0;
      doorChoice = null;
      sector = -1;
      track.cones.show(on);
      if (on) track.hideSector();
      request();
    },
    doorOpen: () => (doorChoice ?? viewAt(wanted).door) > 0.5,
    toggleDoor() {
      doorChoice = (doorChoice ?? viewAt(wanted).door) > 0.5 ? 0 : 1;
      request();
    },
    // still image used for the poster
    snapshot(w, h, offset = 0.4, type = "image/webp", quality = 0.86) {
      renderer.setPixelRatio(1);
      renderer.setSize(w, h, false);
      carX = 0;
      rig.position.set(0, 0, 0);
      rig.rotation.set(0, 0, 0);
      rig.updateMatrixWorld(true);
      stripes.inverse.value.copy(rig.matrixWorld).invert();
      orbitPlace(VIEWS[0], 0, (w * (1 - offset)) / h);
      camera.position.copy(goalAt);
      camera.lookAt(goalLook);
      camera.fov = 26;
      camera.aspect = w / h;
      camera.setViewOffset(w, h, (-w * offset) / 2, 0, w, h);
      camera.updateProjectionMatrix();
      pose(0, 0);
      track.hideSector();
      track.pointScale(h);
      lamps.forEach((lamp) => { lamp.position.z = -2; lamp.intensity = 24; });
      track.update({ camera, travel: 4, bend: 0, carX: 0, boost: 0, distance: 0, half: 17, pit: 0 });
      renderer.render(scene, camera);
      const image = renderer.domElement.toDataURL(type, quality);
      renderer.setPixelRatio(ratio);
      sector = -1;
      snap = true;
      resize();
      return image;
    },
  };
}
