import { blockScene } from './blockScene';
import { arrivalFrames, departureFrames, standing } from './nugwaAnimation';
import { cameraYaw, stageWidth, type Figure, type PortraitFrame, type TimedFrame } from './portraitScene';
import type { SkinPose } from './skinGeometry';

export type PortraitArrival = 'same' | 'next';

export function distinctPlayerNames(players: readonly string[]) {
  const distinct = new Map<string, string>();
  for (const player of players) {
    const key = player.toLowerCase();
    if (!distinct.has(key)) distinct.set(key, player);
  }
  return [...distinct.values()];
}

function withPlayer(frames: TimedFrame<Figure>[], player: string): TimedFrame<PortraitFrame>[] {
  return frames.map(({ frame, duration }) => ({ duration, frame: { actors: [{ ...frame, player }] } }));
}

const showcasePose: SkinPose = {
  ...standing,
  head: [[0, -31.45, -1.45], [0, -23.6, 0]],
  rightArm: [[-5.95, -23.6, 0], [-10, -19.35, -0.75], [-5.1, -14.8, 1.15]],
  leftArm: [[5.95, -23.6, 0], [10, -19.35, -0.75], [5.1, -14.8, 1.15]],
};

export function createShowcaseTurn(player: string): TimedFrame<PortraitFrame>[] {
  const steps = 180;
  const duration = 6_000 / steps;
  return withPlayer(Array.from({ length: steps }, (_, step) => ({
    duration,
    frame: {
      pose: showcasePose,
      x: stageWidth / 2,
      // Decreasing yaw turns the player's front toward screen left.
      yaw: cameraYaw - 2 * Math.PI * step / steps,
    },
  })), player);
}

function departureAndArrival(outgoing: string, incoming: string) {
  return [...withPlayer(departureFrames, outgoing), ...withPlayer(arrivalFrames, incoming)];
}

export function createPortraitTransition(outgoing: string, incoming: string, arrival: PortraitArrival, index: number) {
  return outgoing === incoming || (arrival === 'next' && index % 2 === 0)
    ? departureAndArrival(outgoing, incoming)
    : blockScene(outgoing, incoming);
}

export function createPortraitAnimation(players: readonly string[], arrival: PortraitArrival = 'same'): TimedFrame<PortraitFrame>[] {
  const cast = distinctPlayerNames(players);
  const [first] = cast;
  if (!first) return [];
  if (cast.length === 1) return departureAndArrival(first, first);

  const scenes = cast.flatMap((outgoing, index) => createPortraitTransition(outgoing, cast[(index + 1) % cast.length], arrival, index));
  return arrival === 'same' ? [...departureAndArrival(first, first), ...scenes] : scenes;
}
