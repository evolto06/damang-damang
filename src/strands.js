import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const direction = new THREE.Vector3();
const rotation = new THREE.Quaternion();
const position = new THREE.Vector3();
const scale = new THREE.Vector3();
const matrix = new THREE.Matrix4();

// Draws any number of threads as lit, depth-tested cylinders in one call. Callers
// rebuild the threads each frame between begin() and end().
export function createStrandBatch(parent, capacity) {
  const geometry = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true);
  const material = new THREE.MeshStandardMaterial({
    color: '#e9e2cf',
    emissive: '#8a8674',
    emissiveIntensity: 0.32,
    roughness: 0.35,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.count = 0;
  parent.add(mesh);
  let count = 0,
    thinnest = 0;
  function segment(a, b, radius) {
    if (count >= capacity || radius <= 0) return;
    direction.subVectors(b, a);
    const length = direction.length();
    if (length < 1e-6) return;
    rotation.setFromUnitVectors(UP, direction.divideScalar(length));
    position.addVectors(a, b).multiplyScalar(0.5);
    const width = Math.max(radius, thinnest);
    matrix.compose(position, rotation, scale.set(width, length, width));
    mesh.setMatrixAt(count++, matrix);
  }
  return {
    mesh,
    // Threads never get thinner than the given width, so they do not shimmer.
    begin(minimum = 0) {
      count = 0;
      thinnest = minimum;
    },
    segment,
    polyline(points, radius, closed = false) {
      for (let i = 1; i < points.length; i++) segment(points[i - 1], points[i], radius);
      if (closed) segment(points.at(-1), points[0], radius);
    },
    end() {
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

function resample(points, count) {
  return new THREE.CatmullRomCurve3(points.map((point) => point.clone())).getSpacedPoints(count);
}
// Loose silk: short Verlet ropes that hang from a twig or drift to the floor.
export function createLooseSilk({ capacity = 40, floor }) {
  const ropes = [];
  let debt = 0;
  return {
    clear: () => (ropes.length = 0),
    add(points, { pinned = false, life = 7, radius = 0.0034, push = [0, 0] } = {}) {
      if (points.length < 2) return;
      if (ropes.length >= capacity) ropes.shift();
      // Even spacing lets coarse and fine threads crumple the same way.
      points = resample(points, 15);
      ropes.push({
        points,
        previous: points.map((point) => {
          const last = point.clone();
          last.x -= push[0] * (0.6 + Math.random() * 0.8);
          last.y -= push[1] * (0.6 + Math.random() * 0.8);
          return last;
        }),
        rest: points.slice(1).map((point, i) => point.distanceTo(points[i]) * 0.8),
        pinned,
        life,
        age: 0,
        radius,
        phase: Math.random() * 9,
      });
    },
    update(delta, time) {
      // Fixed steps, so silk falls alike at 30 and 165 frames a second.
      debt = Math.min(debt + delta, 0.05);
      const steps = Math.floor(debt * 60);
      debt -= steps / 60;
      const step = 1 / 60;
      for (let r = ropes.length - 1; r >= 0; r--) {
        const rope = ropes[r];
        rope.age += delta;
        if (rope.age >= rope.life) {
          ropes.splice(r, 1);
          continue;
        }
        const { points, previous, rest, pinned } = rope;
        for (let n = 0; n < steps; n++) {
          for (let i = pinned ? 1 : 0; i < points.length; i++) {
            const point = points[i],
              { x, y, z } = point;
            const wind = Math.sin(time * 1.3 + rope.phase + i * 0.4) * 0.35;
            point.x += (x - previous[i].x) * 0.96 + wind * step * step;
            point.y += (y - previous[i].y) * 0.96 - 7 * step * step;
            point.z += (z - previous[i].z) * 0.94;
            previous[i].set(x, y, z);
            if (point.y < floor) point.y = previous[i].y = floor;
          }
          for (let pass = 0; pass < 3; pass++)
            for (let i = 1; i < points.length; i++) {
              const a = points[i - 1],
                b = points[i];
              direction.subVectors(b, a);
              const length = direction.length() || 1e-6;
              direction.multiplyScalar((length - rest[i - 1]) / length);
              if (pinned && i === 1) b.sub(direction);
              else {
                a.addScaledVector(direction, 0.5);
                b.addScaledVector(direction, -0.5);
              }
            }
        }
      }
    },
    draw(batch) {
      for (const rope of ropes) {
        const fade = Math.min(1, (rope.life - rope.age) / 1.5);
        batch.polyline(new THREE.CatmullRomCurve3(rope.points).getPoints(34), rope.radius * fade);
      }
    },
  };
}
