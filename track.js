// The night circuit: sky, skyline, road, boards, lamps, sector gantry, cones and speed lines.
// The car stays at the origin with its nose towards -Z; the world moves towards +Z.
import * as THREE from "three";

const CREAM = "#f1e6cc", BLUE = "#1236a8", ORANGE = "#f26a1b", NIGHT = "#0b1433", HORIZON = "#17225c";
const LAMP_GAP = 18, LAMPS = 13, Z_MIN = -207, SPAN = LAMP_GAP * LAMPS;
// every repeating pattern divides this length, so travel can wrap without a visible jump
export const LOOP = 936;
const BOARD = 72;
const LANES = [-3.8, 0, 3.8];

const colour = (value) => ({ value: new THREE.Color(value) });
const canvas = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
const texture = (source, repeat = false) => {
  const t = new THREE.CanvasTexture(source);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = THREE.RepeatWrapping;
  return t;
};

export function buildTrack(scene) {
  const shared = { uTravel: { value: 0 }, uBend: { value: 0 }, uFog: colour(HORIZON) };
  const HEAD = "uniform float uTravel; uniform float uBend; varying vec3 vPos; varying vec2 vUv;";
  const BEND = "wp.x += uBend * pow(min(wp.z, 0.0), 2.0); gl_Position = projectionMatrix * viewMatrix * wp;";
  const material = (options) => new THREE.ShaderMaterial(options);

  /* ---------- sky and skyline ---------- */
  const sky = new THREE.Mesh(new THREE.SphereGeometry(320, 32, 20), material({
    uniforms: { uFog: shared.uFog, uTop: colour("#050a1f"), uMid: colour("#10206b"), uGlow: colour(ORANGE), uStar: colour(CREAM) },
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: "varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform vec3 uFog, uTop, uMid, uGlow, uStar; varying vec3 vDir;
      float hash(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      void main(){
        vec3 d = normalize(vDir);
        vec3 c = mix(uFog, uMid, smoothstep(0.0, 0.14, d.y));
        c = mix(c, uTop, smoothstep(0.1, 0.5, d.y));
        float ahead = 0.3 + 0.7 * smoothstep(-0.2, 1.0, -d.z);
        c += uGlow * exp(-pow((d.y - 0.045) / 0.045, 2.0)) * 0.55 * ahead;
        c = mix(c, uStar, step(0.9975, hash(floor(d * 190.0))) * smoothstep(0.16, 0.4, d.y) * 0.8);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  sky.renderOrder = -2;
  sky.frustumCulled = false;
  scene.add(sky);

  const town = canvas(2048, 256);
  const t = town.getContext("2d");
  let seed = 17;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let x = 0; x < 2048;) {
    const w = 22 + random() * 60, h = 20 + random() * random() * 150;
    t.fillStyle = "#070d28";
    t.fillRect(x, 256 - h, w, h);
    for (let wy = 256 - h + 7; wy < 232; wy += 11) {
      for (let wx = x + 5; wx < x + w - 6; wx += 10) {
        if (random() < 0.16) {
          t.fillStyle = random() < 0.7 ? "rgba(241,230,204,.75)" : "rgba(242,106,27,.85)";
          t.fillRect(wx, wy, 3, 4);
        }
      }
    }
    x += w + random() * 8;
  }
  const townMap = texture(town, true);
  townMap.repeat.x = 3;
  const skyline = new THREE.Mesh(
    new THREE.CylinderGeometry(200, 200, 34, 96, 1, true),
    new THREE.MeshBasicMaterial({ map: townMap, transparent: true, side: THREE.BackSide, depthWrite: false, toneMapped: false }),
  );
  skyline.position.y = 15;
  skyline.renderOrder = -1;
  scene.add(skyline);

  /* ---------- road ---------- */
  const road = {
    ...shared,
    uCar: { value: 0 }, uPit: { value: 0 }, uBoost: { value: 0 },
    uAsphalt: colour("#141a2c"), uGravel: colour("#0a1030"), uCream: colour(CREAM), uOrange: colour(ORANGE),
    uLamp: colour("#ffc98a"), uTail: colour("#ff3b1f"), uBeam: colour("#fff1d6"),
  };
  const plane = new THREE.PlaneGeometry(420, 300, 60, 150);
  plane.rotateX(-Math.PI / 2);
  plane.translate(0, 0, -90);
  const ground = new THREE.Mesh(plane, material({
    uniforms: road,
    vertexShader: `${HEAD} void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vPos = wp.xyz; ${BEND} }`,
    fragmentShader: `uniform float uTravel, uCar, uPit, uBoost;
      uniform vec3 uFog, uAsphalt, uGravel, uCream, uOrange, uLamp, uTail, uBeam;
      varying vec3 vPos;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float band(float v, float lo, float hi){ float w = max(fwidth(v), 0.001); return smoothstep(lo - w, lo + w, v) - smoothstep(hi - w, hi + w, v); }
      // repeating blocks that fade to their average far away instead of shimmering
      float blocks(float s, float period){
        float w = fwidth(s) / period, p = fract(s / period);
        float hard = smoothstep(0.0, w + 0.001, p) * (1.0 - smoothstep(0.5 - w, 0.5 + w + 0.001, p));
        return mix(hard, 0.5, smoothstep(0.2, 0.6, w));
      }
      void main(){
        float x = vPos.x, z = vPos.z, s = z - uTravel, ax = abs(x);
        float fine = 1.0 - smoothstep(0.03, 0.12, fwidth(s) + fwidth(x));
        vec3 c = uAsphalt * (0.85 + 0.3 * mix(0.5, hash(floor(vec2(x, s) * 14.0)), fine));
        float off = smoothstep(6.85, 6.95, ax);
        c = mix(c, uGravel * (0.8 + 0.4 * mix(0.5, hash(floor(vec2(x, s) * 3.0)), fine)), off);
        vec3 kerb = mix(uCream * 0.62, uOrange * 0.85, blocks(s, 3.0));
        c = mix(c, kerb, band(ax, 5.98, 6.9));
        c = mix(c, uCream * 0.62, band(ax, 1.94, 2.06) * blocks(s, 6.0));
        c = mix(c, uCream * 0.62, band(ax, 5.52, 5.66));
        // pools of light under the lamps
        float dz = mod(s, ${LAMP_GAP.toFixed(1)}) - ${(LAMP_GAP / 2).toFixed(1)};
        float pool = exp(-pow(ax - 8.0, 2.0) / 30.0 - dz * dz / 14.0);
        c += uLamp * pool * 0.045 + c * uLamp * pool * 1.5;
        float ahead = -z - 2.2;
        if (ahead > 0.0) {
          float beam = exp(-pow((x - uCar) / (0.8 + ahead * 0.2), 2.0)) * exp(-ahead / 12.0) * smoothstep(0.0, 1.6, ahead);
          c += uBeam * beam * 0.07 + c * uBeam * beam * 2.2;
        }
        float back = z - 2.0;
        if (back > 0.0) {
          float glow = exp(-pow((abs(x - uCar) - 0.62) * 2.6, 2.0)) * exp(-back / (1.1 + uBoost * 3.5)) * smoothstep(0.0, 0.6, back);
          c += uTail * glow * (0.16 + uBoost * 0.35);
        }
        // pit box painted around the parked car
        float box = max(abs(x - uCar) / 2.0, abs(z) / 3.6);
        c = mix(c, uOrange, band(box, 0.93, 1.0) * uPit);
        c = mix(c, uFog, smoothstep(26.0, 175.0, length(vPos.xz)));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  ground.frustumCulled = false;
  scene.add(ground);

  /* ---------- boards and lamps on both sides ---------- */
  const sign = canvas(4096, 72);
  const drawBoards = () => {
    const c = sign.getContext("2d");
    const panels = [
      ["RHUAN KHEVINY", CREAM, BLUE], ["TRIAGE DESK", BLUE, CREAM], ["17", ORANGE, NIGHT],
      ["FOCUS COFRE", CREAM, BLUE], ["JOB-ALERT", BLUE, CREAM], ["REMOTE · EUROPE", ORANGE, NIGHT],
    ];
    const wide = sign.width / panels.length;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = "italic 900 44px Archivo, 'Arial Black', sans-serif";
    panels.forEach(([label, back, front], i) => {
      c.fillStyle = back;
      c.fillRect(i * wide, 0, wide + 1, 72);
      c.fillStyle = front;
      c.fillText(label, (i + 0.5) * wide, 40, wide - 50);
      c.fillStyle = NIGHT;
      c.fillRect(i * wide, 0, 6, 72);
    });
  };
  drawBoards();
  const signMap = texture(sign, true);

  const post = new THREE.BoxGeometry(0.16, 5.4, 0.16);
  post.translate(0, 2.7, 0);
  const wrap = `mod(base + uTravel - (${Z_MIN.toFixed(1)}), ${SPAN.toFixed(1)}) + (${Z_MIN.toFixed(1)})`;
  const postMaterial = material({
    uniforms: { ...shared, uPost: colour("#2b376f") },
    vertexShader: `${HEAD} void main(){
      vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
      float base = instanceMatrix[3].z;
      wp.z += ${wrap} - base; vPos = wp.xyz; ${BEND} }`,
    fragmentShader: `uniform vec3 uPost, uFog; varying vec3 vPos;
      void main(){ gl_FragColor = vec4(mix(uPost, uFog, smoothstep(30.0, 175.0, length(vPos.xz))), 1.0);
      #include <colorspace_fragment>
      }`,
  });
  const glowUniforms = { ...shared, uSize: { value: 900 }, uLamp: colour("#ffd9a8") };
  const glowMaterial = material({
    uniforms: glowUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `${HEAD} uniform float uSize; varying float vFade; void main(){
      vec4 wp = modelMatrix * vec4(position, 1.0);
      float base = position.z;
      wp.z = ${wrap}; vFade = 1.0 - smoothstep(60.0, 205.0, length(wp.xz)); vPos = wp.xyz; ${BEND}
      gl_PointSize = clamp(uSize / max(-(viewMatrix * wp).z, 1.0), 2.0, 220.0); }`,
    fragmentShader: `uniform vec3 uLamp; varying float vFade;
      void main(){ float d = length(gl_PointCoord - 0.5) * 2.0;
      float a = (exp(-d * d * 7.0) * 0.6 + smoothstep(0.17, 0.1, d)) * (1.0 - smoothstep(0.8, 1.0, d));
      gl_FragColor = vec4(uLamp, a * vFade);
      #include <colorspace_fragment>
      }`,
  });

  const sides = [-1, 1].map((side) => {
    const group = new THREE.Group();
    const wall = new THREE.PlaneGeometry(300, 1.25, 150, 1);
    wall.rotateY((-side * Math.PI) / 2);
    const board = new THREE.Mesh(wall, material({
      uniforms: { ...shared, uMap: { value: signMap }, uSide: { value: side } },
      vertexShader: `${HEAD} void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vPos = wp.xyz; ${BEND} }`,
      fragmentShader: `uniform sampler2D uMap; uniform float uSide, uTravel; uniform vec3 uFog; varying vec3 vPos; varying vec2 vUv;
        void main(){ vec3 c = texture2D(uMap, vec2(uSide * (vPos.z - uTravel) / ${BOARD.toFixed(1)}, vUv.y)).rgb * 0.62;
        gl_FragColor = vec4(mix(c, uFog, smoothstep(30.0, 170.0, length(vPos.xz))), 1.0);
        #include <colorspace_fragment>
        }`,
    }));
    board.position.set(side * 0.9, 0.62, -90);
    board.frustumCulled = false;

    const posts = new THREE.InstancedMesh(post, postMaterial, LAMPS);
    const heads = [];
    const at = new THREE.Matrix4();
    for (let i = 0; i < LAMPS; i++) {
      const z = Z_MIN + i * LAMP_GAP;
      posts.setMatrixAt(i, at.makeTranslation(0, 0, z));
      heads.push(-side * 0.3, 5.45, z);
    }
    posts.frustumCulled = false;
    const points = new THREE.BufferGeometry();
    points.setAttribute("position", new THREE.Float32BufferAttribute(heads, 3));
    const glow = new THREE.Points(points, glowMaterial);
    glow.frustumCulled = false;
    group.add(board, posts, glow);
    scene.add(group);
    return { side, group };
  });

  /* ---------- sector gantry ---------- */
  const banner = canvas(1536, 160);
  const bannerMap = texture(banner);
  const gantry = new THREE.Group();
  const steel = new THREE.MeshBasicMaterial({ color: "#26336e" });
  for (const x of [-8, 8]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.35, 5.6, 0.35), steel);
    leg.position.set(x, 2.8, 0);
    gantry.add(leg);
  }
  const face = new THREE.Mesh(new THREE.PlaneGeometry(16.4, 1.7), new THREE.MeshBasicMaterial({ map: bannerMap, toneMapped: false }));
  face.position.set(0, 4.75, 0.2);
  gantry.add(face);
  gantry.visible = false;
  scene.add(gantry);
  let label = "", parked = false;
  const drawBanner = () => {
    const c = banner.getContext("2d");
    c.fillStyle = CREAM;
    c.fillRect(0, 0, 1536, 160);
    c.fillStyle = ORANGE;
    c.fillRect(0, 136, 1536, 24);
    c.fillStyle = BLUE;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = "italic 900 84px Archivo, 'Arial Black', sans-serif";
    c.fillText(label, 768, 72, 1440);
    bannerMap.needsUpdate = true;
  };

  /* ---------- cones for the driving game ---------- */
  const stripes = canvas(8, 64);
  const s = stripes.getContext("2d");
  s.fillStyle = ORANGE;
  s.fillRect(0, 0, 8, 64);
  s.fillStyle = CREAM;
  s.fillRect(0, 22, 8, 12);
  const cone = new THREE.ConeGeometry(0.5, 1.15, 16);
  cone.translate(0, 0.58, 0);
  const cones = new THREE.InstancedMesh(cone, new THREE.MeshBasicMaterial({ map: texture(stripes), toneMapped: false }), 8);
  cones.frustumCulled = false;
  cones.visible = false;
  scene.add(cones);
  let items = [];
  const dummy = new THREE.Object3D();
  const lane = () => LANES[Math.floor(Math.random() * LANES.length)];

  /* ---------- speed lines ---------- */
  const lines = [], ends = [];
  for (let i = 0; i < 90; i++) {
    const x = (Math.random() < 0.5 ? -1 : 1) * (3 + Math.random() * 11), y = 0.3 + Math.random() * 6, z = Math.random() * 78;
    lines.push(x, y, z, x, y, z);
    ends.push(0, 1);
  }
  const streak = new THREE.BufferGeometry();
  streak.setAttribute("position", new THREE.Float32BufferAttribute(lines, 3));
  streak.setAttribute("tail", new THREE.Float32BufferAttribute(ends, 1));
  const streaks = new THREE.LineSegments(streak, material({
    uniforms: { ...shared, uBoost: road.uBoost, uColour: colour(CREAM) },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `${HEAD} uniform float uBoost; attribute float tail; void main(){
      vec4 wp = vec4(position, 1.0);
      wp.z = mod(position.z + uTravel, 78.0) - 60.0 + tail * 5.0 * uBoost; vPos = wp.xyz; ${BEND} }`,
    fragmentShader: `uniform vec3 uColour; uniform float uBoost; void main(){ gl_FragColor = vec4(uColour, uBoost * 0.42);
      #include <colorspace_fragment>
      }`,
  }));
  streaks.frustumCulled = false;
  scene.add(streaks);

  return {
    redraw() {
      drawBoards();
      signMap.needsUpdate = true;
      if (label) drawBanner();
    },
    pointScale(pixels) { glowUniforms.uSize.value = pixels * 1.5; },
    sector(text, stop, snap) {
      label = text;
      parked = stop;
      drawBanner();
      gantry.visible = true;
      // at the pit stop it stands behind the car, facing the camera and low enough to stay in frame
      gantry.scale.setScalar(stop ? 0.6 : 1);
      gantry.rotation.y = stop ? -2.09 : 0;
      if (stop) gantry.position.set(10.4, -2.35, 6);
      else gantry.position.set(0, 0, snap ? -19 : -85);
    },
    hideSector() { gantry.visible = false; },
    cones: {
      show(on) {
        cones.visible = on;
        if (on) items = Array.from({ length: cones.count }, (_, i) => ({ x: lane(), z: -55 - i * 19, hit: false }));
      },
      // returns how many cones the car touched during this step
      step(distance, carX, bend) {
        let hits = 0;
        items.forEach((item, i) => {
          item.z += distance;
          if (!item.hit && Math.abs(item.z) < 2.5 && Math.abs(item.x - carX) < 1.35) { item.hit = true; hits++; }
          if (item.z > 18) Object.assign(item, { x: lane(), z: item.z - cones.count * 19, hit: false });
          dummy.position.set(item.x + bend * Math.min(item.z, 0) ** 2, 0, item.z);
          dummy.scale.setScalar(item.hit ? 0 : 1);
          dummy.updateMatrix();
          cones.setMatrixAt(i, dummy.matrix);
        });
        cones.instanceMatrix.needsUpdate = true;
        return hits;
      },
    },
    update({ camera, travel, bend, carX, pit, boost, half, distance }) {
      shared.uTravel.value = travel;
      shared.uBend.value = bend;
      road.uCar.value = carX;
      road.uPit.value = pit;
      road.uBoost.value = boost;
      streaks.visible = boost > 0.01;
      sky.position.copy(camera.position);
      skyline.rotation.y = bend * 90;
      // a side is hidden when the camera has moved behind it
      sides.forEach(({ side, group }) => {
        group.position.x = side * half;
        group.visible = side * camera.position.x < half - 1;
      });
      if (gantry.visible && !parked) {
        gantry.position.z += distance;
        gantry.position.x = bend * Math.min(gantry.position.z, 0) ** 2;
        if (gantry.position.z > 26) gantry.visible = false;
      }
    },
  };
}
