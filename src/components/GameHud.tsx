import React from 'react';
import { ArrowLeft, Heart, Music, Volume2, VolumeX } from 'lucide-react';
import { sound } from '../utils/sound';

interface GameHudProps {
  title: string;
  onBack: () => void;
  scoreLabel?: string;
  scoreValue: string | number;
  centerLabel?: string;
  centerValue?: string | number;
  hearts?: number;
  maxHearts?: number;
  sfxEnabled: boolean;
  bgmEnabled: boolean;
  onToggleSfx: () => void;
  onToggleBgm: () => void;
}

export const GameHud: React.FC<GameHudProps> = ({
  title,
  onBack,
  scoreLabel = '점수',
  scoreValue,
  centerLabel,
  centerValue,
  hearts,
  maxHearts = 5,
  sfxEnabled,
  bgmEnabled,
  onToggleSfx,
  onToggleBgm,
}) => {
  return (
    <header className="game-hud">
      <div className="hud-left">
        <button
          className="hud-btn"
          onClick={() => {
            sound.playClick();
            onBack();
          }}
          title="놀이터로 돌아가기"
        >
          <ArrowLeft size={22} />
          <span>나가기</span>
        </button>
        <div className="hud-pill hud-title">{title}</div>
        <div className="hud-pill hud-score">
          <span className="hud-pill-label">{scoreLabel}</span>
          <strong className="hud-pill-value">{scoreValue}</strong>
        </div>
      </div>

      {centerValue !== undefined && (
        <div className="hud-center">
          <div className="hud-pill hud-center-pill">
            {centerLabel && <span className="hud-pill-label">{centerLabel}</span>}
            <strong className="hud-pill-value">{centerValue}</strong>
          </div>
        </div>
      )}

      <div className="hud-right">
        {typeof hearts === 'number' && (
          <div className="hud-pill hud-hearts" aria-label={`생명 ${hearts}개`}>
            {Array.from({ length: maxHearts }).map((_, idx) => (
              <Heart
                key={idx}
                size={22}
                className={idx < hearts ? 'heart-full' : 'heart-empty'}
                fill={idx < hearts ? '#ef4444' : '#cbd5e1'}
                color={idx < hearts ? '#dc2626' : '#94a3b8'}
              />
            ))}
          </div>
        )}
        <button
          className={`hud-icon-btn ${bgmEnabled ? 'active' : ''}`}
          onClick={onToggleBgm}
          title="배경음악 켜기/끄기"
        >
          <Music size={20} />
        </button>
        <button
          className={`hud-icon-btn ${sfxEnabled ? 'active' : ''}`}
          onClick={onToggleSfx}
          title="효과음 켜기/끄기"
        >
          {sfxEnabled ? <Volume2 size={20} /> : <VolumeX size={20} />}
        </button>
      </div>
    </header>
  );
};
