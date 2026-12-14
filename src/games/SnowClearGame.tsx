import React, { useEffect, useRef, useState } from 'react';
import { Users } from 'lucide-react';
import { GameHud } from '../components/GameHud';
import { ResultModal } from '../components/ResultModal';
import { CameraStatus, Difficulty, GameResult } from '../types';
import { MotionEngine, PLAYER_COLORS } from '../utils/motionEngine';
import { sound } from '../utils/sound';

interface SnowClearGameProps {
  motionEngine: MotionEngine;
  stream: MediaStream | null;
  cameraStatus: CameraStatus;
  difficulty: Difficulty;
  playerCount: number;
  onChangePlayerCount: (n: number) => void;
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

export const SnowClearGame: React.FC<SnowClearGameProps> = ({
  motionEngine,
  stream,
  cameraStatus,
  difficulty,
  playerCount,
  onChangePlayerCount,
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
  const bgVideoRef = useRef<HTMLVideoElement | null>(null);
  const [zonePcts, setZonePcts] = useState<number[]>(() => Array(playerCount).fill(0));
  const [totalPct, setTotalPct] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<GameResult | null>(null);
  const [runKey, setRunKey] = useState(0);

  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());

  useEffect(() => {
    if (bgVideoRef.current && stream) {
      bgVideoRef.current.srcObject = stream;
      bgVideoRef.current.play().catch(() => {});
    }
  }, [stream]);

  useEffect(() => {
    setZonePcts(Array(playerCount).fill(0));
    setTotalPct(0);
    setElapsed(0);
    setResult(null);
    motionEngine.reset();

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cols = motionEngine.cols; // 32
    const rows = motionEngine.rows; // 18
    const snow = new Float32Array(cols * rows).fill(1.0);
    const targetPct = 92;
    const clearPower = difficulty === 'easy' ? 0.55 : difficulty === 'normal' ? 0.42 : 0.3;

    const particles: { x: number; y: number; vx: number; vy: number; life: number }[] = [];

    let animId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;
    let ended = false;
    let lastSoundTime = 0;
    let liveZonePcts = Array(playerCount).fill(0);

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
      const motion = motionEngine.process(playerCount);

      if (!ended) {
        const sec = Math.floor((now - startTime) / 1000);
        setElapsed(sec);

        let clearedAny = false;

        // Webcam motion clearing
        if (cameraStatus === 'ready') {
          for (let gy = 0; gy < rows; gy++) {
            for (let gx = 0; gx < cols; gx++) {
              const idx = gy * cols + gx;
              const m = motion.grid[idx];
              if (m > 0.14 && snow[idx] > 0) {
                snow[idx] = Math.max(0, snow[idx] - m * clearPower * 2.2);
                clearedAny = true;
                if (Math.random() < 0.08 && particles.length < 120) {
                  particles.push({
                    x: ((gx + 0.5) / cols) * W,
                    y: ((gy + 0.5) / rows) * H,
                    vx: (Math.random() - 0.5) * 140,
                    vy: -40 - Math.random() * 80,
                    life: 0.6,
                  });
                }
              }
            }
          }
        }

        // Multi-touch fallback
        for (const ptr of activePointersRef.current.values()) {
          const px = ptr.x * cols;
          const py = ptr.y * rows;
          for (let gy = 0; gy < rows; gy++) {
            for (let gx = 0; gx < cols; gx++) {
              const dist = Math.hypot(gx + 0.5 - px, gy + 0.5 - py);
              if (dist < 2.6) {
                const idx = gy * cols + gx;
                if (snow[idx] > 0) {
                  snow[idx] = Math.max(0, snow[idx] - 0.45);
                  clearedAny = true;
                  if (Math.random() < 0.15 && particles.length < 120) {
                    particles.push({
                      x: ((gx + 0.5) / cols) * W,
                      y: ((gy + 0.5) / rows) * H,
                      vx: (Math.random() - 0.5) * 160,
                      vy: -50 - Math.random() * 80,
                      life: 0.55,
                    });
                  }
                }
              }
            }
          }
        }

        if (clearedAny && now - lastSoundTime > 220) {
          sound.playPop();
          lastSoundTime = now;
        }

        // Compute per-zone progress (1..4 zones)
        const sums = Array(playerCount).fill(0);
        const counts = Array(playerCount).fill(0);
        let allSum = 0;

        for (let gy = 0; gy < rows; gy++) {
          for (let gx = 0; gx < cols; gx++) {
            const cleared = 1 - snow[gy * cols + gx];
            const zi = Math.min(playerCount - 1, Math.floor((gx / cols) * playerCount));
            sums[zi] += cleared;
            counts[zi] += 1;
            allSum += cleared;
          }
        }

        liveZonePcts = sums.map((s, i) => Math.round((s / Math.max(1, counts[i])) * 100));
        const overall = Math.round((allSum / (cols * rows)) * 100);
        setZonePcts(liveZonePcts);
        setTotalPct(overall);

        if (playerCount === 1 && overall >= targetPct) {
          ended = true;
          sound.playSuccess();
          const finalSec = Math.max(1, Math.round((now - startTime) / 1000));
          setResult({
            success: true,
            title: '제설 성공!',
            subtitle: `${finalSec}초 만에 쌓인 눈을 모두 치웠어요!`,
            score: Math.max(100, 400 - finalSec * 8),
            timeSeconds: finalSec,
            stars: finalSec <= 15 ? 3 : finalSec <= 25 ? 2 : 1,
          });
        } else if (playerCount > 1) {
          const winnerIdx = liveZonePcts.findIndex((p) => p >= targetPct);
          if (winnerIdx !== -1) {
            ended = true;
            sound.playSuccess();
            const finalSec = Math.max(1, Math.round((now - startTime) / 1000));
            const pInfo = PLAYER_COLORS[winnerIdx];
            setResult({
              success: true,
              title: `${pInfo.emoji} ${pInfo.name} 승리!`,
              subtitle: `${playerCount}인 대결 완료! (${finalSec}초 기록)`,
              score: liveZonePcts[winnerIdx] * 3,
              timeSeconds: finalSec,
              stars: 3,
            });
          }
        }
      }

      // === RENDER ===
      ctx.clearRect(0, 0, W, H);

      if (cameraStatus === 'ready' && bgVideoRef.current && bgVideoRef.current.readyState >= 2) {
        ctx.save();
        ctx.translate(motionEngine.mirrored ? W : 0, motionEngine.flipY ? H : 0);
        ctx.scale(motionEngine.mirrored ? -1 : 1, motionEngine.flipY ? -1 : 1);
        ctx.drawImage(bgVideoRef.current, 0, 0, W, H);
        ctx.restore();
      } else {
        const bg = ctx.createLinearGradient(0, 0, 0, H);
        bg.addColorStop(0, '#bae6fd');
        bg.addColorStop(1, '#f0f9ff');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);

        ctx.font = `${Math.round(Math.min(W, H) * 0.24)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('🏡', W * 0.3, H * 0.55);
        ctx.fillText('⛄', W * 0.7, H * 0.58);
        ctx.font = `bold ${Math.round(W * 0.032)}px Jua, sans-serif`;
        ctx.fillStyle = '#0369a1';
        ctx.fillText('눈을 치우면 겨울 마을이 나타나요!', W * 0.5, H * 0.28);
      }

      // Draw frosted snow cells
      const cellW = W / cols;
      const cellH = H / rows;
      for (let gy = 0; gy < rows; gy++) {
        for (let gx = 0; gx < cols; gx++) {
          const val = snow[gy * cols + gx];
          if (val > 0.03) {
            ctx.fillStyle = `rgba(241, 248, 255, ${0.93 * val})`;
            ctx.fillRect(gx * cellW - 0.5, gy * cellH - 0.5, cellW + 1, cellH + 1);
          }
        }
      }

      // Multi-player vertical dividers & badges (2~4인)
      if (playerCount > 1) {
        const sliceW = W / playerCount;
        ctx.save();
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
        ctx.lineWidth = 4;
        ctx.setLineDash([14, 10]);
        for (let i = 1; i < playerCount; i++) {
          ctx.beginPath();
          ctx.moveTo(sliceW * i, 0);
          ctx.lineTo(sliceW * i, H);
          ctx.stroke();
        }
        ctx.restore();

        for (let i = 0; i < playerCount; i++) {
          const pInfo = PLAYER_COLORS[i];
          const cx = sliceW * (i + 0.5);
          const badgeW = Math.min(180, sliceW - 20);
          ctx.save();
          ctx.fillStyle = pInfo.badge;
          ctx.beginPath();
          ctx.roundRect(cx - badgeW / 2, H * 0.16, badgeW, 44, 22);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = `bold ${playerCount >= 4 ? 19 : 23}px Jua, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(`${pInfo.emoji} ${pInfo.name}: ${liveZonePcts[i]}%`, cx, H * 0.16 + 30);
          ctx.restore();
        }
      }

      // Draw live AI hand snow-wipe cursors
      for (const h of motion.allHands) {
        const hx = h.x * W;
        const hy = h.y * H;
        const pInfo = PLAYER_COLORS[h.zoneIdx % PLAYER_COLORS.length];
        ctx.save();
        ctx.strokeStyle = pInfo.primary;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(hx, hy, 24, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.font = '22px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('✨', hx, hy);
        ctx.restore();
      }

      // Snow puff particles
      ctx.fillStyle = '#ffffff';
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 220 * dt;
        p.life -= dt;
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
        ctx.fill();
        if (p.life <= 0) particles.splice(i, 1);
      }
      ctx.globalAlpha = 1;

      animId = requestAnimationFrame(loop);
    };

    animId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
    };
  }, [runKey, playerCount, difficulty, cameraStatus, motionEngine]);

  return (
    <div className="game-screen">
      <video ref={bgVideoRef} muted playsInline style={{ display: 'none' }} />

      <GameHud
        title="3. 제설 대작전"
        onBack={onBack}
        scoreLabel={playerCount === 1 ? '제설률' : `${playerCount}인 대결`}
        scoreValue={playerCount === 1 ? `${totalPct}%` : zonePcts.map((p, i) => `${i + 1}번 ${p}%`).join(' · ')}
        centerLabel="경과 시간"
        centerValue={`${elapsed}초`}
        sfxEnabled={sfxEnabled}
        bgmEnabled={bgmEnabled}
        onToggleSfx={onToggleSfx}
        onToggleBgm={onToggleBgm}
        mirrorX={mirrorX}
        flipY={flipY}
        onToggleMirrorX={onToggleMirrorX}
        onToggleFlipY={onToggleFlipY}
      />

      {/* 1~4인 인원 선택 바 */}
      <div className="mode-toggle-bar">
        <Users size={18} style={{ color: '#475569', marginLeft: 8 }} />
        {[1, 2, 3, 4].map((n) => (
          <button
            key={n}
            className={`mode-pill ${playerCount === n ? 'active' : ''}`}
            onClick={() => {
              sound.playClick();
              onChangePlayerCount(n);
              setRunKey((k) => k + 1);
            }}
          >
            <span>{n}인</span>
          </button>
        ))}
      </div>

      <canvas
        ref={canvasRef}
        className="game-canvas"
        onPointerDown={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          activePointersRef.current.set(e.pointerId, {
            x: (e.clientX - rect.left) / rect.width,
            y: (e.clientY - rect.top) / rect.height,
          });
        }}
        onPointerMove={(e) => {
          if (!activePointersRef.current.has(e.pointerId)) return;
          const rect = e.currentTarget.getBoundingClientRect();
          activePointersRef.current.set(e.pointerId, {
            x: (e.clientX - rect.left) / rect.width,
            y: (e.clientY - rect.top) / rect.height,
          });
        }}
        onPointerUp={(e) => {
          activePointersRef.current.delete(e.pointerId);
        }}
        onPointerCancel={(e) => {
          activePointersRef.current.delete(e.pointerId);
        }}
        onPointerLeave={(e) => {
          activePointersRef.current.delete(e.pointerId);
        }}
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
