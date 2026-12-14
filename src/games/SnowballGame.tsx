import React, { useEffect, useRef, useState } from 'react';
import { GameHud } from '../components/GameHud';
import { WebcamPip } from '../components/WebcamPip';
import { ResultModal } from '../components/ResultModal';
import { CameraStatus, Difficulty, GameResult } from '../types';
import { MotionEngine } from '../utils/motionEngine';
import { sound } from '../utils/sound';

interface SnowballGameProps {
  motionEngine: MotionEngine;
  stream: MediaStream | null;
  cameraStatus: CameraStatus;
  difficulty: Difficulty;
  onBack: () => void;
  sfxEnabled: boolean;
  bgmEnabled: boolean;
  onToggleSfx: () => void;
  onToggleBgm: () => void;
  mirrorX: boolean;
  flipY: boolean;
  onToggleMirrorX: () => void;
  onToggleFlipY: () => void;
}

interface TargetBlock {
  id: number;
  name: string;
  emoji: string;
  speech: string;
  xNorm: number;
  yNorm: number;
  hp: number;
  maxHp: number;
  frozen: boolean;
  hitCooldown: number;
  bobPhase: number;
}

interface BonusBubble {
  id: number;
  emoji: string;
  points: number;
  xNorm: number;
  yNorm: number;
  vy: number;
  rNorm: number;
  popped: boolean;
  color: string;
}

interface BurstEffect {
  x: number;
  y: number;
  text: string;
  timer: number;
}

export const SnowballGame: React.FC<SnowballGameProps> = ({
  motionEngine,
  stream,
  cameraStatus,
  difficulty,
  onBack,
  sfxEnabled,
  bgmEnabled,
  onToggleSfx,
  onToggleBgm,
  mirrorX,
  flipY,
  onToggleMirrorX,
  onToggleFlipY,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [score, setScore] = useState(0);
  const [stageLabel, setStageLabel] = useState('1단계 · 과녁 맞추기 (0/4)');
  const [timeLeft, setTimeLeft] = useState(40);
  const [motionIntensity, setMotionIntensity] = useState(0);
  const [result, setResult] = useState<GameResult | null>(null);
  const [runKey, setRunKey] = useState(0);

  const touchHitsRef = useRef<{ x: number; y: number }[]>([]);

  useEffect(() => {
    setScore(0);
    setTimeLeft(45);
    setResult(null);
    motionEngine.reset();

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;
    let currentScore = 0;
    let phase: 'targets' | 'bonus' | 'done' = 'targets';
    let bonusTime = 16;
    let totalTimer = 45;

    const maxHp = difficulty === 'easy' ? 2 : difficulty === 'normal' ? 3 : 4;
    const targets: TargetBlock[] = [
      {
        id: 1,
        name: '장난꾸러기 펭귄',
        emoji: '🐧',
        speech: '도망가!',
        xNorm: 0.25,
        yNorm: 0.52,
        hp: maxHp,
        maxHp,
        frozen: false,
        hitCooldown: 0,
        bobPhase: 0,
      },
      {
        id: 2,
        name: '눈토끼',
        emoji: '🐰',
        speech: '여기야!',
        xNorm: 0.75,
        yNorm: 0.52,
        hp: maxHp,
        maxHp,
        frozen: false,
        hitCooldown: 0,
        bobPhase: 1.5,
      },
      {
        id: 3,
        name: '장난 눈사람',
        emoji: '⛄',
        speech: '맞춰봐!',
        xNorm: 0.42,
        yNorm: 0.56,
        hp: maxHp,
        maxHp,
        frozen: false,
        hitCooldown: 0,
        bobPhase: 3.1,
      },
      {
        id: 4,
        name: '북극여우',
        emoji: '🦊',
        speech: '메롱~',
        xNorm: 0.58,
        yNorm: 0.56,
        hp: maxHp,
        maxHp,
        frozen: false,
        hitCooldown: 0,
        bobPhase: 4.4,
      },
    ];

    const bubbles: BonusBubble[] = [];
    const bursts: BurstEffect[] = [];
    let bubbleSpawnTimer = 0.2;
    let nextBubbleId = 1;

    const resize = () => {
      canvas.width = canvas.clientWidth * window.devicePixelRatio;
      canvas.height = canvas.clientHeight * window.devicePixelRatio;
    };
    resize();
    window.addEventListener('resize', resize);

    const checkMotionInBox = (
      grid: Float32Array,
      cols: number,
      rows: number,
      cx: number,
      cy: number,
      radiusNorm: number
    ) => {
      let maxVal = 0;
      const minGx = Math.max(0, Math.floor((cx - radiusNorm) * cols));
      const maxGx = Math.min(cols - 1, Math.floor((cx + radiusNorm) * cols));
      const minGy = Math.max(0, Math.floor((cy - radiusNorm) * rows));
      const maxGy = Math.min(rows - 1, Math.floor((cy + radiusNorm) * rows));
      for (let gy = minGy; gy <= maxGy; gy++) {
        for (let gx = minGx; gx <= maxGx; gx++) {
          const val = grid[gy * cols + gx];
          if (val > maxVal) maxVal = val;
        }
      }
      return maxVal;
    };

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const W = canvas.width;
      const H = canvas.height;
      const motion = motionEngine.process();
      setMotionIntensity(motion.intensity);

      const touches = touchHitsRef.current.splice(0, touchHitsRef.current.length);

      if (phase !== 'done') {
        totalTimer = Math.max(0, totalTimer - dt);
        setTimeLeft(Math.ceil(totalTimer));

        if (totalTimer <= 0) {
          phase = 'done';
          sound.playSuccess();
          setResult({
            success: true,
            title: '시간 종료! 멋진 눈싸움이었어요!',
            subtitle: '다음엔 더 빠르게 과녁을 맞춰볼까요?',
            score: currentScore,
            timeSeconds: 45,
            stars: currentScore >= 180 ? 3 : currentScore >= 100 ? 2 : 1,
          });
        }
      }

      if (phase === 'targets') {
        let frozenCount = 0;
        for (const t of targets) {
          t.bobPhase += dt * 2.4;
          if (t.hitCooldown > 0) t.hitCooldown = Math.max(0, t.hitCooldown - dt);
          if (t.frozen) {
            frozenCount++;
            continue;
          }

          // Check motion or touch hit
          const motionHit =
            cameraStatus === 'ready' &&
            checkMotionInBox(motion.grid, motion.cols, motion.rows, t.xNorm, t.yNorm, 0.11) > 0.24;
          const touchHit = touches.some(
            (touch) => Math.hypot(touch.x - t.xNorm, touch.y - t.yNorm) < 0.13
          );

          if ((motionHit || touchHit) && t.hitCooldown <= 0) {
            t.hp -= 1;
            t.hitCooldown = 0.55;
            currentScore += 15;
            setScore(currentScore);
            bursts.push({ x: t.xNorm * W, y: t.yNorm * H - 30, text: '팡! +15', timer: 0.7 });

            if (t.hp <= 0) {
              t.frozen = true;
              frozenCount++;
              currentScore += 25;
              setScore(currentScore);
              sound.playFreeze();
              bursts.push({ x: t.xNorm * W, y: t.yNorm * H - 65, text: '얼음 성공! +25', timer: 1.0 });
            } else {
              sound.playPop();
            }
          }
        }

        setStageLabel(`1단계 · 과녁 맞추기 (${frozenCount}/${targets.length})`);

        if (frozenCount === targets.length) {
          phase = 'bonus';
          sound.playBonus();
          setStageLabel('2단계 · 보너스 방울 터뜨리기!');
        }
      } else if (phase === 'bonus') {
        bonusTime -= dt;
        bubbleSpawnTimer -= dt;

        if (bubbleSpawnTimer <= 0 && bubbles.length < 10) {
          const isBell = Math.random() < 0.3;
          bubbles.push({
            id: nextBubbleId++,
            emoji: isBell ? '🔔' : Math.random() < 0.5 ? '❄️' : '🎈',
            points: isBell ? 30 : 20,
            xNorm: 0.12 + Math.random() * 0.76,
            yNorm: 0.92,
            vy: -(0.18 + Math.random() * 0.16),
            rNorm: 0.065,
            popped: false,
            color: isBell ? '#fde047' : '#f472b6',
          });
          bubbleSpawnTimer = difficulty === 'easy' ? 0.85 : 0.6;
        }

        for (let i = bubbles.length - 1; i >= 0; i--) {
          const b = bubbles[i];
          b.yNorm += b.vy * dt;

          const motionHit =
            cameraStatus === 'ready' &&
            checkMotionInBox(motion.grid, motion.cols, motion.rows, b.xNorm, b.yNorm, b.rNorm * 1.4) >
              0.2;
          const touchHit = touches.some(
            (touch) => Math.hypot(touch.x - b.xNorm, touch.y - b.yNorm) < b.rNorm * 1.5
          );

          if (motionHit || touchHit) {
            currentScore += b.points;
            setScore(currentScore);
            sound.playPop();
            bursts.push({
              x: b.xNorm * W,
              y: b.yNorm * H,
              text: `성공! +${b.points}`,
              timer: 0.75,
            });
            bubbles.splice(i, 1);
            continue;
          }

          if (b.yNorm < -0.1) {
            bubbles.splice(i, 1);
          }
        }

        if (bonusTime <= 0) {
          phase = 'done';
          sound.playSuccess();
          const elapsed = Math.round((now - startTime) / 1000);
          setResult({
            success: true,
            title: '모두 성공! 최고예요!',
            subtitle: '눈싸움 과녁과 보너스 방울까지 완벽하게 클리어!',
            score: currentScore,
            timeSeconds: elapsed,
            stars: 3,
          });
        }
      }

      // === RENDER ===
      // Winter park background
      const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
      bgGrad.addColorStop(0, '#bae6fd');
      bgGrad.addColorStop(0.55, '#e0f2fe');
      bgGrad.addColorStop(0.56, '#f8fafc');
      bgGrad.addColorStop(1, '#e2e8f0');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // Wooden fence in mid-ground
      const fenceY = H * 0.54;
      ctx.fillStyle = '#d97706';
      ctx.fillRect(0, fenceY - 8, W, 10);
      ctx.fillRect(0, fenceY + 18, W, 10);
      for (let fx = 30; fx < W; fx += 90) {
        ctx.fillStyle = '#b45309';
        ctx.beginPath();
        ctx.roundRect(fx, fenceY - 26, 22, 70, 6);
        ctx.fill();
      }

      // Draw targets (Stage 1)
      if (phase === 'targets') {
        for (const t of targets) {
          const tx = t.xNorm * W;
          const ty = t.yNorm * H + Math.sin(t.bobPhase) * 8;
          const boxW = Math.min(W * 0.17, 190);
          const boxH = boxW * 1.15;

          ctx.save();
          ctx.translate(tx, ty);

          // Ice block frame
          ctx.fillStyle = t.frozen ? 'rgba(56, 189, 248, 0.55)' : 'rgba(255, 255, 255, 0.72)';
          ctx.strokeStyle = t.frozen ? '#0284c7' : '#7dd3fc';
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 24);
          ctx.fill();
          ctx.stroke();

          // Character emoji
          ctx.font = `${Math.round(boxW * 0.48)}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(t.emoji, 0, 8);

          // Target reticle if not frozen
          if (!t.frozen) {
            ctx.strokeStyle = '#ef4444';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(0, 4, boxW * 0.25, 0, Math.PI * 2);
            ctx.stroke();

            // Speech bubble
            ctx.fillStyle = '#ffffff';
            ctx.strokeStyle = '#334155';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.roundRect(-55, -boxH / 2 - 42, 110, 32, 14);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#0f172a';
            ctx.font = 'bold 16px Jua, sans-serif';
            ctx.fillText(t.speech, 0, -boxH / 2 - 26);

            // HP pips
            for (let p = 0; p < t.maxHp; p++) {
              ctx.fillStyle = p < t.hp ? '#ef4444' : '#cbd5e1';
              ctx.beginPath();
              ctx.arc((p - (t.maxHp - 1) / 2) * 18, boxH / 2 - 18, 6, 0, Math.PI * 2);
              ctx.fill();
            }
          } else {
            ctx.fillStyle = '#0369a1';
            ctx.font = 'bold 22px Jua, sans-serif';
            ctx.fillText('❄️ 얼음!', 0, boxH / 2 - 22);
          }

          ctx.restore();
        }
      }

      // Draw bonus bubbles (Stage 2)
      if (phase === 'bonus') {
        for (const b of bubbles) {
          const bx = b.xNorm * W;
          const by = b.yNorm * H;
          const br = b.rNorm * Math.min(W, H);

          ctx.save();
          ctx.fillStyle = b.color;
          ctx.globalAlpha = 0.85;
          ctx.beginPath();
          ctx.arc(bx, by, br, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 4;
          ctx.stroke();

          ctx.font = `${Math.round(br * 0.9)}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(b.emoji, bx, by);
          ctx.restore();
        }
      }

      // Burst text effects
      for (let i = bursts.length - 1; i >= 0; i--) {
        const bf = bursts[i];
        bf.timer -= dt;
        bf.y -= dt * 45;
        ctx.save();
        ctx.globalAlpha = Math.max(0, bf.timer);
        ctx.fillStyle = '#dc2626';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 5;
        ctx.font = 'bold 30px Jua, sans-serif';
        ctx.textAlign = 'center';
        ctx.strokeText(bf.text, bf.x, bf.y);
        ctx.fillText(bf.text, bf.x, bf.y);
        ctx.restore();
        if (bf.timer <= 0) bursts.splice(i, 1);
      }

      animId = requestAnimationFrame(loop);
    };

    animId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
    };
  }, [runKey, difficulty, cameraStatus, motionEngine]);

  return (
    <div className="game-screen">
      <GameHud
        title="2. 눈싸움 과녁"
        onBack={onBack}
        scoreLabel="점수"
        scoreValue={`${score}점`}
        centerLabel={stageLabel}
        centerValue={`${timeLeft}초`}
        sfxEnabled={sfxEnabled}
        bgmEnabled={bgmEnabled}
        onToggleSfx={onToggleSfx}
        onToggleBgm={onToggleBgm}
        mirrorX={mirrorX}
        flipY={flipY}
        onToggleMirrorX={onToggleMirrorX}
        onToggleFlipY={onToggleFlipY}
      />

      <canvas
        ref={canvasRef}
        className="game-canvas"
        onPointerDown={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          touchHitsRef.current.push({
            x: (e.clientX - rect.left) / rect.width,
            y: (e.clientY - rect.top) / rect.height,
          });
        }}
      />

      <WebcamPip
        stream={stream}
        cameraStatus={cameraStatus}
        mirrored={mirrorX}
        flipY={flipY}
        motionIntensity={motionIntensity}
        label="손 흔들기·터치로 명중"
      />

      {result && (
        <ResultModal
          result={result}
          onRetry={() => setRunKey((k) => k + 1)}
          onHome={onBack}
        />
      )}
    </div>
  );
};
