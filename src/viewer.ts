import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Chip, Part } from "./geometry";
import type { Params } from "./model";

export type Layer = "cover" | "plate" | "strips" | "body";
type Shown = Layer | "liquid"; // the liquid is only for show and is never downloaded
export type View = "Angle" | "Top" | "Front";

const look = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.45, ...o });
const MATERIALS: Record<Shown, THREE.Material> = {
  cover: look({ color: 0xddeeff, transparent: true, opacity: 0.22, depthWrite: false }),
  plate: look({ color: 0x5b9be6 }),
  strips: look({ color: 0xf06a2c }),
  body: look({ color: 0x8a8a99 }),
  liquid: look({ color: 0x0c3f8a, roughness: 0.2, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
};

export class Viewer {
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(28, 1, 1, 900);
  private readonly controls: OrbitControls;
  private readonly layers = {} as Record<Shown, THREE.Mesh>;
  private params: Params | null = null;
  private apart = 3;
  private view: View = "Angle";

  constructor(private readonly box: HTMLElement) {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setClearColor(0x1a1a24);
    box.prepend(this.renderer.domElement);
    // The chip lies flat with z up, the way it prints.
    this.camera.up.set(0, 0, 1);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 500;
    const sun = new THREE.DirectionalLight(0xffffff, 2.4), side = new THREE.DirectionalLight(0x9db8ff, 0.9);
    sun.position.set(-40, -50, 90);
    side.position.set(60, 40, 30);
    const grid = new THREE.GridHelper(300, 30, 0x3a3a4c, 0x2a2a38);
    grid.rotation.x = Math.PI / 2;
    grid.position.z = -0.05;
    this.scene.add(sun, side, new THREE.HemisphereLight(0xffffff, 0x555566, 1.3), grid);
    for (const id of Object.keys(MATERIALS) as Shown[]) {
      this.layers[id] = new THREE.Mesh(new THREE.BufferGeometry(), MATERIALS[id]);
      this.scene.add(this.layers[id]);
    }
    this.layers.cover.renderOrder = 1;
    new ResizeObserver(() => this.resize()).observe(box);
    const loop = () => { requestAnimationFrame(loop); this.controls.update(); this.renderer.render(this.scene, this.camera); this.drawScale(); };
    loop();
  }

  show(chip: Chip, params: Params) {
    const first = !this.params, moved = this.params && (this.params.width !== params.width || this.params.length !== params.length);
    this.params = params;
    const set = (id: Shown, part: Part) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(part.positions, 3));
      g.setIndex(new THREE.BufferAttribute(part.indices, 1));
      this.layers[id].geometry.dispose();
      this.layers[id].geometry = g;
    };
    for (const id of Object.keys(MATERIALS) as Shown[]) set(id, chip[id]);
    this.stack();
    if (first || moved) this.look(this.view);
  }

  private stack() {
    if (!this.params) return;
    this.layers.plate.position.z = this.layers.liquid.position.z = this.params.heater + this.apart;
    this.layers.cover.position.z = this.params.heater + this.params.height + this.apart * 2;
  }

  setApart(v: number) { this.apart = v; this.stack(); }
  toggle(id: Layer) { const m = this.layers[id]; m.visible = !m.visible; if (id === "plate") this.layers.liquid.visible = m.visible; return m.visible; }

  look(view: View) {
    if (!this.params) return;
    this.view = view;
    const { width, length } = this.params;
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)), wide = this.camera.aspect;
    const target = new THREE.Vector3(0, 0, 3);
    // Lie the chip along whichever way the window is longer.
    const along = wide > 1;
    if (view === "Top") {
      const across = along ? length : width, tall = along ? width : length;
      const d = (Math.max(across / wide, tall) / 2 / tan) * 1.3;
      this.camera.position.set(along ? 0.01 : 0, along ? 0 : -0.01, d);
    } else if (view === "Front") {
      this.camera.position.set(0, -(width / wide / 2 / tan) * 1.5 - length / 2, 4);
    } else {
      const d = (Math.max(length / Math.min(wide, 1.7), width) / 2 / tan) * (along ? 1.25 : 0.85);
      this.camera.position.set(d * (along ? 0.66 : 0.42), -d * (along ? 0.4 : 0.62), d * 0.62);
    }
    this.controls.target.copy(target);
    this.controls.update();
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.box;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.look(this.view);
  }

  private drawScale() {
    const { target } = this.controls;
    const px = (10 * this.box.clientHeight) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.camera.position.distanceTo(target));
    document.querySelector<HTMLElement>("#scale i")!.style.width = `${Math.min(px, 240)}px`;
    document.querySelector<HTMLElement>("#scale")!.hidden = px > 240;
  }

  picture() { return new Promise<Blob>((done) => this.renderer.domElement.toBlob((b) => done(b!))); }
}
