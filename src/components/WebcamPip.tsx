import React, { useEffect, useRef } from 'react';
import { CameraOff } from 'lucide-react';
import { CameraStatus } from '../types';
import { PLAYER_COLORS } from '../utils/motionEngine';

interface WebcamPipProps {
  stream: MediaStream | null;
  cameraStatus: CameraStatus;
  mirrored?: boolean;
  flipY?: boolean;
  motionIntensity?: number;
  label?: string;
  playerCount?: number;
}

export const WebcamPip: React.FC<WebcamPipProps> = ({
  stream,
  cameraStatus,
  mirrored = false,
  flipY = false,
  motionIntensity = 0,
  label,
  playerCount = 1,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
      videoRef.current.play().catch(() => {});
    }
  }, [stream]);

  return (
    <div className="webcam-pip">
      {cameraStatus === 'ready' && stream ? (
        <>
          <video
            ref={videoRef}
            muted
            playsInline
            className="webcam-pip-video"
            style={{ transform: `scale(${mirrored ? -1 : 1}, ${flipY ? -1 : 1})` }}
          />
          {/* Zone divider overlay for 2~4 players */}
          {playerCount > 1 && (
            <div className="webcam-pip-zones" aria-hidden="true">
              {Array.from({ length: playerCount }).map((_, idx) => (
                <div
                  key={idx}
                  className="webcam-pip-zone"
                  style={{ borderRight: idx < playerCount - 1 ? '1.5px dashed rgba(255,255,255,0.85)' : 'none' }}
                >
                  <span style={{ backgroundColor: PLAYER_COLORS[idx].badge }}>
                    {idx + 1}
                  </span>
                </div>
              ))}
            </div>
          )}
          <div className="webcam-pip-badge">
            <span
              className="motion-dot"
              style={{
                backgroundColor: motionIntensity > 0.08 ? '#22c55e' : '#94a3b8',
                transform: `scale(${1 + Math.min(0.6, motionIntensity * 1.5)})`,
              }}
            />
            <span>{label || '모션 감지 중'}</span>
          </div>
        </>
      ) : (
        <div className="webcam-pip-fallback">
          <CameraOff size={22} />
          <span>
            {cameraStatus === 'denied'
              ? '카메라 권한 필요'
              : cameraStatus === 'unavailable'
                ? '카메라 미연결'
                : '카메라 연결 중...'}
          </span>
        </div>
      )}
    </div>
  );
};
