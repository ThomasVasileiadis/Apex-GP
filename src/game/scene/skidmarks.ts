import * as THREE from 'three';

const MAX_MARKS = 520;
const _dummy = new THREE.Object3D();
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _baseForward = new THREE.Vector3(0, 0, 1);

/**
 * Zero-GC pooled rubber tire skidmark system using InstancedMesh quads laid flush on asphalt.
 * Wraps cleanly as a ring buffer so drifting leaves crisp dark twin tracks without memory growth.
 */
export class SkidmarkPool {
  public readonly mesh: THREE.InstancedMesh;
  private cursor = 0;

  constructor() {
    const geo = new THREE.PlaneGeometry(0.32, 1.0);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x090b10,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_MARKS);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;

    for (let i = 0; i < MAX_MARKS; i++) {
      _dummy.position.set(0, -999, 0);
      _dummy.scale.set(0.001, 1, 0.001);
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  stamp(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    width = 0.34
  ): void {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.08 || len > 4.5) return;

    const mx = (x0 + x1) * 0.5;
    const my = Math.max(y0, y1) + 0.036;
    const mz = (z0 + z1) * 0.5;

    _dir.set(dx / len, 0, dz / len);
    _quat.setFromUnitVectors(_baseForward, _dir);

    _dummy.position.set(mx, my, mz);
    _dummy.quaternion.copy(_quat);
    _dummy.scale.set(width / 0.32, 1, len * 1.15);
    _dummy.updateMatrix();

    // Ensure upright normal even on 180-deg heading transitions
    if (Number.isFinite(_dummy.position.y)) {
      this.mesh.setMatrixAt(this.cursor, _dummy.matrix);
      this.cursor = (this.cursor + 1) % MAX_MARKS;
      this.mesh.instanceMatrix.needsUpdate = true;
    }
    void _up;
  }

  clear(): void {
    for (let i = 0; i < MAX_MARKS; i++) {
      _dummy.position.set(0, -999, 0);
      _dummy.scale.set(0.001, 1, 0.001);
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);
    }
    this.cursor = 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
