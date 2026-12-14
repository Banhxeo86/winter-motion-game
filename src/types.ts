export type GameId = 'lobby' | 'ski' | 'snowball' | 'snowclear' | 'fish';

export type Difficulty = 'easy' | 'normal' | 'hard';

export interface GameResult {
  success: boolean;
  title: string;
  subtitle: string;
  score: number;
  timeSeconds?: number;
  stars: 1 | 2 | 3;
}

export type CameraStatus = 'idle' | 'ready' | 'denied' | 'unavailable';
