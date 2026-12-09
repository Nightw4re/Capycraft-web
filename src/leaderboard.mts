import { isRecord } from './objectPatch.mts';

export const leaderboardPath = '/api/leaderboard';
export const leaderboardCategories = ['achievements', 'quests'] as const;
export type LeaderboardCategory = typeof leaderboardCategories[number];
export type LeaderboardScore = { player: string; completed: number };
export const leaderboardSize = 3;

export function readLeaderboardScores(value: unknown): LeaderboardScore[] | undefined {
  if (!isRecord(value) || !Array.isArray(value.scores) || value.scores.length > leaderboardSize) return;
  const scores = [];
  for (const score of value.scores) {
    if (!isRecord(score) || typeof score.player !== 'string' || !/^[A-Za-z0-9_]{1,16}$/.test(score.player)
      || typeof score.completed !== 'number' || !Number.isSafeInteger(score.completed) || score.completed < 0) return;
    scores.push({ player: score.player, completed: score.completed });
  }
  return scores;
}
