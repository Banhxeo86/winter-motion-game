import React from 'react';
import { Home, RotateCcw, Star } from 'lucide-react';
import { GameResult } from '../types';
import { sound } from '../utils/sound';

interface ResultModalProps {
  result: GameResult;
  onRetry: () => void;
  onHome: () => void;
}

export const ResultModal: React.FC<ResultModalProps> = ({ result, onRetry, onHome }) => {
  return (
    <div className="result-overlay">
      <div className="result-card">
        <div className="result-stars">
          {[1, 2, 3].map((s) => (
            <Star
              key={s}
              size={46}
              className={s <= result.stars ? 'star-active' : 'star-inactive'}
              fill={s <= result.stars ? '#facc15' : '#e2e8f0'}
              color={s <= result.stars ? '#eab308' : '#cbd5e1'}
            />
          ))}
        </div>

        <h2 className="result-title">{result.title}</h2>
        <p className="result-subtitle">{result.subtitle}</p>

        <div className="result-stats">
          <div className="result-stat">
            <span>획득 점수</span>
            <strong>{result.score}점</strong>
          </div>
          {typeof result.timeSeconds === 'number' && (
            <div className="result-stat">
              <span>걸린 시간</span>
              <strong>{result.timeSeconds}초</strong>
            </div>
          )}
        </div>

        <div className="result-actions">
          <button
            className="result-btn retry"
            onClick={() => {
              sound.playClick();
              onRetry();
            }}
          >
            <RotateCcw size={22} />
            <span>다시 하기</span>
          </button>
          <button
            className="result-btn home"
            onClick={() => {
              sound.playClick();
              onHome();
            }}
          >
            <Home size={22} />
            <span>놀이터로</span>
          </button>
        </div>
      </div>
    </div>
  );
};
