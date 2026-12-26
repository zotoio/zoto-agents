/**
 * The grey look: flat colours and boxes only. Colour carries meaning, nothing else does.
 * Keep this file when the finished look arrives and serve it at `?grey`, so a rule problem can
 * always be told apart from an art problem.
 */
import * as THREE from "three";
import { SETTINGS as S } from "./settings.ts";
import type { Sim } from "./sim.ts";

export const ROLE = {
  floor: 0x6b7280,
  edge: 0x374151,
  player: 0xf8fafc,
  danger: 0xdc2626,
  reward: 0xfacc15,
  sky: 0x9ca3af,
};

const flat = (color: number) => new THREE.MeshLambertMaterial({ color });

export interface Look {
  root: THREE.Group;
  update(sim: Sim): void;
}

export function createGreyLook(sim: Sim): Look {
  const root = new THREE.Group();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const place = new THREE.Matrix4();

  const floor = new THREE.Mesh(box, flat(ROLE.floor));
  floor.scale.set(S.halfWidth * 2, 0.2, S.trackLength + 60);
  floor.position.set(0, -0.1, -S.trackLength / 2);
  root.add(floor);

  const edgeMaterial = flat(ROLE.edge);
  for (const side of [-1, 1]) {
    const edge = new THREE.Mesh(box, edgeMaterial);
    edge.scale.set(0.3, 0.6, S.trackLength + 60);
    edge.position.set(side * (S.halfWidth + 0.15), 0.3, -S.trackLength / 2);
    root.add(edge);
  }

  const blocks = new THREE.InstancedMesh(box, flat(ROLE.danger), sim.blocks.length);
  sim.blocks.forEach((b, i) => {
    place.makeScale(b.halfWidth * 2, 1.2, 0.8).setPosition(b.x, 0.6, -b.z);
    blocks.setMatrixAt(i, place);
  });
  root.add(blocks);

  const rewards = new THREE.InstancedMesh(box, flat(ROLE.reward), sim.rewards.length);
  rewards.frustumCulled = false;
  blocks.frustumCulled = false;
  root.add(rewards);

  const player = new THREE.Mesh(new THREE.CapsuleGeometry(S.playerRadius, 1.8 - S.playerRadius * 2, 4, 10), flat(ROLE.player));
  root.add(player);

  return {
    root,
    update(now) {
      player.position.set(now.x, 0.9, -now.z);
      player.visible = now.over !== "" || now.safe <= 0 || Math.floor(now.safe * 12) % 2 === 0;
      now.rewards.forEach((r, i) => {
        const size = r.taken ? 0 : 0.6;
        place.makeScale(size, size, size).setPosition(r.x, 0.6, -r.z);
        rewards.setMatrixAt(i, place);
      });
      rewards.instanceMatrix.needsUpdate = true;
    },
  };
}
