import React, { useEffect, useRef, useState } from 'react';
import { GameHud } from '../components/GameHud';
import { WebcamPip } from '../components/WebcamPip';
import { ResultModal } from '../components/ResultModal';
import { CameraStatus, Difficulty, GameResult } from '../types';
import { MotionEngine, PLAYER_COLORS } from '../utils/motionEngine';
import { sound } from '../utils/sound';

interface SnowballGameProps {
  motionEngine: MotionEngine;
  stream: MediaStream | null;
  cameraStatus: CameraStatus;
  difficulty: Difficulty;
  playerCount: number;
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
  zoneIdx: number;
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
  color: string;
}

interface BurstEffect {
  x: number;
  y: number;
  text: string;
  timer: number;
}

const TARGET_PRESETS = [
  { name: '장난꾸러기 펭귄', emoji: '🐧', speech: '도망가!' },
  { name: '눈토끼', emoji: '🐰', speech: '여기야!' },
  { name: '장난 눈사람', emoji: '⛄', speech: '맞춰봐!' },
  { name: '북극여우', emoji: '🦊', speech: '메롱~' },
];

export const SnowballGame: React.FC<SnowballGameProps> = ({
  motionEngine,
  stream,
  cameraStatus,
  difficulty,
  playerCount,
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
  const [scores, setScores] = useState<number[]>(() => Array(playerCount).fill(0));
  const [stageLabel, setStageLabel] = useState('1단계 · 과녁 맞추기');
  const [timeLeft, setTimeLeft] = useState(45);
  const [motionIntensity, setMotionIntensity] = useState(0);
  const [result, setResult] = useState<GameResult | null>(null);
  const [runKey, setRunKey] = useState(0);

  const touchHitsRef = useRef<{ x: number; y: number }[]>([]);

  useEffect(() => {
    setScores(Array(playerCount).fill(0));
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
    const currentScores = Array(playerCount).fill(0);
    let phase: 'targets' | 'bonus' | 'done' = 'targets';
    let bonusTime = 16;
    let totalTimer = 45;

    const maxHp = difficulty === 'easy' ? 2 : difficulty === 'normal' ? 3 : 4;

    // Distribute targets evenly across player zones (1..4)
    const targets: TargetBlock[] = [];
    if (playerCount === 1) {
      const xs = [0.22, 0.41, 0.59, 0.78];
      xs.forEach((xNorm, i) => {
        const preset = TARGET_PRESETS[i % TARGET_PRESETS.length];
        targets.push({
          id: i + 1,
          zoneIdx: 0,
          ...preset,
          xNorm,
          yNorm: i % 2 === 0 ? 0.52 : 0.56,
          hp: maxHp,
          maxHp,
          frozen: false,
          hitCooldown: 0,
          bobPhase: i * 1.4,
        });
      });
    } else {
      // Give each player zone 1~2 targets cleanly positioned in their zone
      let id = 1;
      for (let z = 0; z < playerCount; z++) {
        const centerNorm = (z + 0.5) / playerCount;
        const preset = TARGET_PRESETS[z % TARGET_PRESETS.length];
        targets.push({
          id: id++,
          zoneIdx: z,
          ...preset,
          xNorm: centerNorm,
          yNorm: 0.54,
          hp: maxHp + 1,
          maxHp: maxHp + 1,
          frozen: false,
          hitCooldown: 0,
          bobPhase: z * 1.3,
        });
      }
    }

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

    const finishGame = (titleSingle: string, subtitleSingle: string, elapsedSec: number) => {
      phase = 'done';
      sound.playSuccess();
      if (playerCount === 1) {
        const total = currentScores[0];
        setResult({
          success: true,
          title: titleSingle,
          subtitle: subtitleSingle,
          score: total,
          timeSeconds: elapsedSec,
          stars: total >= 180 ? 3 : total >= 100 ? 2 : 1,
        });
      } else {
        let bestIdx = 0;
        for (let i = 1; i < playerCount; i++) {
          if (currentScores[i] > currentScores[bestIdx]) bestIdx = i;
        }
        const winner = PLAYER_COLORS[bestIdx];
        setResult({
          success: true,
          title: `${winner.emoji} ${winner.name} 눈싸움 우승!`,
          subtitle: currentScores.map((s, i) => `${i + 1}번 ${s}점`).join(' · '),
          score: currentScores[bestIdx],
          timeSeconds: elapsedSec,
          stars: 3,
        });
      }
    };

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const W = canvas.width;
      const H = canvas.height;
      const laneW = W / playerCount;
      const motion = motionEngine.process(playerCount);
      setMotionIntensity(motion.intensity);

      const touches = touchHitsRef.current.splice(0, touchHitsRef.current.length);

      if (phase !== 'done') {
        totalTimer = Math.max(0, totalTimer - dt);
        setTimeLeft(Math.ceil(totalTimer));

        if (totalTimer <= 0) {
          finishGame(
            '시간 종료! 멋진 눈싸움이었어요!',
            '다음엔 더 빠르게 과녁을 맞춰볼까요?',
            45
          );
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

          const handHit =
            cameraStatus === 'ready' &&
            motion.allHands.some((h) => Math.hypot(h.x - t.xNorm, h.y - t.yNorm) < 0.12);
          const motionHit =
            cameraStatus === 'ready' &&
            (handHit ||
              (motion.mode === 'fallback' &&
                checkMotionInBox(motion.grid, motion.cols, motion.rows, t.xNorm, t.yNorm, 0.1) > 0.24));
          const touchHit = touches.some(
            (touch) => Math.hypot(touch.x - t.xNorm, touch.y - t.yNorm) < 0.13
          );

          if ((motionHit || touchHit) && t.hitCooldown <= 0) {
            t.hp -= 1;
            t.hitCooldown = 0.55;
            currentScores[t.zoneIdx] += 15;
            setScores([...currentScores]);
            bursts.push({ x: t.xNorm * W, y: t.yNorm * H - 30, text: '팡! +15', timer: 0.7 });

            if (t.hp <= 0) {
              t.frozen = true;
              frozenCount++;
              currentScores[t.zoneIdx] += 25;
              setScores([...currentScores]);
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

        if (bubbleSpawnTimer <= 0 && bubbles.length < 8 + playerCount * 2) {
          const isBell = Math.random() < 0.3;
          bubbles.push({
            id: nextBubbleId++,
            emoji: isBell ? '🔔' : Math.random() < 0.5 ? '❄️' : '🎈',
            points: isBell ? 30 : 20,
            xNorm: 0.08 + Math.random() * 0.84,
            yNorm: 0.92,
            vy: -(0.18 + Math.random() * 0.16),
            rNorm: 0.06,
            color: isBell ? '#fde047' : '#f472b6',
          });
          bubbleSpawnTimer = (difficulty === 'easy' ? 0.85 : 0.6) / Math.max(1, playerCount * 0.6);
        }

        for (let i = bubbles.length - 1; i >= 0; i--) {
          const b = bubbles[i];
          b.yNorm += b.vy * dt;

          const handHit =
            cameraStatus === 'ready' &&
            motion.allHands.some((h) => Math.hypot(h.x - b.xNorm, h.y - b.yNorm) < b.rNorm * 1.45);
          const motionHit =
            cameraStatus === 'ready' &&
            (handHit ||
              (motion.mode === 'fallback' &&
                checkMotionInBox(motion.grid, motion.cols, motion.rows, b.xNorm, b.yNorm, b.rNorm * 1.4) >
                  0.2));
          const touchHit = touches.some(
            (touch) => Math.hypot(touch.x - b.xNorm, touch.y - b.yNorm) < b.rNorm * 1.5
          );

          if (motionHit || touchHit) {
            const zIdx = Math.min(playerCount - 1, Math.floor(b.xNorm * playerCount));
            currentScores[zIdx] += b.points;
            setScores([...currentScores]);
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
          const elapsed = Math.round((now - startTime) / 1000);
          finishGame(
            '모두 성공! 최고예요!',
            '눈싸움 과녁과 보너스 방울까지 완벽하게 클리어!',
            elapsed
          );
        }
      }

      // === RENDER ===
      const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
      bgGrad.addColorStop(0, '#bae6fd');
      bgGrad.addColorStop(0.55, '#e0f2fe');
      bgGrad.addColorStop(0.56, '#f8fafc');
      bgGrad.addColorStop(1, '#e2e8f0');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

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

      // Zone dividers & badges for 2~4 players
      if (playerCount > 1) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.lineWidth = 4;
        ctx.setLineDash([12, 10]);
        for (let i = 1; i < playerCount; i++) {
          ctx.beginPath();
          ctx.moveTo(laneW * i, 0);
          ctx.lineTo(laneW * i, H);
          ctx.stroke();
        }
        ctx.restore();

        for (let p = 0; p < playerCount; p++) {
          const pInfo = PLAYER_COLORS[p];
          const cx = laneW * (p + 0.5);
          const badgeW = Math.min(170, laneW - 16);
          ctx.save();
          ctx.fillStyle = pInfo.badge;
          ctx.beginPath();
          ctx.roundRect(cx - badgeW / 2, H * 0.13, badgeW, 38, 19);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = `bold ${playerCount >= 4 ? 17 : 20}px Jua, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(`${pInfo.emoji} ${pInfo.name}: ${currentScores[p]}점`, cx, H * 0.13 + 26);
          ctx.restore();
        }
      }

      if (phase === 'targets') {
        for (const t of targets) {
          const tx = t.xNorm * W;
          const ty = t.yNorm * H + Math.sin(t.bobPhase) * 8;
          const boxW = Math.min(laneW * 0.72, W * 0.17, 190);
          const boxH = boxW * 1.15;

          ctx.save();
          ctx.translate(tx, ty);

          ctx.fillStyle = t.frozen ? 'rgba(56, 189, 248, 0.55)' : 'rgba(255, 255, 255, 0.72)';
          ctx.strokeStyle = t.frozen ? '#0284c7' : '#7dd3fc';
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 24);
          ctx.fill();
          ctx.stroke();

          ctx.font = `${Math.round(boxW * 0.48)}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(t.emoji, 0, 8);

          if (!t.frozen) {
            ctx.strokeStyle = '#ef4444';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(0, 4, boxW * 0.25, 0, Math.PI * 2);
            ctx.stroke();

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

      // Draw live AI hand snowball cursors for pinpoint aiming
      for (const h of motion.allHands) {
        const hx = h.x * W;
        const hy = h.y * H;
        const pInfo = PLAYER_COLORS[h.zoneIdx % PLAYER_COLORS.length];
        ctx.save();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.strokeStyle = pInfo.primary;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(hx, hy, 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.font = '20px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('❄️', hx, hy);
        ctx.restore();
      }

      for (let i = bursts.length - 1; i >= 0; i--) {
        const bf = bursts[i];
        bf.timer -= dt;
        bf.y -= dt * 45;
        ctx.save();
        ctx.globalAlpha = Math.max(0, bf.timer);
        ctx.fillStyle = '#dc2626';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 5;
        ctx.font = 'bold 28px Jua, sans-serif';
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
  }, [runKey, playerCount, difficulty, cameraStatus, motionEngine]);

  const totalScore = scores.reduce((a, b) => a + b, 0);

  return (
    <div className="game-screen">
      <GameHud
        title="2. 눈싸움 과녁"
        onBack={onBack}
        scoreLabel={playerCount === 1 ? '점수' : `${playerCount}인 합계`}
        scoreValue={`${totalScore}점`}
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
        playerCount={playerCount}
        motionIntensity={motionIntensity}
        label={playerCount > 1 ? `${playerCount}인 영역 분할 감지` : '손 흔들기·터치로 명중'}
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
