import React, { useEffect, useRef } from 'react';
import { CameraOff } from 'lucide-react';
import { CameraStatus } from '../types';

interface WebcamPipProps {
  stream: MediaStream | null;
  cameraStatus: CameraStatus;
  mirrored?: boolean;
  flipY?: boolean;
  motionIntensity?: number;
  label?: string;
}

export const WebcamPip: React.FC<WebcamPipProps> = ({
  stream,
  cameraStatus,
  mirrored = false,
  flipY = false,
  motionIntensity = 0,
  label,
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
