import * as THREE from 'three';

// Approximation of the Expo Precision Point eraser (11.5 x 6 cm pad), tip towards +Z, pad bottom at y = 0.
function outline(scale: number) {
  const x = 0.03 * scale;
  const z = 0.0575 * scale;
  const s = new THREE.Shape();
  s.moveTo(0, z);
  s.bezierCurveTo(x * 0.65, z * 0.72, x * 1.05, z * 0.15, x, -z * 0.35);
  s.bezierCurveTo(x * 0.95, -z * 0.85, x * 0.55, -z * 1.05, 0, -z * 0.92);
  s.bezierCurveTo(-x * 0.55, -z * 1.05, -x * 0.95, -z * 0.85, -x, -z * 0.35);
  s.bezierCurveTo(-x * 1.05, z * 0.15, -x * 0.65, z * 0.72, 0, z);
  return s;
}

function slab(scale: number, height: number, y: number, color: number, bevel = 0) {
  const geometry = new THREE.ExtrudeGeometry(outline(scale), {
    depth: height,
    curveSegments: 32,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 5,
  });
  geometry.rotateX(Math.PI / 2);
  geometry.translate(0, y + height, 0);
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.55 }));
}

export function makeEraser() {
  const eraser = new THREE.Group();
  eraser.name = 'eraser';
  for (let i = 0; i < 5; i++) eraser.add(slab(i % 2 ? 0.97 : 1, 0.0032, i * 0.0032, i % 2 ? 0x8d929b : 0xc9ccd2));
  eraser.add(slab(0.9, 0.012, 0.018, 0x1d3f96, 0.004));
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x1d3f96, roughness: 0.4 }),
  );
  dome.scale.set(0.024, 0.026, 0.036);
  dome.position.set(0, 0.032, -0.014);
  eraser.add(dome);
  for (const side of [-1, 1]) {
    const grip = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), new THREE.MeshStandardMaterial({ color: 0x6b7079, roughness: 0.8 }));
    grip.scale.set(0.006, 0.011, 0.028);
    grip.position.set(side * 0.0215, 0.038, -0.008);
    eraser.add(grip);
  }
  return eraser;
}

// Pitches the right gripper down about its wrist, as in a wiping run, and seats the eraser between the fingertips.
export function holdEraser(model: THREE.Object3D) {
  const gripper = model.getObjectByName('gripper_right');
  if (!gripper) return;
  const wrist = new THREE.Vector3(-0.385, 0.97, 0.41);
  const pitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0.85, 0, -0.52).normalize(), THREE.MathUtils.degToRad(55));
  gripper.position.copy(wrist).sub(wrist.clone().applyQuaternion(pitch));
  gripper.quaternion.copy(pitch);
  const tips = new THREE.Vector3(-0.327, 0.95, 0.525).sub(wrist).applyQuaternion(pitch).add(wrist);
  const eraser = makeEraser();
  eraser.position.set(tips.x, tips.y - 0.036, tips.z);
  eraser.rotation.y = Math.atan2(0.52, 0.85);
  model.add(eraser);
  gripper.attach(eraser);
}
