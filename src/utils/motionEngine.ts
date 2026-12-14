// Hybrid Precision AI Pose + Frame-Differencing Motion Engine
// Primary: MediaPipe PoseLandmarker (up to 4 simultaneous players, exact body center, jump, crouch, and hand coordinates)
// Fallback: Offline frame-differencing while AI loads or if network blocks CDN.

import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';

export interface Point2D {
  x: number;
  y: number;
}

export interface ZoneMotion {
  /** True when AI PoseLandmarker is actively locked onto a person in this zone */
  detected: boolean;
  /** Normalized horizontal center of body WITHIN this zone (0 = zone left, 1 = zone right) */
  x: number;
  /** Normalized vertical shoulder/body height (0 = top, 1 = bottom) */
  y: number;
  /** Motion/activity intensity in this zone (0..1) */
  intensity: number;
  /** True on jump (or raising both hands high) */
  jumpTriggered: boolean;
  /** True while crouching/ducking below standing baseline */
  duckActive: boolean;
  /** Exact normalized screen coordinates (0..1) of this player's hands */
  hands: Point2D[];
  /** Key skeleton points (normalized 0..1 screen coords) for visual feedback */
  skeleton: Point2D[];
}

export interface MotionFrame {
  mode: 'ai' | 'fallback';
  x: number;
  y: number;
  intensity: number;
  jumpTriggered: boolean;
  duckActive: boolean;
  grid: Float32Array;
  cols: number;
  rows: number;
  zones: ZoneMotion[];
  /** All detected hands across all players (normalized 0..1 screen coords) */
  allHands: { x: number; y: number; zoneIdx: number }[];
}

export type PoseStatus = 'loading' | 'ready' | 'fallback';

export const PLAYER_COLORS = [
  { name: '1번', emoji: '🔵', primary: '#2563eb', light: '#dbeafe', badge: 'rgba(37, 99, 235, 0.9)' },
  { name: '2번', emoji: '🔴', primary: '#dc2626', light: '#fee2e2', badge: 'rgba(220, 38, 38, 0.9)' },
  { name: '3번', emoji: '🟢', primary: '#16a34a', light: '#dcfce7', badge: 'rgba(22, 163, 74, 0.9)' },
  { name: '4번', emoji: '🟡', primary: '#d97706', light: '#fef3c7', badge: 'rgba(217, 119, 6, 0.9)' },
];

export class MotionEngine {
  public video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private prevData: Uint8ClampedArray | null = null;
  private readonly width = 160;
  private readonly height = 90;
  public readonly cols = 32;
  public readonly rows = 18;
  private grid: Float32Array;

  // MediaPipe PoseLandmarker
  private landmarker: PoseLandmarker | null = null;
  public poseStatus: PoseStatus = 'loading';
  private onStatusChange?: (status: PoseStatus) => void;
  private lastVideoTime = -1;
  private lastPoseResult: ReturnType<PoseLandmarker['detectForVideo']> | null = null;

  // Smoothed state
  private smoothX = 0.5;
  private smoothY = 0.5;
  private prevSmoothY = 0.5;
  private prevTopIntensity = 0;
  private lastJumpTime = 0;

  // Per-zone state (up to 4 simultaneous players)
  private zSmoothX = [0.5, 0.5, 0.5, 0.5];
  private zSmoothY = [0.5, 0.5, 0.5, 0.5];
  private zBaselineY = [0.45, 0.45, 0.45, 0.45];
  private zBaselineInit = [false, false, false, false];
  private zPrevJumping = [false, false, false, false];
  private zPrevSmoothY = [0.5, 0.5, 0.5, 0.5];
  private zPrevTop = [0, 0, 0, 0];
  private zLastJump = [0, 0, 0, 0];

  public sensitivity = 28;
  public mirrored = false;
  public flipY = false;

  constructor(onStatusChange?: (status: PoseStatus) => void) {
    this.onStatusChange = onStatusChange;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    const context = this.canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Could not create 2D context for MotionEngine');
    this.ctx = context;
    this.grid = new Float32Array(this.cols * this.rows);

    this.initPoseLandmarker();
  }

  private async initPoseLandmarker() {
    try {
      const vision = await FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm'
      );
      const modelUrl =
        'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
      try {
        this.landmarker = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: modelUrl, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numPoses: 4,
          minPoseDetectionConfidence: 0.45,
          minPosePresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
        });
      } catch {
        // Fallback to CPU delegate if WebGL/GPU fails on older smartboard OPS
        this.landmarker = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: modelUrl, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numPoses: 4,
          minPoseDetectionConfidence: 0.45,
          minPosePresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
        });
      }
      this.poseStatus = 'ready';
      this.onStatusChange?.('ready');
    } catch {
      this.poseStatus = 'fallback';
      this.onStatusChange?.('fallback');
    }
  }

  attachVideo(video: HTMLVideoElement | null) {
    this.video = video;
    this.prevData = null;
    this.lastVideoTime = -1;
  }

  reset() {
    this.prevData = null;
    this.smoothX = 0.5;
    this.smoothY = 0.5;
    this.prevSmoothY = 0.5;
    this.zSmoothX.fill(0.5);
    this.zSmoothY.fill(0.5);
    this.zBaselineInit.fill(false);
    this.zPrevJumping.fill(false);
    this.zPrevSmoothY.fill(0.5);
    this.zPrevTop.fill(0);
    this.zLastJump.fill(0);
    this.grid.fill(0);
  }

  private mapX(nx: number): number {
    return this.mirrored ? 1 - nx : nx;
  }

  private mapY(ny: number): number {
    return this.flipY ? 1 - ny : ny;
  }

  process(zoneCount = 1): MotionFrame {
    const count = Math.max(1, Math.min(4, zoneCount));
    const emptyZones: ZoneMotion[] = Array.from({ length: count }, (_, i) => ({
      detected: false,
      x: this.zSmoothX[i],
      y: this.zSmoothY[i],
      intensity: 0,
      jumpTriggered: false,
      duckActive: false,
      hands: [],
      skeleton: [],
    }));

    const empty: MotionFrame = {
      mode: this.landmarker ? 'ai' : 'fallback',
      x: this.smoothX,
      y: this.smoothY,
      intensity: 0,
      jumpTriggered: false,
      duckActive: false,
      grid: this.grid,
      cols: this.cols,
      rows: this.rows,
      zones: emptyZones,
      allHands: [],
    };

    if (!this.video || this.video.readyState < 2 || this.video.videoWidth === 0) {
      return empty;
    }

    // Always update lightweight frame-differencing grid (great for SnowClear body sweep + fallback)
    this.ctx.save();
    this.ctx.translate(this.mirrored ? this.width : 0, this.flipY ? this.height : 0);
    this.ctx.scale(this.mirrored ? -1 : 1, this.flipY ? -1 : 1);
    this.ctx.drawImage(this.video, 0, 0, this.width, this.height);
    this.ctx.restore();

    const frame = this.ctx.getImageData(0, 0, this.width, this.height).data;
    if (!this.prevData) {
      this.prevData = new Uint8ClampedArray(frame);
      return empty;
    }

    this.grid.fill(0);
    const cellW = this.width / this.cols;
    const cellH = this.height / this.rows;
    const pixelsPerCell = cellW * cellH;
    const zoneW = this.width / count;

    let sumX = 0;
    let sumY = 0;
    let activePixels = 0;
    let topActive = 0;
    let bottomActive = 0;

    const zSumX = [0, 0, 0, 0];
    const zSumY = [0, 0, 0, 0];
    const zActive = [0, 0, 0, 0];
    const zTop = [0, 0, 0, 0];
    const zBottom = [0, 0, 0, 0];

    for (let y = 0; y < this.height; y++) {
      const rowOffset = y * this.width;
      const gy = Math.min(this.rows - 1, Math.floor(y / cellH));
      const isTop = y < this.height * 0.35;
      const isBottom = y > this.height * 0.62;

      for (let x = 0; x < this.width; x++) {
        const idx = (rowOffset + x) * 4;
        const dr = Math.abs(frame[idx] - this.prevData[idx]);
        const dg = Math.abs(frame[idx + 1] - this.prevData[idx + 1]);
        const db = Math.abs(frame[idx + 2] - this.prevData[idx + 2]);
        const diff = (dr + dg + db) / 3;

        if (diff > this.sensitivity) {
          activePixels++;
          sumX += x;
          sumY += y;

          const gx = Math.min(this.cols - 1, Math.floor(x / cellW));
          this.grid[gy * this.cols + gx] += 1 / pixelsPerCell;

          if (isTop) topActive++;
          if (isBottom) bottomActive++;

          const zi = Math.min(count - 1, Math.floor(x / zoneW));
          zActive[zi]++;
          zSumX[zi] += x - zi * zoneW;
          zSumY[zi] += y;
          if (isTop) zTop[zi]++;
          if (isBottom) zBottom[zi]++;
        }
      }
    }

    this.prevData.set(frame);

    const totalPixels = this.width * this.height;
    const rawIntensity = Math.min(1, activePixels / (totalPixels * 0.25));
    const now = performance.now();

    // === PRIMARY: AI POSE LANDMARKER (Pinpoint body + hand tracking) ===
    if (this.landmarker) {
      if (this.video.currentTime !== this.lastVideoTime) {
        this.lastVideoTime = this.video.currentTime;
        try {
          this.lastPoseResult = this.landmarker.detectForVideo(this.video, now);
        } catch {
          // Ignore transient video timestamp errors
        }
      }

      const poses = this.lastPoseResult?.landmarks || [];
      const zones: ZoneMotion[] = Array.from({ length: count }, (_, i) => ({
        detected: false,
        x: this.zSmoothX[i],
        y: this.zSmoothY[i],
        intensity: Math.min(1, zActive[i] / ((totalPixels / count) * 0.25)),
        jumpTriggered: false,
        duckActive: false,
        hands: [],
        skeleton: [],
      }));
      const allHands: { x: number; y: number; zoneIdx: number }[] = [];

      for (const lm of poses) {
        if (!lm || lm.length < 25) continue;
        const nose = lm[0];
        const lShoulder = lm[11];
        const rShoulder = lm[12];
        const lWrist = lm[15];
        const rWrist = lm[16];
        const lIndex = lm[19];
        const rIndex = lm[20];

        const centerX = this.mapX((lShoulder.x + rShoulder.x) * 0.5);
        const shoulderY = this.mapY((lShoulder.y + rShoulder.y) * 0.5);
        const noseY = this.mapY(nose.y);

        const clampedX = Math.max(0.001, Math.min(0.999, centerX));
        const zi = Math.min(count - 1, Math.floor(clampedX * count));
        const localX = Math.max(0, Math.min(1, clampedX * count - zi));

        // Fast, jitter-free EMA smoothing
        this.zSmoothX[zi] = this.zSmoothX[zi] * 0.52 + localX * 0.48;
        this.zSmoothY[zi] = this.zSmoothY[zi] * 0.55 + shoulderY * 0.45;

        // Adaptive standing baseline calibration per player
        if (!this.zBaselineInit[zi]) {
          this.zBaselineY[zi] = shoulderY;
          this.zBaselineInit[zi] = true;
        } else {
          const diffFromBase = shoulderY - this.zBaselineY[zi];
          // Slowly track gradual posture shifts when standing normally
          if (Math.abs(diffFromBase) < 0.06) {
            this.zBaselineY[zi] = this.zBaselineY[zi] * 0.985 + shoulderY * 0.015;
          }
        }

        // Exact hand coordinates (prefer index finger if visible, else wrist)
        const hands: Point2D[] = [];
        const addHand = (pt: typeof lWrist) => {
          if (pt && (pt.visibility ?? 1) > 0.35) {
            const hx = Math.max(0, Math.min(1, this.mapX(pt.x)));
            const hy = Math.max(0, Math.min(1, this.mapY(pt.y)));
            hands.push({ x: hx, y: hy });
            allHands.push({ x: hx, y: hy, zoneIdx: zi });
            // Boost motion grid around hands so SnowClear & Snowball respond crisply
            const gx = Math.min(this.cols - 1, Math.floor(hx * this.cols));
            const gy = Math.min(this.rows - 1, Math.floor(hy * this.rows));
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                const nx = gx + dx;
                const ny = gy + dy;
                if (nx >= 0 && nx < this.cols && ny >= 0 && ny < this.rows) {
                  this.grid[ny * this.cols + nx] = Math.max(this.grid[ny * this.cols + nx], 0.85);
                }
              }
            }
          }
        };
        addHand((lIndex?.visibility ?? 0) > 0.4 ? lIndex : lWrist);
        addHand((rIndex?.visibility ?? 0) > 0.4 ? rIndex : rWrist);

        // Jump: shoulders rise clearly above baseline OR both hands raised above head
        const lwY = this.mapY(lWrist.y);
        const rwY = this.mapY(rWrist.y);
        const bothHandsUp =
          (lWrist.visibility ?? 1) > 0.4 &&
          (rWrist.visibility ?? 1) > 0.4 &&
          lwY < noseY - 0.04 &&
          rwY < noseY - 0.04;
        const bodyJumped = this.zSmoothY[zi] < this.zBaselineY[zi] - 0.055;
        const isJumpingNow = bodyJumped || bothHandsUp;
        const jumpTriggered =
          isJumpingNow && !this.zPrevJumping[zi] && now - this.zLastJump[zi] > 550;
        if (jumpTriggered) this.zLastJump[zi] = now;
        this.zPrevJumping[zi] = isJumpingNow;

        // Duck: shoulders drop clearly below standing baseline
        const duckActive = this.zSmoothY[zi] > this.zBaselineY[zi] + 0.075;

        const keyIndices = [0, 11, 12, 13, 14, 15, 16, 23, 24];
        const skeleton: Point2D[] = keyIndices
          .filter((idx) => lm[idx] && (lm[idx].visibility ?? 1) > 0.35)
          .map((idx) => ({ x: this.mapX(lm[idx].x), y: this.mapY(lm[idx].y) }));

        zones[zi] = {
          detected: true,
          x: this.zSmoothX[zi],
          y: this.zSmoothY[zi],
          intensity: Math.max(0.35, zones[zi].intensity),
          jumpTriggered,
          duckActive,
          hands,
          skeleton,
        };
      }

      const primary = zones[0];
      return {
        mode: 'ai',
        x: primary.x,
        y: primary.y,
        intensity: poses.length > 0 ? Math.max(0.4, rawIntensity) : rawIntensity,
        jumpTriggered: primary.jumpTriggered,
        duckActive: primary.duckActive,
        grid: this.grid,
        cols: this.cols,
        rows: this.rows,
        zones,
        allHands,
      };
    }

    // === FALLBACK: Frame Differencing ===
    if (activePixels > 30) {
      const targetX = sumX / activePixels / this.width;
      const targetY = sumY / activePixels / this.height;
      this.prevSmoothY = this.smoothY;
      this.smoothX = this.smoothX * 0.7 + targetX * 0.3;
      this.smoothY = this.smoothY * 0.7 + targetY * 0.3;
    }

    const topIntensity = topActive / (totalPixels * 0.35);
    const upwardCentroidShift = this.prevSmoothY - this.smoothY;
    const jumpTriggered =
      ((topIntensity > 0.06 && topIntensity - this.prevTopIntensity > 0.025) ||
        (activePixels > 45 && upwardCentroidShift > 0.055 && this.smoothY < 0.45)) &&
      now - this.lastJumpTime > 600;
    if (jumpTriggered) this.lastJumpTime = now;
    this.prevTopIntensity = topIntensity;

    const bottomIntensity = bottomActive / (totalPixels * 0.38);
    const duckActive =
      (activePixels > 50 && this.smoothY > 0.62) ||
      (bottomIntensity > 0.08 && topIntensity < 0.03);

    const zoneTotalPixels = totalPixels / count;
    const minZonePixels = Math.max(12, Math.floor(30 / count));
    const zones: ZoneMotion[] = [];

    for (let i = 0; i < count; i++) {
      const zInt = Math.min(1, zActive[i] / (zoneTotalPixels * 0.25));
      if (zActive[i] > minZonePixels) {
        const tx = zSumX[i] / zActive[i] / zoneW;
        const ty = zSumY[i] / zActive[i] / this.height;
        this.zPrevSmoothY[i] = this.zSmoothY[i];
        this.zSmoothX[i] = this.zSmoothX[i] * 0.68 + tx * 0.32;
        this.zSmoothY[i] = this.zSmoothY[i] * 0.68 + ty * 0.32;
      }

      const zTopInt = zTop[i] / (zoneTotalPixels * 0.35);
      const zUpShift = this.zPrevSmoothY[i] - this.zSmoothY[i];
      const zJump =
        ((zTopInt > 0.06 && zTopInt - this.zPrevTop[i] > 0.025) ||
          (zActive[i] > minZonePixels + 8 && zUpShift > 0.055 && this.zSmoothY[i] < 0.45)) &&
        now - this.zLastJump[i] > 600;
      if (zJump) this.zLastJump[i] = now;
      this.zPrevTop[i] = zTopInt;

      const zBotInt = zBottom[i] / (zoneTotalPixels * 0.38);
      const zDuck =
        (zActive[i] > minZonePixels + 10 && this.zSmoothY[i] > 0.62) ||
        (zBotInt > 0.08 && zTopInt < 0.03);

      zones.push({
        detected: zActive[i] > minZonePixels,
        x: this.zSmoothX[i],
        y: this.zSmoothY[i],
        intensity: zInt,
        jumpTriggered: zJump,
        duckActive: zDuck,
        hands: [],
        skeleton: [],
      });
    }

    return {
      mode: 'fallback',
      x: this.smoothX,
      y: this.smoothY,
      intensity: rawIntensity,
      jumpTriggered,
      duckActive,
      grid: this.grid,
      cols: this.cols,
      rows: this.rows,
      zones,
      allHands: [],
    };
  }
}
