import React, { useEffect, useRef, useState } from 'react';
import { GameHud } from '../components/GameHud';
import { WebcamPip } from '../components/WebcamPip';
import { ResultModal } from '../components/ResultModal';
import { CameraStatus, Difficulty, GameResult } from '../types';
import { MotionEngine, PLAYER_COLORS } from '../utils/motionEngine';
import { sound } from '../utils/sound';

interface FishGameProps {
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

type ItemKind = 'fish' | 'goldfish' | 'ice' | 'boot';

interface FallingItem {
  id: number;
  kind: ItemKind;
  zoneIdx: number;
  localX: number; // 0.1..0.9 within zone
  yNorm: number;
  speed: number;
  rot: number;
}

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  timer: number;
}

export const FishGame: React.FC<FishGameProps> = ({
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
  const [timeLeft, setTimeLeft] = useState(35);
  const [hearts, setHearts] = useState(5);
  const [motionIntensity, setMotionIntensity] = useState(0);
  const [result, setResult] = useState<GameResult | null>(null);
  const [runKey, setRunKey] = useState(0);

  const keysRef = useRef<{ left: boolean; right: boolean }>({ left: false, right: false });
  const pointerXRef = useRef<number | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a') keysRef.current.left = true;
      if (e.key === 'ArrowRight' || e.key === 'd') keysRef.current.right = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a') keysRef.current.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd') keysRef.current.right = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  useEffect(() => {
    setScores(Array(playerCount).fill(0));
    setTimeLeft(35);
    setHearts(5);
    setResult(null);
    motionEngine.reset();

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let lastTime = performance.now();
    const bearLocalX = Array(playerCount).fill(0.5); // 0.1..0.9 inside each zone
    const currentScores = Array(playerCount).fill(0);
    let currentHearts = 5;
    let timer = 35;
    let ended = false;
    let spawnCooldown = 0.4;
    let nextId = 1;

    const items: FallingItem[] = [];
    const floats: FloatingText[] = [];
    const snowflakes = Array.from({ length: 30 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 2 + Math.random() * 3,
      s: 0.06 + Math.random() * 0.1,
    }));

    const fallBase = difficulty === 'easy' ? 0.25 : difficulty === 'normal' ? 0.34 : 0.43;
    const baseInterval = difficulty === 'easy' ? 0.95 : difficulty === 'normal' ? 0.72 : 0.52;
    const spawnInterval = baseInterval / Math.max(1, playerCount * 0.7);

    const resize = () => {
      canvas.width = canvas.clientWidth * window.devicePixelRatio;
      canvas.height = canvas.clientHeight * window.devicePixelRatio;
    };
    resize();
    window.addEventListener('resize', resize);

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const W = canvas.width;
      const H = canvas.height;
      const laneW = W / playerCount;
      const motion = motionEngine.process(playerCount);
      setMotionIntensity(motion.intensity);

      if (!ended) {
        timer = Math.max(0, timer - dt);
        setTimeLeft(Math.ceil(timer));

        if (timer <= 0) {
          ended = true;
          sound.playSuccess();
          const totalScore = currentScores.reduce((a, b) => a + b, 0);
          if (playerCount === 1) {
            setResult({
              success: true,
              title: '물고기 잡기 대성공!',
              subtitle: '바구니에 맛있는 물고기를 가득 담았어요!',
              score: totalScore,
              timeSeconds: 35,
              stars: totalScore >= 180 ? 3 : totalScore >= 90 ? 2 : 1,
            });
          } else {
            let bestIdx = 0;
            for (let i = 1; i < playerCount; i++) {
              if (currentScores[i] > currentScores[bestIdx]) bestIdx = i;
            }
            const winner = PLAYER_COLORS[bestIdx];
            setResult({
              success: true,
              title: `${winner.emoji} ${winner.name} 최고 기록!`,
              subtitle: currentScores.map((s, i) => `${i + 1}번 ${s}점`).join(' · '),
              score: currentScores[bestIdx],
              timeSeconds: 35,
              stars: 3,
            });
          }
        }

        // Per-player steering
        for (let p = 0; p < playerCount; p++) {
          const z = motion.zones[p];
          if (cameraStatus === 'ready' && z && (z.detected || z.intensity > 0.025)) {
            const target = Math.max(0.1, Math.min(0.9, z.x));
            const resp = motion.mode === 'ai' ? 13 : 8;
            bearLocalX[p] += (target - bearLocalX[p]) * Math.min(1, dt * resp);
          }
        }
        // Keyboard / pointer fallback controls player 1 (or lane under pointer)
        if (pointerXRef.current !== null) {
          const pIdx = Math.min(playerCount - 1, Math.floor(pointerXRef.current * playerCount));
          const localPtr = pointerXRef.current * playerCount - pIdx;
          bearLocalX[pIdx] +=
            (Math.max(0.12, Math.min(0.88, localPtr)) - bearLocalX[pIdx]) * Math.min(1, dt * 12);
        }
        if (keysRef.current.left) bearLocalX[0] = Math.max(0.12, bearLocalX[0] - dt * 0.75);
        if (keysRef.current.right) bearLocalX[0] = Math.min(0.88, bearLocalX[0] + dt * 0.75);

        // Spawn falling items across zones
        spawnCooldown -= dt;
        if (spawnCooldown <= 0) {
          const r = Math.random();
          let kind: ItemKind = 'fish';
          if (r < 0.14) kind = 'goldfish';
          else if (r < 0.34) kind = Math.random() < 0.5 ? 'ice' : 'boot';

          items.push({
            id: nextId++,
            kind,
            zoneIdx: Math.floor(Math.random() * playerCount),
            localX: 0.14 + Math.random() * 0.72,
            yNorm: -0.05,
            speed: fallBase + Math.random() * 0.12,
            rot: (Math.random() - 0.5) * 0.4,
          });
          spawnCooldown = spawnInterval;
        }

        // Update items & basket collision
        const basketY = 0.78;
        const catchWidth = playerCount === 1 ? 0.1 : 0.18;
        for (let i = items.length - 1; i >= 0; i--) {
          const it = items[i];
          it.yNorm += it.speed * dt;
          const p = it.zoneIdx;

          if (Math.abs(it.yNorm - basketY) < 0.065 && Math.abs(it.localX - bearLocalX[p]) < catchWidth) {
            const screenX = (p + it.localX) * laneW;
            if (it.kind === 'fish' || it.kind === 'goldfish') {
              const pts = it.kind === 'goldfish' ? 30 : 10;
              currentScores[p] += pts;
              setScores([...currentScores]);
              if (it.kind === 'goldfish') sound.playBonus();
              else sound.playCatch();

              floats.push({
                x: screenX,
                y: basketY * H - 40,
                text: `+${pts}`,
                color: it.kind === 'goldfish' ? '#eab308' : PLAYER_COLORS[p].primary,
                timer: 0.8,
              });
            } else {
              sound.playHit();
              if (playerCount === 1) {
                currentHearts = Math.max(0, currentHearts - 1);
                setHearts(currentHearts);
                floats.push({
                  x: screenX,
                  y: basketY * H - 40,
                  text: '앗! -1 ♥',
                  color: '#ef4444',
                  timer: 0.9,
                });
                if (currentHearts <= 0) {
                  ended = true;
                  sound.playFail();
                  setResult({
                    success: false,
                    title: '아쉬워요! 다시 도전해요!',
                    subtitle: '얼음과 장화를 피해서 물고기만 받아보세요!',
                    score: currentScores[0],
                    timeSeconds: Math.round(35 - timer),
                    stars: 1,
                  });
                }
              } else {
                currentScores[p] = Math.max(0, currentScores[p] - 10);
                setScores([...currentScores]);
                floats.push({
                  x: screenX,
                  y: basketY * H - 40,
                  text: '앗! -10',
                  color: '#ef4444',
                  timer: 0.9,
                });
              }
            }
            items.splice(i, 1);
            continue;
          }

          if (it.yNorm > 1.05) {
            items.splice(i, 1);
          }
        }
      }

      // === RENDER ===
      const skyGrad = ctx.createLinearGradient(0, 0, 0, H * 0.65);
      skyGrad.addColorStop(0, '#7dd3fc');
      skyGrad.addColorStop(1, '#e0f2fe');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, W, H * 0.65);

      ctx.fillStyle = '#bae6fd';
      ctx.beginPath();
      ctx.moveTo(0, H * 0.65);
      ctx.lineTo(W * 0.22, H * 0.45);
      ctx.lineTo(W * 0.45, H * 0.65);
      ctx.lineTo(W * 0.7, H * 0.42);
      ctx.lineTo(W, H * 0.65);
      ctx.closePath();
      ctx.fill();

      const iceGrad = ctx.createLinearGradient(0, H * 0.65, 0, H);
      iceGrad.addColorStop(0, '#bae6fd');
      iceGrad.addColorStop(1, '#e0f2fe');
      ctx.fillStyle = iceGrad;
      ctx.fillRect(0, H * 0.65, W, H * 0.35);

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, H * 0.65);
      ctx.lineTo(W, H * 0.65);
      ctx.stroke();

      // Zone dividers & headers for 2~4 players
      if (playerCount > 1) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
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

      // Draw falling items
      const itemFont = Math.round(Math.min(laneW * 0.22, H * 0.07));
      for (const it of items) {
        const ix = (it.zoneIdx + it.localX) * laneW;
        const iy = it.yNorm * H;
        ctx.save();
        ctx.translate(ix, iy);
        ctx.rotate(it.rot);
        ctx.font = `${itemFont}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const emoji =
          it.kind === 'fish'
            ? '🐟'
            : it.kind === 'goldfish'
              ? '🐠'
              : it.kind === 'ice'
                ? '🧊'
                : '🥾';
        ctx.fillText(emoji, 0, 0);
        ctx.restore();
      }

      // Draw Polar Bears + Baskets (1..4 players)
      const bearScale = Math.min(H / 720, laneW / 280);
      for (let p = 0; p < playerCount; p++) {
        const bx = (p + bearLocalX[p]) * laneW;
        const by = H * 0.8;
        const pInfo = PLAYER_COLORS[p];

        ctx.save();
        ctx.translate(bx, by);
        ctx.scale(bearScale, bearScale);

        // Bear ears & head
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = playerCount > 1 ? pInfo.primary : '#94a3b8';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(-28, -58, 13, 0, Math.PI * 2);
        ctx.arc(28, -58, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, -35, 36, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Colored beanie for multi-player distinction
        if (playerCount > 1) {
          ctx.fillStyle = pInfo.primary;
          ctx.beginPath();
          ctx.arc(0, -48, 28, Math.PI, 0);
          ctx.fill();
        }

        // Eyes & nose
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(-12, -38, 4, 0, Math.PI * 2);
        ctx.arc(12, -38, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(0, -28, 6, 4, 0, 0, Math.PI * 2);
        ctx.fill();

        // Woven basket
        ctx.fillStyle = '#d97706';
        ctx.strokeStyle = '#92400e';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.roundRect(-62, -10, 124, 52, [6, 6, 20, 20]);
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = '#b45309';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-58, 10);
        ctx.lineTo(58, 10);
        ctx.moveTo(-54, 26);
        ctx.lineTo(54, 26);
        ctx.stroke();

        if (playerCount > 1) {
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 20px Jua, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(`${p + 1}P`, 0, 24);
        }

        ctx.restore();
      }

      // Floating score text
      for (let i = floats.length - 1; i >= 0; i--) {
        const fl = floats[i];
        fl.timer -= dt;
        fl.y -= dt * 45;
        ctx.save();
        ctx.globalAlpha = Math.max(0, fl.timer);
        ctx.font = 'bold 26px Jua, sans-serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 5;
        ctx.strokeText(fl.text, fl.x, fl.y);
        ctx.fillStyle = fl.color;
        ctx.fillText(fl.text, fl.x, fl.y);
        ctx.restore();
        if (fl.timer <= 0) floats.splice(i, 1);
      }

      // Snowflakes
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      for (const sf of snowflakes) {
        sf.y = (sf.y + sf.s * dt) % 1;
        ctx.beginPath();
        ctx.arc(sf.x * W, sf.y * H, sf.r, 0, Math.PI * 2);
        ctx.fill();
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
        title="4. 물고기 받기"
        onBack={onBack}
        scoreLabel={playerCount === 1 ? '점수' : `${playerCount}인 합계`}
        scoreValue={`${totalScore}점`}
        centerLabel="남은 시간"
        centerValue={`${timeLeft}초`}
        hearts={playerCount === 1 ? hearts : undefined}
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
          pointerXRef.current = (e.clientX - rect.left) / rect.width;
        }}
        onPointerMove={(e) => {
          if (e.buttons === 0 && e.pointerType === 'mouse') return;
          const rect = e.currentTarget.getBoundingClientRect();
          pointerXRef.current = (e.clientX - rect.left) / rect.width;
        }}
        onPointerUp={() => {
          pointerXRef.current = null;
        }}
        onPointerCancel={() => {
          pointerXRef.current = null;
        }}
        onPointerLeave={() => {
          pointerXRef.current = null;
        }}
      />

      <WebcamPip
        stream={stream}
        cameraStatus={cameraStatus}
        mirrored={mirrorX}
        flipY={flipY}
        playerCount={playerCount}
        motionIntensity={motionIntensity}
        label={playerCount > 1 ? `${playerCount}인 영역 분할 감지` : '좌우 움직임 감지'}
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
