// Animated 3D ceiling fan with smooth speed ramp, ventilation/exhaust rotation,
// and an optional integrated central LED dome light.
import * as THREE from 'three';
import { box, cyl, mat, at } from './kit.js';
import { lightColor } from './lights.js';

export class FanUnit {
  constructor(cfg, wallHeight = 2.6) {
    this.cfg = cfg;
    this.id = cfg.id;

    const mountY = cfg.y ?? (wallHeight - 0.18);
    this.group = new THREE.Group();
    this.group.position.set(cfg.pos[0], mountY, cfg.pos[1]);

    const body = new THREE.Group();
    const metal = mat('#d9dde6', { rough: 0.35, metal: 0.55 });
    const darkMetal = mat('#2a2f3a', { rough: 0.4, metal: 0.45 });
    const bladeMat = mat('#eceef2', { rough: 0.45 });

    // Canopy + downrod + motor housing
    body.add(
      at(cyl(0.08, 0.09, 0.04, metal), 0, 0.16, 0),
      at(cyl(0.016, 0.016, 0.22, darkMetal), 0, 0.04, 0),
      at(cyl(0.13, 0.14, 0.07, darkMetal), 0, -0.08, 0),
    );

    // Spinning rotor with 4 blades
    this.rotor = new THREE.Group();
    this.rotor.position.y = -0.085;
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      arm.rotation.y = (i * Math.PI) / 2;
      const blade = box(0.44, 0.012, 0.115, bladeMat, { r: 0.005 });
      blade.position.set(0.32, 0, 0);
      blade.rotation.x = 0.12; // subtle pitch
      const bracket = box(0.12, 0.016, 0.032, metal, { r: 0.004 });
      bracket.position.set(0.14, 0.008, 0);
      arm.add(bracket, blade);
      this.rotor.add(arm);
    }
    body.add(this.rotor);

    // Integrated light dome (if IR light enabled or smart bulbs attached)
    this.lampMat = new THREE.MeshStandardMaterial({
      color: '#e5e7ec',
      emissive: '#ffdca8',
      emissiveIntensity: 0,
      roughness: 0.3,
    });
    this.lamp = null;
    this.hasSmartLights = (cfg.lightIds?.length || 0) > 0;
    if (cfg.hasLight || this.hasSmartLights) {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.105, 18, 12, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55), this.lampMat);
      dome.position.y = -0.115;
      body.add(dome);
      // Only create an internal PointLight when not backed by real LightUnit smart bulbs.
      if (!this.hasSmartLights) {
        this.lamp = new THREE.PointLight('#ffe0b2', 0, 5.5, 2);
        this.lamp.position.y = -0.24;
        this.group.add(this.lamp);
      }
    }

    body.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.body = body;
    this.group.add(body);

    // Invisible picking hitbox
    this.hit = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.32, 12), new THREE.MeshBasicMaterial());
    this.hit.position.y = -0.08;
    this.hit.visible = false;
    this.hit.userData = { kind: 'fan', id: cfg.id };
    this.group.add(this.hit);

    this.omega = 0;       // current rad/s
    this.goalOmega = 0;   // target rad/s
    this.lightLevel = 0;
    this.goalLight = 0;
    this.lampColor = new THREE.Color('#ffdca8');
    this.goalLampColor = this.lampColor.clone();
    this.hover = 0;
    this.hoverGoal = 0;
  }

  anchor(out) {
    return out.set(0, 0.08, 0).applyMatrix4(this.group.matrixWorld);
  }

  apply(state, { instant = false } = {}, attachedLights = []) {
    const ratio = state.on ? (0.35 + 0.65 * (state.speed / Math.max(1, this.cfg.levels))) : 0;
    const dir = state.reverse ? -1 : 1;
    this.goalOmega = ratio * 11.5 * dir;

    if (this.hasSmartLights && attachedLights.length > 0) {
      const lit = attachedLights.filter((l) => l && l.on);
      if (lit.length > 0) {
        const tmp = new THREE.Color();
        let r = 0, g = 0, b = 0, sumB = 0;
        for (const ls of lit) {
          lightColor(ls, tmp);
          const br = ls.brightness ?? 1;
          r += tmp.r * br; g += tmp.g * br; b += tmp.b * br;
          sumB += br;
        }
        this.goalLampColor.setRGB(r / sumB, g / sumB, b / sumB);
        this.goalLight = Math.min(1, sumB / attachedLights.length);
      } else {
        this.goalLight = 0;
      }
    } else {
      this.goalLampColor.set('#ffdca8');
      this.goalLight = this.cfg.hasLight && state.lightOn ? 1 : 0;
    }

    if (instant) {
      this.omega = this.goalOmega;
      this.lightLevel = this.goalLight;
      this.lampColor.copy(this.goalLampColor);
      this.writeLight();
    }
  }

  writeLight() {
    this.lampMat.emissive.copy(this.lampColor);
    this.lampMat.emissiveIntensity = this.lightLevel * 2.2;
    if (this.lamp) {
      this.lamp.color.copy(this.lampColor);
      this.lamp.intensity = this.lightLevel * 2.1;
    }
  }

  update(dt) {
    this.omega += (this.goalOmega - this.omega) * (1 - Math.exp(-dt * 2.8));
    if (Math.abs(this.goalOmega - this.omega) < 0.01 && this.goalOmega === 0) this.omega = 0;
    this.rotor.rotation.y += this.omega * dt;

    this.lightLevel += (this.goalLight - this.lightLevel) * (1 - Math.exp(-dt * 8));
    if (Math.abs(this.goalLight - this.lightLevel) < 0.002) this.lightLevel = this.goalLight;
    this.lampColor.lerp(this.goalLampColor, 1 - Math.exp(-dt * 8));
    this.writeLight();

    this.hover += (this.hoverGoal - this.hover) * (1 - Math.exp(-dt * 14));
    this.body.scale.setScalar(1 + this.hover * 0.06);

    const spinning = Math.abs(this.omega) > 0.01 || Math.abs(this.goalOmega) > 0.01;
    return spinning
      || Math.abs(this.goalLight - this.lightLevel) > 0.002
      || Math.abs(this.hoverGoal - this.hover) > 0.004;
  }
}
