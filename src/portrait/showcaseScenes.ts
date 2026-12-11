import { blendPose, mix, standing } from './nugwaAnimation';
import { nugwaPose } from './nugwaPose';
import { cameraYaw, stageHeight, stageWidth, groundY, type Actor, type PortraitFrame, type PortraitNameplate, type SceneProp, type TimedFrame } from './portraitScene';
import type { Point, SkinPose } from './skinGeometry';
import timing from '../../portrait-formation.json';

const center = stageWidth / 2;
const tau = 2 * Math.PI;
const ease = (t: number) => {
  const clamped = Math.max(0, Math.min(1, t));
  return clamped * clamped * (3 - 2 * clamped);
};

const confident: SkinPose = {
  ...standing,
  head: [[0, -31.45, -1.45], [0, -23.6, 0]],
  rightArm: [[-5.95, -23.6, 0], [-10, -19.35, -0.75], [-5.1, -14.8, 1.15]],
  leftArm: [[5.95, -23.6, 0], [10, -19.35, -0.75], [5.1, -14.8, 1.15]],
};

const landingPose: SkinPose = {
  head: [[0.35, -20.2, 8.8], [0.2, -12.8, 6.3]],
  headYaw: -0.12,
  torso: [[0.2, -12.8, 6.3], [0, -6.1, -0.8]],
  rightArm: [[-5.7, -12.8, 6.3], [-10.2, -13.6, 2.7], [-14.5, -12.6, -0.4]],
  leftArm: [[5.9, -12.8, 6.3], [5.7, -6.6, 6], [3.8, -0.35, 6.7]],
  rightLeg: [[-2.1, -6.1, -0.8], [-3.1, -6.8, 4.9], [-3.5, -0.2, 5.6]],
  leftLeg: [[2.1, -6.1, -0.8], [3.3, -1.8, -4.1], [4.1, -0.4, -9.6]],
};

const figure = (player: string, pose: SkinPose, props: Partial<Omit<Actor, 'player' | 'pose'>> = {}): Actor =>
  ({ player, pose, x: center, yaw: cameraYaw, ...props });
const idle = (pose: SkinPose, time: number, phase = 0): SkinPose =>
  ({ ...pose, headYaw: pose.headYaw + 0.18 * Math.sin(tau * time + phase) });

type Scene = {
  duration: number | { moving(castSize: number): number; hold: number };
  capacity: number;
  frameInterval?: number;
  frame(cast: readonly string[], progress: number, elapsed: number): PortraitFrame;
};

const turn: Scene = {
  duration: 5400,
  capacity: 1,
  frame: ([player], time) => ({ actors: [figure(player, idle(confident, time), { yaw: cameraYaw - tau * time })] }),
};

const arrivalSpacing = Math.max(1, timing.arrivalSpacingMs);
const groundContact = 320;
const impactDuration = 175;
const handContact = groundContact + impactDuration;
const recoveryStart = 1400;
const recoveryDuration = 850;
const landingYaw = cameraYaw - 0.55;
const formation: Scene = {
  duration: {
    moving: castSize => (castSize - 1) * arrivalSpacing + recoveryStart + recoveryDuration,
    hold: Math.max(1, timing.finalHoldMs),
  },
  capacity: 9,
  frameInterval: 1000 / 45,
  frame: (cast, _progress, elapsed) => {
    // Keep a center slot and two equally long wings, even when the last slot is empty.
    const ranks = Math.floor(cast.length / 2);
    const spacing = cast.length > 3 ? Math.min(50, 128 / ranks) : 64;
    const perspectiveStep = 0.24;
    const latestImpact = Math.min(cast.length - 1, Math.floor((elapsed - handContact) / arrivalSpacing));
    const sinceImpact = elapsed - handContact - latestImpact * arrivalSpacing;
    const impactRank = Math.ceil(latestImpact / 2);
    const shake = latestImpact >= 0
      ? Math.max(0, 1 - sinceImpact / 180) ** 2 / (1 + impactRank * 0.65)
      : 0;
    const phase = tau * sinceImpact / 95;
    const shakeX = 2.5 * shake * Math.sin(phase);
    const shakeY = 3.5 * shake * Math.cos(phase);
    const nameplates: PortraitNameplate[] = [];
    const actors = cast.flatMap((player, index) => {
      const localTime = elapsed - index * arrivalSpacing;
      if (localTime < 0) return [];
      const rank = Math.ceil(index / 2);
      const side = index % 2 ? -1 : 1;
      const perspective = 1 / (1 + rank * perspectiveStep);
      const projectedRank = rank * perspective * (1 + ranks * perspectiveStep);
      const x = center + projectedRank * side * spacing;
      const y = -projectedRank * 20;
      if (localTime >= groundContact) nameplates.push({ player, x, y: groundY + y + 3 });
      const descent = Math.min(1, localTime / groundContact);
      const impact = ease((localTime - groundContact) / impactDuration);
      const recovery = ease((localTime - recoveryStart) / recoveryDuration);
      const pose = blendPose(confident, landingPose, impact * (1 - recovery));
      return [figure(player, pose, {
        x: x + shakeX,
        y: y + mix(-stageHeight, 0, descent ** 2) + shakeY,
        yaw: mix(landingYaw, cameraYaw, recovery),
        scale: cast.length === 1 ? 1 : 0.94 * perspective,
        depth: -rank * 32,
      })];
    });
    return { actors, nameplates };
  },
};

// Kept for further development outside the active showcase rotation.
export const hotSpring: Scene = {
  duration: 6200,
  capacity: 3,
  frame: (cast, time) => {
    const prop = (x: number, y: number, depth: number, size: Point, material: number, yaw = cameraYaw): SceneProp =>
      ({ x: center + x, y, depth, size, material, yaw });
    const ripple = Math.sin(tau * time);
    const bob = 1.5 * Math.sin(tau * time + 0.45);
    const props = [
      prop(0, 7, -14, [32, 4, 17], 0, cameraYaw - 0.16),
      prop(0, -10 + ripple * 0.5, 6, [29, 0.65, 14], 1, cameraYaw - 0.16),
      prop(0, 7, 45, [31, 3.5, 2], 0, cameraYaw - 0.16),
      prop(-55, -34 + bob, 33, [8, 4.5, 6], 3, 0.18),
      prop(-40, -44 + bob, 36, [4.1, 4.7, 4.6], 3, 0.18),
      prop(-34, -42 + bob, 45, [2.4, 2.4, 2.4], 2, 0.18),
      prop(-45, -62 + bob, 36, [1.1, 1.5, 1.2], 2, 0.18),
      prop(-36, -62 + bob, 36, [1.1, 1.5, 1.2], 2, 0.18),
      prop(-37, -56 + bob, 48, [0.65, 0.7, 0.6], 6, 0.18),
    ];
    for (const [index, x] of [-14, 25, 49].entries()) {
      const float = Math.sin(tau * time + index * 2) * 2;
      props.push(prop(x + float, -23 + float, 45 + index, [2.1, 1.8, 2.1], 4, time),
        prop(x + float, -31 + float, 45 + index, [1.4, 0.5, 0.9], 5, time));
    }
    return {
      actors: cast.map((player, index) => figure(player, idle(nugwaPose, time, index), {
        x: center + [9, 47, -22][index], y: -28 - index * 4 + ripple, depth: index === 0 ? 14 : 8,
        yaw: cameraYaw + [0.18, -0.45, 0.5][index], scale: index ? 0.63 : 0.73,
      })),
      props,
    };
  },
};

const scenes = [turn, formation];
export const showcaseSceneCount = scenes.length;
export const showcaseFormationIndex = scenes.indexOf(formation);

function firstPlayerInCycle(count: number, cycle: number) {
  const stride = Math.min(count, formation.capacity);
  let divisor = count;
  for (let remainder = stride; remainder;) {
    [divisor, remainder] = [remainder, divisor % remainder];
  }
  // When stepping by a whole cast would revisit a leader, start in the next unused position.
  const turn = cycle % count;
  return (turn * stride + Math.floor(turn / (count / divisor))) % count;
}

export function showcaseScene(players: readonly string[], index: number, frameInterval: number, still = false) {
  const scene = scenes[index % scenes.length];
  const first = players.length ? firstPlayerInCycle(players.length, Math.floor(index / scenes.length)) : 0;
  const castSize = Math.min(scene.capacity, players.length);
  const cast = Array.from({ length: castSize },
    (_, slot) => players[(first + slot) % players.length]);
  return {
    cast,
    frames(): TimedFrame<PortraitFrame>[] {
      if (!cast.length) return [];
      const timing = scene.duration;
      const moving = typeof timing === 'number' ? timing : timing.moving(cast.length);
      const hold = typeof timing === 'number' ? 0 : timing.hold;
      const frameAt = (elapsed: number) => ({
        ...scene.frame(cast, elapsed / moving, elapsed), spotlight: cast[0],
      });
      if (still) return [{ duration: moving + hold, frame: frameAt(hold ? moving : 0) }];

      const steps = Math.ceil(moving / Math.min(frameInterval, scene.frameInterval ?? frameInterval));
      const interval = moving / steps;
      const frames = Array.from({ length: steps }, (_, step) => ({
        duration: interval, frame: frameAt(step * interval),
      }));
      if (hold) frames.push({ duration: hold, frame: frameAt(moving) });
      return frames;
    },
  };
}
