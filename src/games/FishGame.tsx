import React, { useEffect, useRef, useState } from 'react';
import { GameHud } from '../components/GameHud';
import { WebcamPip } from '../components/WebcamPip';
import { ResultModal } from '../components/ResultModal';
import { CameraStatus, Difficulty, GameResult } from '../types';
import { MotionEngine } from '../utils/motionEngine';
import { sound } from '../utils/sound';

interface FishGameProps {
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

type ItemKind = 'fish' | 'goldfish' | 'ice' | 'boot';

interface FallingItem {
  id: number;
  kind: ItemKind;
  xNorm: number;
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
    setScore(0);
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
    let bearX = 0.5;
    let currentScore = 0;
    let currentHearts = 5;
    let timer = 35;
    let ended = false;
    let spawnCooldown = 0.5;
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
    const spawnInterval = difficulty === 'easy' ? 0.95 : difficulty === 'normal' ? 0.72 : 0.52;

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
      const motion = motionEngine.process();
      setMotionIntensity(motion.intensity);

      if (!ended) {
        timer = Math.max(0, timer - dt);
        setTimeLeft(Math.ceil(timer));

        if (timer <= 0) {
          ended = true;
          sound.playSuccess();
          setResult({
            success: true,
            title: '물고기 잡기 대성공!',
            subtitle: '바구니에 맛있는 물고기를 가득 담았어요!',
            score: currentScore,
            timeSeconds: 35,
            stars: currentScore >= 180 ? 3 : currentScore >= 90 ? 2 : 1,
          });
        }

        // Bear steering
        if (cameraStatus === 'ready' && motion.intensity > 0.025) {
          bearX += (Math.max(0.08, Math.min(0.92, motion.x)) - bearX) * Math.min(1, dt * 8);
        }
        if (pointerXRef.current !== null) {
          bearX +=
            (Math.max(0.08, Math.min(0.92, pointerXRef.current)) - bearX) * Math.min(1, dt * 12);
        }
        if (keysRef.current.left) bearX = Math.max(0.08, bearX - dt * 0.75);
        if (keysRef.current.right) bearX = Math.min(0.92, bearX + dt * 0.75);

        // Spawn falling items
        spawnCooldown -= dt;
        if (spawnCooldown <= 0) {
          const r = Math.random();
          let kind: ItemKind = 'fish';
          if (r < 0.14) kind = 'goldfish';
          else if (r < 0.34) kind = Math.random() < 0.5 ? 'ice' : 'boot';

          items.push({
            id: nextId++,
            kind,
            xNorm: 0.1 + Math.random() * 0.8,
            yNorm: -0.05,
            speed: fallBase + Math.random() * 0.12,
            rot: (Math.random() - 0.5) * 0.4,
          });
          spawnCooldown = spawnInterval;
        }

        // Update items & basket collision
        const basketY = 0.78;
        for (let i = items.length - 1; i >= 0; i--) {
          const it = items[i];
          it.yNorm += it.speed * dt;

          if (Math.abs(it.yNorm - basketY) < 0.065 && Math.abs(it.xNorm - bearX) < 0.09) {
            if (it.kind === 'fish' || it.kind === 'goldfish') {
              const pts = it.kind === 'goldfish' ? 30 : 10;
              currentScore += pts;
              setScore(currentScore);
              if (it.kind === 'goldfish') sound.playBonus();
              else sound.playCatch();

              floats.push({
                x: it.xNorm * W,
                y: basketY * H - 40,
                text: `+${pts}`,
                color: it.kind === 'goldfish' ? '#eab308' : '#0284c7',
                timer: 0.8,
              });
            } else {
              currentHearts = Math.max(0, currentHearts - 1);
              setHearts(currentHearts);
              sound.playHit();
              floats.push({
                x: it.xNorm * W,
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
                  score: currentScore,
                  timeSeconds: Math.round(35 - timer),
                  stars: 1,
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
      // Sky & icy horizon
      const skyGrad = ctx.createLinearGradient(0, 0, 0, H * 0.65);
      skyGrad.addColorStop(0, '#7dd3fc');
      skyGrad.addColorStop(1, '#e0f2fe');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, W, H * 0.65);

      // Mountains
      ctx.fillStyle = '#bae6fd';
      ctx.beginPath();
      ctx.moveTo(0, H * 0.65);
      ctx.lineTo(W * 0.22, H * 0.45);
      ctx.lineTo(W * 0.45, H * 0.65);
      ctx.lineTo(W * 0.7, H * 0.42);
      ctx.lineTo(W, H * 0.65);
      ctx.closePath();
      ctx.fill();

      // Frozen lake floor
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

      // Draw falling items
      for (const it of items) {
        const ix = it.xNorm * W;
        const iy = it.yNorm * H;
        ctx.save();
        ctx.translate(ix, iy);
        ctx.rotate(it.rot);
        ctx.font = `${Math.round(Math.min(W, H) * 0.07)}px sans-serif`;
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

      // Draw Polar Bear + Basket
      const bx = bearX * W;
      const by = H * 0.8;
      const s = Math.min(W, H) / 720;

      ctx.save();
      ctx.translate(bx, by);
      ctx.scale(s, s);

      // Bear ears & head
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#94a3b8';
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

      // Eyes & nose
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(-12, -40, 4, 0, Math.PI * 2);
      ctx.arc(12, -40, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(0, -30, 6, 4, 0, 0, Math.PI * 2);
      ctx.fill();

      // Woven basket
      ctx.fillStyle = '#d97706';
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(-62, -10, 124, 52, [6, 6, 20, 20]);
      ctx.fill();
      ctx.stroke();

      // Basket weave lines
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-58, 10);
      ctx.lineTo(58, 10);
      ctx.moveTo(-54, 26);
      ctx.lineTo(54, 26);
      ctx.stroke();

      ctx.restore();

      // Floating score text
      for (let i = floats.length - 1; i >= 0; i--) {
        const fl = floats[i];
        fl.timer -= dt;
        fl.y -= dt * 45;
        ctx.save();
        ctx.globalAlpha = Math.max(0, fl.timer);
        ctx.font = 'bold 28px Jua, sans-serif';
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
  }, [runKey, difficulty, cameraStatus, motionEngine]);

  return (
    <div className="game-screen">
      <GameHud
        title="4. 물고기 받기"
        onBack={onBack}
        scoreLabel="점수"
        scoreValue={`${score}점`}
        centerLabel="남은 시간"
        centerValue={`${timeLeft}초`}
        hearts={hearts}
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
        motionIntensity={motionIntensity}
        label="좌우 움직임 감지"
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
