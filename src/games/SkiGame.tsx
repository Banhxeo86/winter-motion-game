import React, { useEffect, useRef, useState } from 'react';
import { GameHud } from '../components/GameHud';
import { WebcamPip } from '../components/WebcamPip';
import { ResultModal } from '../components/ResultModal';
import { CameraStatus, Difficulty, GameResult } from '../types';
import { MotionEngine } from '../utils/motionEngine';
import { sound } from '../utils/sound';

interface SkiGameProps {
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

type ObstacleKind = 'tree' | 'snowman' | 'jump_log' | 'duck_arch';

interface Obstacle {
  id: number;
  kind: ObstacleKind;
  laneX: number; // -1 (left) to 1 (right)
  z: number; // 1 (horizon) -> 0 (player)
  hit?: boolean;
}

export const SkiGame: React.FC<SkiGameProps> = ({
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
  const [distance, setDistance] = useState(0);
  const [hearts, setHearts] = useState(5);
  const [motionIntensity, setMotionIntensity] = useState(0);
  const [result, setResult] = useState<GameResult | null>(null);
  const [runKey, setRunKey] = useState(0);

  const goalDistance = difficulty === 'easy' ? 250 : difficulty === 'normal' ? 350 : 480;
  const baseSpeed = difficulty === 'easy' ? 0.36 : difficulty === 'normal' ? 0.48 : 0.6;

  // Input state refs for keyboard/touch fallback
  const keysRef = useRef<{ left: boolean; right: boolean; jump: boolean; duck: boolean }>({
    left: false,
    right: false,
    jump: false,
    duck: false,
  });
  const pointerXRef = useRef<number | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a') keysRef.current.left = true;
      if (e.key === 'ArrowRight' || e.key === 'd') keysRef.current.right = true;
      if (e.key === 'ArrowUp' || e.key === ' ' || e.key === 'w') keysRef.current.jump = true;
      if (e.key === 'ArrowDown' || e.key === 's') keysRef.current.duck = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a') keysRef.current.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd') keysRef.current.right = false;
      if (e.key === 'ArrowUp' || e.key === ' ' || e.key === 'w') keysRef.current.jump = false;
      if (e.key === 'ArrowDown' || e.key === 's') keysRef.current.duck = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  useEffect(() => {
    setDistance(0);
    setHearts(5);
    setResult(null);
    motionEngine.reset();

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;

    let playerX = 0; // -1 to 1
    let jumpTimer = 0; // > 0 means airborne
    let duckTimer = 0; // > 0 means ducking
    let invulnTimer = 0;
    let currentHearts = 5;
    let currentDist = 0;
    let nextObsId = 1;
    let spawnCooldown = 0.8;
    let trackPhase = 0;
    let ended = false;
    let bannerText = '';
    let bannerTimer = 0;

    const obstacles: Obstacle[] = [];
    const snowflakes = Array.from({ length: 40 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 2 + Math.random() * 3.5,
      s: 0.08 + Math.random() * 0.14,
    }));

    const resize = () => {
      canvas.width = canvas.clientWidth * window.devicePixelRatio;
      canvas.height = canvas.clientHeight * window.devicePixelRatio;
    };
    resize();
    window.addEventListener('resize', resize);

    const spawnObstacle = () => {
      const r = Math.random();
      let kind: ObstacleKind = 'tree';
      let laneX = (Math.random() - 0.5) * 1.6;
      if (r < 0.25) {
        kind = 'jump_log';
        laneX = playerX * 0.5 + (Math.random() - 0.5) * 0.4; // center-ish so player gets to jump!
      } else if (r < 0.48) {
        kind = 'duck_arch';
        laneX = playerX * 0.5 + (Math.random() - 0.5) * 0.4;
      } else if (r < 0.75) {
        kind = 'snowman';
      }
      obstacles.push({
        id: nextObsId++,
        kind,
        laneX: Math.max(-0.85, Math.min(0.85, laneX)),
        z: 1.0,
      });
    };

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const W = canvas.width;
      const H = canvas.height;
      const horizonY = H * 0.28;

      // Process motion
      const motion = motionEngine.process();
      setMotionIntensity(motion.intensity);

      if (!ended) {
        // Horizontal steering
        if (cameraStatus === 'ready' && motion.intensity > 0.025) {
          const target = (motion.x - 0.5) * 2.2;
          playerX += (Math.max(-0.9, Math.min(0.9, target)) - playerX) * Math.min(1, dt * 8);
        }
        if (pointerXRef.current !== null) {
          const target = (pointerXRef.current - 0.5) * 2.0;
          playerX += (Math.max(-0.9, Math.min(0.9, target)) - playerX) * Math.min(1, dt * 10);
        }
        if (keysRef.current.left) playerX = Math.max(-0.9, playerX - dt * 1.6);
        if (keysRef.current.right) playerX = Math.min(0.9, playerX + dt * 1.6);

        // Jump & Duck triggers
        if ((motion.jumpTriggered || keysRef.current.jump) && jumpTimer <= 0) {
          jumpTimer = 0.72;
          duckTimer = 0;
          sound.playJump();
          keysRef.current.jump = false;
        }
        if (motion.duckActive || keysRef.current.duck) {
          if (duckTimer <= 0 && jumpTimer <= 0) sound.playDuck();
          duckTimer = 0.25;
        }

        if (jumpTimer > 0) jumpTimer = Math.max(0, jumpTimer - dt);
        if (duckTimer > 0) duckTimer = Math.max(0, duckTimer - dt);
        if (invulnTimer > 0) invulnTimer = Math.max(0, invulnTimer - dt);
        if (bannerTimer > 0) bannerTimer = Math.max(0, bannerTimer - dt);

        // Progress
        currentDist += dt * (baseSpeed * 42);
        trackPhase += dt * baseSpeed * 12;
        setDistance(Math.floor(currentDist));

        if (currentDist >= goalDistance) {
          ended = true;
          sound.playSuccess();
          const elapsed = Math.round((now - startTime) / 1000);
          const stars: 1 | 2 | 3 = currentHearts >= 4 ? 3 : currentHearts >= 2 ? 2 : 1;
          setResult({
            success: true,
            title: '결승점 도착! 스키 성공!',
            subtitle: '멋지게 장애물을 피하고 완주했어요!',
            score: Math.floor(currentDist) + currentHearts * 50,
            timeSeconds: elapsed,
            stars,
          });
        }

        // Spawn obstacles
        spawnCooldown -= dt;
        if (spawnCooldown <= 0) {
          spawnObstacle();
          spawnCooldown = difficulty === 'easy' ? 1.35 : difficulty === 'normal' ? 1.0 : 0.78;
        }

        // Update obstacles
        for (let i = obstacles.length - 1; i >= 0; i--) {
          const obs = obstacles[i];
          obs.z -= dt * baseSpeed;

          // Collision check near player (z between 0.06 and 0.16)
          if (!obs.hit && obs.z <= 0.15 && obs.z >= 0.04) {
            const dx = Math.abs(obs.laneX - playerX);
            const hitRadius = obs.kind === 'jump_log' || obs.kind === 'duck_arch' ? 0.34 : 0.19;
            if (dx < hitRadius) {
              const dodgedByJump = obs.kind === 'jump_log' && jumpTimer > 0.05;
              const dodgedByDuck = obs.kind === 'duck_arch' && duckTimer > 0.02;

              if (dodgedByJump || dodgedByDuck) {
                obs.hit = true;
                bannerText = dodgedByJump ? '나이스 점프! +20' : '완벽한 엎드리기! +20';
                bannerTimer = 0.9;
                currentDist += 10;
                sound.playCatch();
              } else if (invulnTimer <= 0) {
                obs.hit = true;
                currentHearts = Math.max(0, currentHearts - 1);
                setHearts(currentHearts);
                invulnTimer = 1.2;
                bannerText = '앗! 부딪혔어요!';
                bannerTimer = 0.9;
                sound.playHit();

                if (currentHearts <= 0) {
                  ended = true;
                  sound.playFail();
                  const elapsed = Math.round((now - startTime) / 1000);
                  setResult({
                    success: false,
                    title: '아쉬워요! 다시 도전해볼까요?',
                    subtitle: '장애물을 피해 결승점까지 달려봐요!',
                    score: Math.floor(currentDist),
                    timeSeconds: elapsed,
                    stars: 1,
                  });
                }
              }
            }
          }

          if (obs.z < -0.15) {
            obstacles.splice(i, 1);
          }
        }
      }

      // === RENDER ===
      // Sky
      const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
      skyGrad.addColorStop(0, '#7dd3fc');
      skyGrad.addColorStop(1, '#e0f2fe');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, W, horizonY);

      // Cute clouds
      const drawCloud = (cx: number, cy: number, s: number) => {
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        ctx.beginPath();
        ctx.arc(cx, cy, 26 * s, 0, Math.PI * 2);
        ctx.arc(cx + 28 * s, cy - 8 * s, 32 * s, 0, Math.PI * 2);
        ctx.arc(cx + 56 * s, cy, 24 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#64748b';
        ctx.font = `bold ${Math.round(14 * s)}px sans-serif`;
        ctx.fillText('^ ^', cx + 18 * s, cy);
      };
      drawCloud(W * 0.12, H * 0.1, W / 1100);
      drawCloud(W * 0.75, H * 0.09, W / 1000);

      // Distant mountains
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(0, horizonY);
      ctx.lineTo(W * 0.18, horizonY - H * 0.12);
      ctx.lineTo(W * 0.38, horizonY);
      ctx.lineTo(W * 0.58, horizonY - H * 0.14);
      ctx.lineTo(W * 0.8, horizonY);
      ctx.lineTo(W, horizonY - H * 0.1);
      ctx.lineTo(W, horizonY);
      ctx.closePath();
      ctx.fill();

      // Snow slope
      const slopeGrad = ctx.createLinearGradient(0, horizonY, 0, H);
      slopeGrad.addColorStop(0, '#f8fafc');
      slopeGrad.addColorStop(1, '#e2e8f0');
      ctx.fillStyle = slopeGrad;
      ctx.fillRect(0, horizonY, W, H - horizonY);

      // Perspective ski track lines
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = Math.max(2, W * 0.0025);
      for (const offset of [-0.35, 0.35]) {
        ctx.beginPath();
        ctx.moveTo(W * 0.5 + offset * W * 0.05, horizonY);
        ctx.quadraticCurveTo(
          W * 0.5 + Math.sin(trackPhase * 0.3) * W * 0.04 + offset * W * 0.22,
          horizonY + (H - horizonY) * 0.5,
          W * 0.5 + offset * W * 0.45,
          H
        );
        ctx.stroke();
      }

      // Sort obstacles far to near
      const sorted = [...obstacles].sort((a, b) => b.z - a.z);
      let activePrompt: { kind: ObstacleKind; x: number; y: number } | null = null;

      for (const obs of sorted) {
        const p = 1 - obs.z; // 0 at horizon, 1 at bottom
        const scale = 0.2 + p * 1.15;
        const screenY = horizonY + Math.pow(p, 1.35) * (H - horizonY) * 0.92;
        const spread = 0.12 + p * 0.42;
        const screenX = W * 0.5 + obs.laneX * W * spread;

        if ((obs.kind === 'jump_log' || obs.kind === 'duck_arch') && obs.z < 0.72 && obs.z > 0.14) {
          activePrompt = { kind: obs.kind, x: screenX, y: screenY };
        }

        ctx.save();
        ctx.translate(screenX, screenY);
        ctx.scale(scale, scale);

        if (obs.kind === 'tree') {
          // Pine tree
          ctx.fillStyle = '#78350f';
          ctx.fillRect(-8, -10, 16, 22);
          ctx.fillStyle = '#16a34a';
          ctx.beginPath();
          ctx.moveTo(0, -95);
          ctx.lineTo(-38, -28);
          ctx.lineTo(38, -28);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#22c55e';
          ctx.beginPath();
          ctx.moveTo(0, -115);
          ctx.lineTo(-28, -58);
          ctx.lineTo(28, -58);
          ctx.closePath();
          ctx.fill();
        } else if (obs.kind === 'snowman') {
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, -18, 24, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(0, -52, 17, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          // Carrot nose & eyes
          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.arc(-6, -55, 2.5, 0, Math.PI * 2);
          ctx.arc(6, -55, 2.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#f97316';
          ctx.beginPath();
          ctx.moveTo(0, -51);
          ctx.lineTo(14, -48);
          ctx.lineTo(0, -45);
          ctx.fill();
          // Scarf
          ctx.fillStyle = '#ef4444';
          ctx.fillRect(-16, -38, 32, 7);
        } else if (obs.kind === 'jump_log') {
          // Low wooden log barrier
          ctx.fillStyle = '#92400e';
          ctx.strokeStyle = '#451a03';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.roundRect(-85, -26, 170, 26, 12);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#fef3c7';
          ctx.font = 'bold 16px Jua, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('점프 장애물!', 0, -8);
        } else if (obs.kind === 'duck_arch') {
          // Overhead branch / arch
          ctx.fillStyle = '#78350f';
          ctx.fillRect(-95, -135, 16, 135);
          ctx.fillRect(79, -135, 16, 135);
          ctx.fillStyle = '#38bdf8';
          ctx.strokeStyle = '#0284c7';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.roundRect(-100, -145, 200, 48, 14);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 20px Jua, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('엎드려 통과!', 0, -114);
        }

        ctx.restore();
      }

      // Draw Player (Cute Bear Skier from behind)
      const px = W * 0.5 + playerX * W * 0.36;
      const py = H * 0.82;
      const jumpOffset = jumpTimer > 0 ? Math.sin((jumpTimer / 0.72) * Math.PI) * H * 0.16 : 0;
      const isDuck = duckTimer > 0;
      const blink = invulnTimer > 0 && Math.floor(invulnTimer * 12) % 2 === 0;

      if (!blink) {
        // Shadow
        ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
        ctx.beginPath();
        ctx.ellipse(px, py + 24, 34 - jumpOffset * 0.08, 10, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.translate(px, py - jumpOffset);
        const charScale = (W / 1100) * 1.1;
        ctx.scale(charScale, isDuck ? charScale * 0.62 : charScale);

        // Skis
        ctx.fillStyle = '#0284c7';
        ctx.beginPath();
        ctx.roundRect(-26, 6, 14, 38, 6);
        ctx.roundRect(12, 6, 14, 38, 6);
        ctx.fill();

        // Ski poles
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(-30, -15);
        ctx.lineTo(-44, 28);
        ctx.moveTo(30, -15);
        ctx.lineTo(44, 28);
        ctx.stroke();

        // Bear jacket
        ctx.fillStyle = '#38bdf8';
        ctx.strokeStyle = '#0369a1';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(-28, -32, 56, 46, 18);
        ctx.fill();
        ctx.stroke();

        // Bear head + ears
        ctx.fillStyle = '#d97706';
        ctx.beginPath();
        ctx.arc(-18, -68, 10, 0, Math.PI * 2);
        ctx.arc(18, -68, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, -52, 24, 0, Math.PI * 2);
        ctx.fill();

        // Winter beanie
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(0, -58, 22, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, -82, 8, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
      }

      // Big Arrow Prompt for Jump / Duck (like in the reference video!)
      if (activePrompt && !ended) {
        const isJump = activePrompt.kind === 'jump_log';
        ctx.save();
        ctx.translate(W * 0.5, H * 0.42);
        ctx.fillStyle = isJump ? 'rgba(236, 72, 153, 0.92)' : 'rgba(14, 165, 233, 0.92)';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 6;
        ctx.beginPath();
        if (isJump) {
          ctx.moveTo(0, -68);
          ctx.lineTo(52, -14);
          ctx.lineTo(24, -14);
          ctx.lineTo(24, 52);
          ctx.lineTo(-24, 52);
          ctx.lineTo(-24, -14);
          ctx.lineTo(-52, -14);
        } else {
          ctx.moveTo(0, 68);
          ctx.lineTo(52, 14);
          ctx.lineTo(24, 14);
          ctx.lineTo(24, -52);
          ctx.lineTo(-24, -52);
          ctx.lineTo(-24, 14);
          ctx.lineTo(-52, 14);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = `bold ${Math.round(W * 0.024)}px Jua, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(isJump ? '점프!' : '엎드려!', 0, isJump ? 18 : -6);
        ctx.restore();
      }

      // Feedback banner
      if (bannerTimer > 0 && bannerText) {
        ctx.save();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
        ctx.beginPath();
        ctx.roundRect(W * 0.5 - 150, H * 0.16, 300, 52, 26);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 26px Jua, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(bannerText, W * 0.5, H * 0.16 + 26);
        ctx.restore();
      }

      // Falling snow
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
  }, [runKey, difficulty, cameraStatus, motionEngine, baseSpeed, goalDistance]);

  return (
    <div className="game-screen">
      <GameHud
        title="1. 스키 게임"
        onBack={onBack}
        scoreLabel="이동 거리"
        scoreValue={`${distance} / ${goalDistance}m`}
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
        label="좌우·점프·엎드려 감지"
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
