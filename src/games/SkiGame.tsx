import React, { useEffect, useRef, useState } from 'react';
import { GameHud } from '../components/GameHud';
import { WebcamPip } from '../components/WebcamPip';
import { ResultModal } from '../components/ResultModal';
import { CameraStatus, Difficulty, GameResult } from '../types';
import { MotionEngine, PLAYER_COLORS } from '../utils/motionEngine';
import { sound } from '../utils/sound';

interface SkiGameProps {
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

type ObstacleKind = 'tree' | 'snowman' | 'jump_log' | 'duck_arch';

interface Obstacle {
  id: number;
  kind: ObstacleKind;
  laneX: number; // -1 (left) to 1 (right) within a player's lane
  z: number; // 1 (horizon) -> 0 (player)
  hitBy: boolean[];
}

export const SkiGame: React.FC<SkiGameProps> = ({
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
  const [distance, setDistance] = useState(0);
  const [hearts, setHearts] = useState(5);
  const [motionIntensity, setMotionIntensity] = useState(0);
  const [result, setResult] = useState<GameResult | null>(null);
  const [runKey, setRunKey] = useState(0);

  const goalDistance = difficulty === 'easy' ? 250 : difficulty === 'normal' ? 350 : 480;
  const baseSpeed = difficulty === 'easy' ? 0.36 : difficulty === 'normal' ? 0.48 : 0.6;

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

    // Per-player state (1..4 players)
    const playerX = Array(playerCount).fill(0);
    const jumpTimer = Array(playerCount).fill(0);
    const duckTimer = Array(playerCount).fill(0);
    const invulnTimer = Array(playerCount).fill(0);
    const playerHearts = Array(playerCount).fill(5);
    const playerBonus = Array(playerCount).fill(0);
    const bannerText = Array(playerCount).fill('');
    const bannerTimer = Array(playerCount).fill(0);

    let currentDist = 0;
    let nextObsId = 1;
    let spawnCooldown = 0.8;
    let trackPhase = 0;
    let ended = false;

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
      let laneX = (Math.random() - 0.5) * 1.5;
      if (r < 0.26) {
        kind = 'jump_log';
        laneX = (Math.random() - 0.5) * 0.4;
      } else if (r < 0.5) {
        kind = 'duck_arch';
        laneX = (Math.random() - 0.5) * 0.4;
      } else if (r < 0.76) {
        kind = 'snowman';
      }
      obstacles.push({
        id: nextObsId++,
        kind,
        laneX: Math.max(-0.85, Math.min(0.85, laneX)),
        z: 1.0,
        hitBy: Array(playerCount).fill(false),
      });
    };

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const W = canvas.width;
      const H = canvas.height;
      const laneW = W / playerCount;
      const horizonY = H * 0.28;

      const motion = motionEngine.process(playerCount);
      setMotionIntensity(motion.intensity);

      if (!ended) {
        for (let p = 0; p < playerCount; p++) {
          const z = motion.zones[p];
          if (cameraStatus === 'ready' && z && (z.detected || z.intensity > 0.025)) {
            const target = (z.x - 0.5) * 2.1;
            const resp = motion.mode === 'ai' ? 12 : 8;
            playerX[p] += (Math.max(-0.9, Math.min(0.9, target)) - playerX[p]) * Math.min(1, dt * resp);
          }

          if (z?.jumpTriggered && jumpTimer[p] <= 0) {
            jumpTimer[p] = 0.72;
            duckTimer[p] = 0;
            sound.playJump();
          }
          if (z?.duckActive) {
            if (duckTimer[p] <= 0 && jumpTimer[p] <= 0) sound.playDuck();
            duckTimer[p] = 0.25;
          }

          if (jumpTimer[p] > 0) jumpTimer[p] = Math.max(0, jumpTimer[p] - dt);
          if (duckTimer[p] > 0) duckTimer[p] = Math.max(0, duckTimer[p] - dt);
          if (invulnTimer[p] > 0) invulnTimer[p] = Math.max(0, invulnTimer[p] - dt);
          if (bannerTimer[p] > 0) bannerTimer[p] = Math.max(0, bannerTimer[p] - dt);
        }

        // Pointer / keyboard fallback for player 1 (or lane under pointer)
        if (pointerXRef.current !== null) {
          const pIdx = Math.min(playerCount - 1, Math.floor(pointerXRef.current * playerCount));
          const localPtr = pointerXRef.current * playerCount - pIdx;
          const target = (localPtr - 0.5) * 2.0;
          playerX[pIdx] += (Math.max(-0.9, Math.min(0.9, target)) - playerX[pIdx]) * Math.min(1, dt * 10);
        }
        if (keysRef.current.left) playerX[0] = Math.max(-0.9, playerX[0] - dt * 1.6);
        if (keysRef.current.right) playerX[0] = Math.min(0.9, playerX[0] + dt * 1.6);
        if (keysRef.current.jump && jumpTimer[0] <= 0) {
          jumpTimer[0] = 0.72;
          duckTimer[0] = 0;
          sound.playJump();
          keysRef.current.jump = false;
        }
        if (keysRef.current.duck) {
          if (duckTimer[0] <= 0 && jumpTimer[0] <= 0) sound.playDuck();
          duckTimer[0] = 0.25;
        }

        currentDist += dt * (baseSpeed * 42);
        trackPhase += dt * baseSpeed * 12;
        setDistance(Math.floor(currentDist));

        if (currentDist >= goalDistance) {
          ended = true;
          sound.playSuccess();
          const elapsed = Math.round((now - startTime) / 1000);
          if (playerCount === 1) {
            const stars: 1 | 2 | 3 = playerHearts[0] >= 4 ? 3 : playerHearts[0] >= 2 ? 2 : 1;
            setResult({
              success: true,
              title: '결승점 도착! 스키 성공!',
              subtitle: '멋지게 장애물을 피하고 완주했어요!',
              score: Math.floor(currentDist) + playerHearts[0] * 50 + playerBonus[0],
              timeSeconds: elapsed,
              stars,
            });
          } else {
            const finalScores = playerHearts.map(
              (h, i) => Math.floor(currentDist) + h * 50 + playerBonus[i]
            );
            let bestIdx = 0;
            for (let i = 1; i < playerCount; i++) {
              if (finalScores[i] > finalScores[bestIdx]) bestIdx = i;
            }
            const winner = PLAYER_COLORS[bestIdx];
            setResult({
              success: true,
              title: `${winner.emoji} ${winner.name} 스키 우승!`,
              subtitle: finalScores.map((s, i) => `${i + 1}번 ${s}점`).join(' · '),
              score: finalScores[bestIdx],
              timeSeconds: elapsed,
              stars: 3,
            });
          }
        }

        spawnCooldown -= dt;
        if (spawnCooldown <= 0) {
          spawnObstacle();
          spawnCooldown = difficulty === 'easy' ? 1.35 : difficulty === 'normal' ? 1.0 : 0.78;
        }

        for (let i = obstacles.length - 1; i >= 0; i--) {
          const obs = obstacles[i];
          obs.z -= dt * baseSpeed;

          if (obs.z <= 0.15 && obs.z >= 0.04) {
            for (let p = 0; p < playerCount; p++) {
              if (obs.hitBy[p]) continue;
              const dx = Math.abs(obs.laneX - playerX[p]);
              const hitRadius = obs.kind === 'jump_log' || obs.kind === 'duck_arch' ? 0.42 : 0.2;
              if (dx < hitRadius) {
                const dodgedByJump = obs.kind === 'jump_log' && jumpTimer[p] > 0.05;
                const dodgedByDuck = obs.kind === 'duck_arch' && duckTimer[p] > 0.02;

                if (dodgedByJump || dodgedByDuck) {
                  obs.hitBy[p] = true;
                  playerBonus[p] += 20;
                  bannerText[p] = dodgedByJump ? '나이스 점프! +20' : '완벽 엎드리기! +20';
                  bannerTimer[p] = 0.85;
                  sound.playCatch();
                } else if (invulnTimer[p] <= 0) {
                  obs.hitBy[p] = true;
                  playerHearts[p] = Math.max(0, playerHearts[p] - 1);
                  if (playerCount === 1) setHearts(playerHearts[0]);
                  invulnTimer[p] = 1.2;
                  bannerText[p] = '앗! 부딪혔어요!';
                  bannerTimer[p] = 0.85;
                  sound.playHit();

                  if (playerCount === 1 && playerHearts[0] <= 0) {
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
          }

          if (obs.z < -0.15) {
            obstacles.splice(i, 1);
          }
        }
      }

      // === RENDER EACH PLAYER'S SLICE (1..4) ===
      const sorted = [...obstacles].sort((a, b) => b.z - a.z);
      const activePromptObs = sorted.find(
        (obs) => (obs.kind === 'jump_log' || obs.kind === 'duck_arch') && obs.z < 0.72 && obs.z > 0.14
      );

      for (let p = 0; p < playerCount; p++) {
        const sliceX = laneW * p;
        const centerX = sliceX + laneW * 0.5;
        const pInfo = PLAYER_COLORS[p];

        ctx.save();
        ctx.beginPath();
        ctx.rect(sliceX, 0, laneW, H);
        ctx.clip();

        // Sky
        const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
        skyGrad.addColorStop(0, '#7dd3fc');
        skyGrad.addColorStop(1, '#e0f2fe');
        ctx.fillStyle = skyGrad;
        ctx.fillRect(sliceX, 0, laneW, horizonY);

        // Mountains
        ctx.fillStyle = '#cbd5e1';
        ctx.beginPath();
        ctx.moveTo(sliceX, horizonY);
        ctx.lineTo(sliceX + laneW * 0.25, horizonY - H * 0.11);
        ctx.lineTo(sliceX + laneW * 0.55, horizonY);
        ctx.lineTo(sliceX + laneW * 0.8, horizonY - H * 0.12);
        ctx.lineTo(sliceX + laneW, horizonY);
        ctx.closePath();
        ctx.fill();

        // Snow slope
        const slopeGrad = ctx.createLinearGradient(0, horizonY, 0, H);
        slopeGrad.addColorStop(0, '#f8fafc');
        slopeGrad.addColorStop(1, '#e2e8f0');
        ctx.fillStyle = slopeGrad;
        ctx.fillRect(sliceX, horizonY, laneW, H - horizonY);

        // Track lines
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = Math.max(2, laneW * 0.004);
        for (const offset of [-0.35, 0.35]) {
          ctx.beginPath();
          ctx.moveTo(centerX + offset * laneW * 0.06, horizonY);
          ctx.quadraticCurveTo(
            centerX + Math.sin(trackPhase * 0.3) * laneW * 0.04 + offset * laneW * 0.24,
            horizonY + (H - horizonY) * 0.5,
            centerX + offset * laneW * 0.46,
            H
          );
          ctx.stroke();
        }

        // Obstacles in this slice
        const sliceScaleBase = Math.min(1, laneW / 600);
        for (const obs of sorted) {
          const prog = 1 - obs.z;
          const scale = (0.2 + prog * 1.15) * (0.55 + sliceScaleBase * 0.45);
          const screenY = horizonY + Math.pow(prog, 1.35) * (H - horizonY) * 0.92;
          const spread = 0.12 + prog * 0.4;
          const screenX = centerX + obs.laneX * laneW * spread;

          ctx.save();
          ctx.translate(screenX, screenY);
          ctx.scale(scale, scale);

          if (obs.kind === 'tree') {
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
            ctx.fillStyle = '#ef4444';
            ctx.fillRect(-16, -38, 32, 7);
          } else if (obs.kind === 'jump_log') {
            ctx.fillStyle = '#92400e';
            ctx.strokeStyle = '#451a03';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.roundRect(-80, -26, 160, 26, 12);
            ctx.fill();
            ctx.stroke();
          } else if (obs.kind === 'duck_arch') {
            ctx.fillStyle = '#78350f';
            ctx.fillRect(-90, -135, 14, 135);
            ctx.fillRect(76, -135, 14, 135);
            ctx.fillStyle = '#38bdf8';
            ctx.strokeStyle = '#0284c7';
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.roundRect(-95, -145, 190, 44, 14);
            ctx.fill();
            ctx.stroke();
          }

          ctx.restore();
        }

        // Player Skier
        const px = centerX + playerX[p] * laneW * 0.36;
        const py = H * 0.82;
        const jumpOffset = jumpTimer[p] > 0 ? Math.sin((jumpTimer[p] / 0.72) * Math.PI) * H * 0.16 : 0;
        const isDuck = duckTimer[p] > 0;
        const blink = invulnTimer[p] > 0 && Math.floor(invulnTimer[p] * 12) % 2 === 0;

        if (!blink) {
          ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
          ctx.beginPath();
          ctx.ellipse(px, py + 24, 30 - jumpOffset * 0.08, 9, 0, 0, Math.PI * 2);
          ctx.fill();

          ctx.save();
          ctx.translate(px, py - jumpOffset);
          const charScale = Math.min(W / 1100, laneW / 320) * 1.05;
          ctx.scale(charScale, isDuck ? charScale * 0.62 : charScale);

          ctx.fillStyle = '#0284c7';
          ctx.beginPath();
          ctx.roundRect(-26, 6, 14, 38, 6);
          ctx.roundRect(12, 6, 14, 38, 6);
          ctx.fill();

          ctx.strokeStyle = '#475569';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(-30, -15);
          ctx.lineTo(-44, 28);
          ctx.moveTo(30, -15);
          ctx.lineTo(44, 28);
          ctx.stroke();

          ctx.fillStyle = playerCount > 1 ? pInfo.primary : '#38bdf8';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.roundRect(-28, -32, 56, 46, 18);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#d97706';
          ctx.beginPath();
          ctx.arc(-18, -68, 10, 0, Math.PI * 2);
          ctx.arc(18, -68, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(0, -52, 24, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = playerCount > 1 ? pInfo.primary : '#ef4444';
          ctx.beginPath();
          ctx.arc(0, -58, 22, Math.PI, 0);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(0, -82, 8, 0, Math.PI * 2);
          ctx.fill();

          ctx.restore();
        }

        // Player header badge in multi-player
        if (playerCount > 1) {
          const badgeW = Math.min(160, laneW - 14);
          ctx.fillStyle = pInfo.badge;
          ctx.beginPath();
          ctx.roundRect(centerX - badgeW / 2, H * 0.13, badgeW, 38, 19);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = `bold ${playerCount >= 4 ? 16 : 19}px Jua, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(`${pInfo.emoji} ${pInfo.name} ♥${playerHearts[p]}`, centerX, H * 0.13 + 25);
        }

        // Feedback banner per lane
        if (bannerTimer[p] > 0 && bannerText[p]) {
          ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
          ctx.beginPath();
          ctx.roundRect(centerX - 110, H * 0.22, 220, 42, 21);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 20px Jua, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(bannerText[p], centerX, H * 0.22 + 21);
        }

        ctx.restore();
      }

      // Vertical dividers between lanes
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
      }

      // Global Jump / Duck Arrow Prompt
      if (activePromptObs && !ended) {
        const isJump = activePromptObs.kind === 'jump_log';
        ctx.save();
        ctx.translate(W * 0.5, H * 0.42);
        ctx.fillStyle = isJump ? 'rgba(236, 72, 153, 0.92)' : 'rgba(14, 165, 233, 0.92)';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 6;
        ctx.beginPath();
        if (isJump) {
          ctx.moveTo(0, -64);
          ctx.lineTo(48, -12);
          ctx.lineTo(22, -12);
          ctx.lineTo(22, 48);
          ctx.lineTo(-22, 48);
          ctx.lineTo(-22, -12);
          ctx.lineTo(-48, -12);
        } else {
          ctx.moveTo(0, 64);
          ctx.lineTo(48, 12);
          ctx.lineTo(22, 12);
          ctx.lineTo(22, -48);
          ctx.lineTo(-22, -48);
          ctx.lineTo(-22, 12);
          ctx.lineTo(-48, 12);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = `bold ${Math.round(W * 0.022)}px Jua, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(isJump ? '점프!' : '엎드려!', 0, isJump ? 18 : -6);
        ctx.restore();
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
  }, [runKey, playerCount, difficulty, cameraStatus, motionEngine, baseSpeed, goalDistance]);

  return (
    <div className="game-screen">
      <GameHud
        title="1. 스키 게임"
        onBack={onBack}
        scoreLabel="이동 거리"
        scoreValue={`${distance} / ${goalDistance}m`}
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
        label={playerCount > 1 ? `${playerCount}인 영역 분할 감지` : '좌우·점프·엎드려 감지'}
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
