// Compact 3D Universal IR/RF Blaster puck that pulses softly when transmitting a command.
import * as THREE from 'three';
import { cyl, mat, at } from './kit.js';

export class RemoteUnit {
  constructor(cfg) {
    this.cfg = cfg;
    this.id = cfg.id;

    this.group = new THREE.Group();
    this.group.position.set(cfg.pos[0], cfg.y ?? 0.85, cfg.pos[1]);

    const body = new THREE.Group();
    const shell = mat('#1d222e', { rough: 0.25, metal: 0.35 });
    const cap = mat('#121620', { rough: 0.15, metal: 0.5 });

    this.ringMat = new THREE.MeshStandardMaterial({
      color: '#46b8ff',
      emissive: '#35a7ff',
      emissiveIntensity: 0.2,
      roughness: 0.2,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.009, 10, 28), this.ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.048;

    body.add(
      at(cyl(0.115, 0.125, 0.048, shell), 0, 0.024, 0),
      at(cyl(0.095, 0.108, 0.016, cap), 0, 0.052, 0),
      ring,
    );
    body.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.body = body;
    this.group.add(body);

    this.hit = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.22, 12), new THREE.MeshBasicMaterial());
    this.hit.position.y = 0.08;
    this.hit.visible = false;
    this.hit.userData = { kind: 'remote', id: cfg.id };
    this.group.add(this.hit);

    this.on = false;
    this.pulse = 0;
    this.lastPressed = 0;
    this.hover = 0;
    this.hoverGoal = 0;
  }

  anchor(out) {
    return out.set(0, 0.16, 0).applyMatrix4(this.group.matrixWorld);
  }

  apply(state, { instant = false } = {}) {
    this.on = Boolean(state.on);
    if (!instant && state.lastPressed && state.lastPressed !== this.lastPressed) {
      this.pulse = 1;
    }
    this.lastPressed = state.lastPressed || 0;
    if (instant) this.write();
  }

  write() {
    const base = this.on ? 0.95 : 0.18;
    this.ringMat.emissiveIntensity = base + this.pulse * 3.2;
  }

  update(dt) {
    this.pulse = Math.max(0, this.pulse - dt * 2.4);
    this.hover += (this.hoverGoal - this.hover) * (1 - Math.exp(-dt * 14));
    this.body.scale.setScalar(1 + this.hover * 0.12 + this.pulse * 0.08);
    this.write();
    return this.pulse > 0.005 || Math.abs(this.hoverGoal - this.hover) > 0.004;
  }
}
