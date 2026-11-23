"use client";

import * as React from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

const GREEN = "#0f3d34";
const GREEN_2 = "#0f5c4d";
const AMBER = "#d98b1f";
const MINT = "#7fc3b2";
const PAPER = "#fbfaf6";

/** The invoice printed on the top sheet: green header, amber rule, item lines, totals box. */
function invoiceTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 704;
  const g = c.getContext("2d")!;
  g.fillStyle = PAPER;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = GREEN;
  g.fillRect(0, 0, c.width, 120);
  g.fillStyle = "#ffffff";
  g.font = "700 44px Arial, sans-serif";
  g.fillText("INVOICE", 36, 78);
  g.font = "500 22px Arial, sans-serif";
  g.fillStyle = MINT;
  g.fillText("INV-2026-0042", 300, 76);
  g.fillStyle = AMBER;
  g.fillRect(36, 150, 90, 7);
  g.fillStyle = "#c9cdc6";
  for (let i = 0; i < 7; i++) {
    const y = 210 + i * 52;
    g.fillRect(36, y, 250, 14);
    g.fillRect(360, y, 116, 14);
  }
  g.fillStyle = "#e8e7e1";
  g.fillRect(270, 580, 206, 90);
  g.fillStyle = GREEN_2;
  g.font = "700 30px Arial, sans-serif";
  g.fillText("TZS 4,250,000", 280, 638);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** The round "PAID" seal stamped on the invoice. */
function sealTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.strokeStyle = "#0b4a3d";
  g.lineWidth = 12;
  g.beginPath();
  g.arc(128, 128, 112, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 4;
  g.beginPath();
  g.arc(128, 128, 92, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = "#0b4a3d";
  g.font = "800 64px Arial, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("PAID", 128, 132);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/**
 * The landing scene: a stack of invoice sheets on a dark green turntable with an amber ring. It turns
 * as the page scrolls; each chapter changes it: the quotation lifts off the stack, the invoice gets its
 * PAID seal and coins fill up, report bars rise, and the MDV apps orbit and connect to it.
 * Renders only while on screen; still for reduced motion; `fallback` without WebGL.
 */
export function Ledger3D({ progress, chapter, className, fallback }: { progress: React.RefObject<number>; chapter: React.RefObject<number>; className?: string; fallback?: React.ReactNode }) {
  const host = React.useRef<HTMLDivElement>(null);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      const id = requestAnimationFrame(() => setFailed(true));
      return () => cancelAnimationFrame(id);
    }
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    el.appendChild(renderer.domElement);
    renderer.domElement.setAttribute("aria-hidden", "true");
    renderer.domElement.style.position = "absolute";
    renderer.domElement.style.inset = "0";

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.85;
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    scene.add(new THREE.HemisphereLight("#e6efec", GREEN, 0.6));
    const sun = new THREE.DirectionalLight("#ffffff", 2.4);
    sun.position.set(4, 9, 5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 });
    sun.shadow.bias = -0.0004;
    scene.add(sun);
    const rim = new THREE.DirectionalLight(MINT, 1.1);
    rim.position.set(-5, 3, -4);
    scene.add(rim);

    // Turntable
    const table = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CircleGeometry(2.9, 96), new THREE.MeshBasicMaterial({ color: "#0b2e27", toneMapped: false, transparent: true, opacity: 0.55, depthWrite: false }));
    disc.rotation.x = -Math.PI / 2;
    table.add(disc);
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.9, 2.99, 128), new THREE.MeshBasicMaterial({ color: AMBER }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.002;
    table.add(ring);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(2.9, 96), new THREE.ShadowMaterial({ opacity: 0.4 }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.004;
    shadow.receiveShadow = true;
    table.add(shadow);
    scene.add(table);

    // The stack of sheets; the top one carries the printed invoice.
    const W = 1.5, D = 2.06, T = 0.018;
    const paper = new THREE.MeshStandardMaterial({ color: PAPER, roughness: 0.75, metalness: 0 });
    const printed = new THREE.MeshStandardMaterial({ map: invoiceTexture(), roughness: 0.6 });
    const sheets: THREE.Mesh[] = [];
    for (let i = 0; i < 9; i++) {
      const top = i === 8;
      const mats = top ? [paper, paper, printed, paper, paper, paper] : paper;
      const s = new THREE.Mesh(new THREE.BoxGeometry(W, T, D), mats);
      s.castShadow = true;
      s.receiveShadow = true;
      s.position.set(Math.sin(i * 1.7) * 0.03, 0.06 + i * (T + 0.004), Math.cos(i * 2.3) * 0.03);
      s.rotation.y = Math.sin(i * 0.9) * 0.04;
      table.add(s);
      sheets.push(s);
    }
    const topSheet = sheets[8]!;
    const base = sheets.map((s) => ({ y: s.position.y, ry: s.rotation.y, x: s.position.x }));

    // PAID seal on the top sheet.
    const seal = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.72), new THREE.MeshBasicMaterial({ map: sealTexture(), transparent: true, depthWrite: false }));
    seal.rotation.x = -Math.PI / 2;
    seal.rotation.z = 0.35;
    seal.position.set(0.32, T / 2 + 0.002, 0.45);
    seal.scale.setScalar(0.0001);
    topSheet.add(seal);

    // Gold coins beside the stack.
    const coinMat = new THREE.MeshStandardMaterial({ color: AMBER, metalness: 0.85, roughness: 0.28 });
    const coins: THREE.Mesh[] = [];
    for (let i = 0; i < 10; i++) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.055, 48), coinMat);
      c.castShadow = true;
      c.position.set(1.45 + Math.sin(i) * 0.02, 0.035 + i * 0.058, 0.55 + Math.cos(i) * 0.02);
      c.userData.y = c.position.y;
      c.visible = false;
      table.add(c);
      coins.push(c);
    }

    // Report bars behind the stack.
    const barMats = [new THREE.MeshStandardMaterial({ color: GREEN_2, roughness: 0.4 }), new THREE.MeshStandardMaterial({ color: AMBER, roughness: 0.35, metalness: 0.2 })];
    const heights = [0.55, 0.9, 0.7, 1.25, 1.6];
    const bars = heights.map((h, i) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.26, 1, 0.26), barMats[i === 4 ? 1 : 0]!);
      b.castShadow = true;
      b.position.set(-1.15 + i * 0.36, 0, -1.55);
      b.scale.y = 0.0001;
      b.userData.h = h;
      table.add(b);
      return b;
    });

    // The MDV apps: four glossy nodes that orbit and link to the stack.
    const nodeMat = new THREE.MeshStandardMaterial({ color: "#ffffff", metalness: 0.2, roughness: 0.25, emissive: GREEN_2, emissiveIntensity: 0.25 });
    const lineMat = new THREE.LineBasicMaterial({ color: MINT, transparent: true, opacity: 0 });
    const apps = new THREE.Group();
    const nodes = [0, 1, 2, 3].map((i) => {
      const n = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 2), nodeMat);
      n.castShadow = true;
      apps.add(n);
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      const line = new THREE.Line(geo, lineMat);
      apps.add(line);
      return { n, line, phase: (i * Math.PI) / 2 };
    });
    apps.scale.setScalar(0.0001);
    table.add(apps);

    const resize = () => {
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      camera.aspect = w / h;
      const halfV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      camera.userData.dist = Math.max(3.3 / (halfV * camera.aspect), 2.6 / halfV);
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    let visible = true;
    const io = new IntersectionObserver(([e]) => (visible = !!e?.isIntersecting));
    io.observe(el);

    let yaw = -0.5;
    let lift = 0, stamp = 0, fill = 0, grow = 0, orbit = 0;
    let raf = 0;
    const clock = new THREE.Clock();
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (!visible || document.hidden) return;
      const p = Math.min(1, Math.max(0, progress.current ?? 0));
      const ch = chapter.current ?? 0; // 0 hero, 1 quotation, 2 invoice, 3 payment, 4 reports, 5 apps
      const k = reduce ? 1 : 0.07;
      yaw = lerp(yaw, reduce ? -0.5 : -0.5 + p * Math.PI * 2, 0.08);
      table.rotation.y = yaw;
      const t = clock.getElapsedTime();

      // Quotation: the top sheet lifts and tilts off the stack, then settles back as the invoice.
      lift = lerp(lift, ch === 1 ? 1 : 0, k);
      topSheet.position.y = base[8]!.y + lift * 0.55 + (reduce ? 0 : Math.sin(t * 1.4) * 0.01 * lift);
      topSheet.rotation.x = -lift * 0.32;
      topSheet.position.z = lift * 0.2;
      sheets.forEach((s, i) => {
        if (i === 8) return;
        s.rotation.y = base[i]!.ry + lift * (i - 4) * 0.03;
      });
      // Invoice paid: the seal stamps in; coins fill up.
      stamp = lerp(stamp, ch >= 3 ? 1 : 0, reduce ? 1 : 0.12);
      seal.scale.setScalar(Math.max(0.0001, stamp < 0.98 ? stamp * (1.25 - 0.25 * stamp) : 1));
      fill = lerp(fill, ch >= 3 ? coins.length : ch >= 2 ? 3 : 0, reduce ? 1 : 0.06);
      coins.forEach((c, i) => {
        const on = i < fill;
        c.visible = on;
        const drop = Math.max(0, Math.min(1, fill - i));
        c.position.y = (c.userData.y as number) + (1 - drop) * 0.8;
      });
      // Reports: bars rise.
      grow = lerp(grow, ch >= 4 ? 1 : 0, reduce ? 1 : 0.06);
      bars.forEach((b, i) => {
        const h = Math.max(0.0001, (b.userData.h as number) * Math.min(1, Math.max(0, grow * 1.6 - i * 0.12)));
        b.scale.y = h;
        b.position.y = h / 2;
      });
      // Connected apps: nodes orbit the stack, linked to it.
      orbit = lerp(orbit, ch >= 5 ? 1 : 0, reduce ? 1 : 0.06);
      apps.scale.setScalar(Math.max(0.0001, orbit));
      lineMat.opacity = orbit * 0.8;
      nodes.forEach(({ n, line, phase }) => {
        const a = phase + (reduce ? 0 : t * 0.5);
        n.position.set(Math.cos(a) * 2.2, 1.05 + Math.sin(a * 2) * 0.18, Math.sin(a) * 2.2);
        const pos = line.geometry.attributes.position as THREE.BufferAttribute;
        pos.setXYZ(0, 0, 0.3, 0);
        pos.setXYZ(1, n.position.x, n.position.y, n.position.z);
        pos.needsUpdate = true;
      });

      const dist = (camera.userData.dist as number) ?? 9;
      camera.position.set(0, 2.4 + Math.sin(p * Math.PI) * 1.1, dist);
      camera.lookAt(0, 0.55, 0);
      renderer.render(scene, camera);
    };
    tick();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        for (const x of Array.isArray(mat) ? mat : mat ? [mat] : []) {
          (x as THREE.MeshStandardMaterial).map?.dispose();
          x.dispose();
        }
      });
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [progress, chapter]);

  if (failed) return <>{fallback}</>;
  return <div ref={host} className={className} style={{ position: "relative", overflow: "hidden" }} />;
}
