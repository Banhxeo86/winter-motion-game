import React, { useEffect, useRef } from 'react';
import {
  Camera,
  CameraOff,
  FlipHorizontal2,
  FlipVertical2,
  Maximize2,
  Music,
  Play,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CameraStatus, Difficulty, GameId } from '../types';
import { PoseStatus } from '../utils/motionEngine';
import { sound } from '../utils/sound';

interface LobbyProps {
  onSelectGame: (id: GameId) => void;
  difficulty: Difficulty;
  onChangeDifficulty: (d: Difficulty) => void;
  playerCount: number;
  onChangePlayerCount: (n: number) => void;
  cameraStatus: CameraStatus;
  poseStatus: PoseStatus;
  onRequestCamera: () => void;
  stream: MediaStream | null;
  sfxEnabled: boolean;
  bgmEnabled: boolean;
  onToggleSfx: () => void;
  onToggleBgm: () => void;
  sensitivity: number;
  onChangeSensitivity: (val: number) => void;
  mirrorX: boolean;
  flipY: boolean;
  onToggleMirrorX: () => void;
  onToggleFlipY: () => void;
}

const GAMES: {
  id: Exclude<GameId, 'lobby'>;
  num: number;
  title: string;
  emoji: string;
  desc: string;
  motionTip: string;
  gradient: string;
  accent: string;
}[] = [
  {
    id: 'ski',
    num: 1,
    title: '스키 게임',
    emoji: '⛷️',
    desc: '장애물을 피하고 점프와 엎드리기로 결승점까지 가요!',
    motionTip: '좌우 이동 · 점프 · 엎드리기',
    gradient: 'linear-gradient(160deg, #e0f2fe 0%, #bae6fd 100%)',
    accent: '#0284c7',
  },
  {
    id: 'snowball',
    num: 2,
    title: '눈싸움 과녁',
    emoji: '🎯',
    desc: '장난꾸러기 과녁을 맞추고 보너스 방울을 터뜨려요!',
    motionTip: '손 흔들기 · 터치로 명중!',
    gradient: 'linear-gradient(160deg, #ede9fe 0%, #ddd6fe 100%)',
    accent: '#7c3aed',
  },
  {
    id: 'snowclear',
    num: 3,
    title: '제설 대작전',
    emoji: '🧹',
    desc: '몸을 신나게 움직여 화면에 쌓인 눈을 모두 치워보세요!',
    motionTip: '1인 도전 & 2인 대결 지원',
    gradient: 'linear-gradient(160deg, #dcfce7 0%, #bbf7d0 100%)',
    accent: '#16a34a',
  },
  {
    id: 'fish',
    num: 4,
    title: '물고기 받기',
    emoji: '🐟',
    desc: '하늘에서 떨어지는 물고기를 바구니로 받아보세요!',
    motionTip: '좌우로 몸을 움직여 받기',
    gradient: 'linear-gradient(160deg, #fef3c7 0%, #fde68a 100%)',
    accent: '#d97706',
  },
];

export const Lobby: React.FC<LobbyProps> = ({
  onSelectGame,
  difficulty,
  onChangeDifficulty,
  playerCount,
  onChangePlayerCount,
  cameraStatus,
  poseStatus,
  onRequestCamera,
  stream,
  sfxEnabled,
  bgmEnabled,
  onToggleSfx,
  onToggleBgm,
  sensitivity,
  onChangeSensitivity,
  mirrorX,
  flipY,
  onToggleMirrorX,
  onToggleFlipY,
}) => {
  const previewRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (previewRef.current && stream) {
      previewRef.current.srcObject = stream;
      previewRef.current.play().catch(() => {});
    }
  }, [stream]);

  const toggleFullscreen = () => {
    sound.playClick();
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  return (
    <div className="lobby-root">
      {/* Decorative snow */}
      <div className="snowflakes" aria-hidden="true">
        {Array.from({ length: 24 }).map((_, i) => (
          <span
            key={i}
            className="snowflake"
            style={{
              left: `${(i * 4.3) % 100}%`,
              animationDelay: `${(i * 0.45) % 6}s`,
              animationDuration: `${6 + (i % 5) * 1.4}s`,
              fontSize: `${12 + (i % 4) * 5}px`,
            }}
          >
            ❄
          </span>
        ))}
      </div>

      {/* Snowy hill backdrop */}
      <div className="lobby-hills" aria-hidden="true">
        <div className="hill hill-back" />
        <div className="hill hill-front" />
      </div>

      <header className="lobby-header">
        <div className="lobby-title-badge">
          <span className="title-deco">⛄</span>
          <h1>겨울 신체 놀이터</h1>
          <span className="title-deco">❄️</span>
        </div>
        <p className="lobby-subtitle">
          카메라 앞에서 몸을 움직여서 신나는 겨울 놀이를 해보세요!
        </p>
      </header>

      <main className="lobby-cards">
        {GAMES.map((g) => (
          <button
            key={g.id}
            className="game-card"
            style={{ background: g.gradient }}
            onClick={() => {
              sound.playClick();
              onSelectGame(g.id);
            }}
          >
            <div className="game-card-num" style={{ backgroundColor: g.accent }}>
              {g.num}
            </div>
            <div className="game-card-emoji">{g.emoji}</div>
            <h2 className="game-card-title">{g.title}</h2>
            <p className="game-card-desc">{g.desc}</p>
            <div className="game-card-tip" style={{ color: g.accent }}>
              {g.motionTip}
            </div>
            <div className="game-card-play" style={{ backgroundColor: g.accent }}>
              <Play size={18} fill="currentColor" />
              <span>놀이 시작</span>
            </div>
          </button>
        ))}
      </main>

      <footer className="lobby-footer">
        {/* Camera status / preview */}
        <div className="footer-group camera-group">
          {cameraStatus === 'ready' && stream ? (
            <div className="lobby-cam-preview">
              <video
                ref={previewRef}
                muted
                playsInline
                style={{ transform: `scale(${mirrorX ? -1 : 1}, ${flipY ? -1 : 1})` }}
              />
              <span className="cam-status-ok">
                <Camera size={16} />{' '}
                {poseStatus === 'ready'
                  ? 'AI 정밀 인식 활성'
                  : poseStatus === 'loading'
                    ? 'AI 인식 준비 중...'
                    : '웹캠 모션 활성'}
              </span>
            </div>
          ) : (
            <button className="footer-btn cam-btn" onClick={onRequestCamera}>
              <CameraOff size={18} />
              <span>
                {cameraStatus === 'denied'
                  ? '카메라 권한 허용하기 (자동 연결 대기 중)'
                  : cameraStatus === 'unavailable'
                    ? '카메라를 찾을 수 없음 (HTTPS/localhost 필요)'
                    : '카메라 자동 연결 중...'}
              </span>
            </button>
          )}
        </div>

        {/* Player Count (1~4인 영역 분할) */}
        <div className="footer-group difficulty-group">
          <span className="footer-label">인원</span>
          {[1, 2, 3, 4].map((n) => (
            <button
              key={n}
              className={`diff-btn ${playerCount === n ? 'active' : ''}`}
              onClick={() => {
                sound.playClick();
                onChangePlayerCount(n);
              }}
            >
              {n}인
            </button>
          ))}
        </div>

        {/* Difficulty */}
        <div className="footer-group difficulty-group">
          <span className="footer-label">난이도</span>
          {(['easy', 'normal', 'hard'] as Difficulty[]).map((d) => (
            <button
              key={d}
              className={`diff-btn ${difficulty === d ? 'active' : ''}`}
              onClick={() => {
                sound.playClick();
                onChangeDifficulty(d);
              }}
            >
              {d === 'easy' ? '쉬움' : d === 'normal' ? '보통' : '어려움'}
            </button>
          ))}
        </div>

        {/* Sensitivity + Audio + Fullscreen */}
        <div className="footer-group controls-group">
          <label className="sensitivity-control" title="모션 감도 (높을수록 작은 움직임도 감지)">
            <SlidersHorizontal size={16} />
            <span>감도</span>
            <input
              type="range"
              min={15}
              max={45}
              value={60 - sensitivity}
              onChange={(e) => onChangeSensitivity(60 - Number(e.target.value))}
            />
          </label>

          <button
            className={`footer-icon-btn ${mirrorX ? 'active' : ''}`}
            onClick={onToggleMirrorX}
            title="카메라 좌우 반전"
          >
            <FlipHorizontal2 size={18} />
            <span>좌우반전</span>
          </button>

          <button
            className={`footer-icon-btn ${flipY ? 'active' : ''}`}
            onClick={onToggleFlipY}
            title="카메라 상하 반전"
          >
            <FlipVertical2 size={18} />
            <span>상하반전</span>
          </button>

          <button
            className={`footer-icon-btn ${bgmEnabled ? 'active' : ''}`}
            onClick={onToggleBgm}
            title="배경음악"
          >
            <Music size={18} />
            <span>음악</span>
          </button>

          <button
            className={`footer-icon-btn ${sfxEnabled ? 'active' : ''}`}
            onClick={onToggleSfx}
            title="효과음"
          >
            {sfxEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
            <span>효과음</span>
          </button>

          <button className="footer-icon-btn" onClick={toggleFullscreen} title="전체화면">
            <Maximize2 size={18} />
            <span>전체화면</span>
          </button>
        </div>
      </footer>
    </div>
  );
};
