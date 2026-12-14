import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Lobby } from './components/Lobby';
import { SkiGame } from './games/SkiGame';
import { SnowballGame } from './games/SnowballGame';
import { SnowClearGame } from './games/SnowClearGame';
import { FishGame } from './games/FishGame';
import { CameraStatus, Difficulty, GameId } from './types';
import { MotionEngine, PoseStatus } from './utils/motionEngine';
import { sound } from './utils/sound';

export const App: React.FC = () => {
  const [activeGame, setActiveGame] = useState<GameId>('lobby');
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [playerCount, setPlayerCount] = useState<number>(1);
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('idle');
  const [poseStatus, setPoseStatus] = useState<PoseStatus>('loading');
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [sfxEnabled, setSfxEnabled] = useState(true);
  const [bgmEnabled, setBgmEnabled] = useState(false);
  const [sensitivity, setSensitivity] = useState(28);
  const [mirrorX, setMirrorX] = useState<boolean>(() => localStorage.getItem('winter_mirrorX') === 'true');
  const [flipY, setFlipY] = useState<boolean>(() => localStorage.getItem('winter_flipY') === 'true');

  const hiddenVideoRef = useRef<HTMLVideoElement | null>(null);
  const motionEngine = useMemo(() => new MotionEngine((status) => setPoseStatus(status)), []);

  useEffect(() => {
    motionEngine.sensitivity = sensitivity;
  }, [sensitivity, motionEngine]);

  useEffect(() => {
    motionEngine.mirrored = mirrorX;
    motionEngine.flipY = flipY;
    motionEngine.reset();
    localStorage.setItem('winter_mirrorX', String(mirrorX));
    localStorage.setItem('winter_flipY', String(flipY));
  }, [mirrorX, flipY, motionEngine]);

  const requestCamera = useCallback(async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraStatus('unavailable');
      return;
    }
    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 360 },
          facingMode: 'user',
        },
        audio: false,
      });
      setStream(mediaStream);
      setCameraStatus('ready');
      if (hiddenVideoRef.current) {
        hiddenVideoRef.current.srcObject = mediaStream;
        await hiddenVideoRef.current.play().catch(() => {});
        motionEngine.attachVideo(hiddenVideoRef.current);
      }
    } catch {
      setCameraStatus('denied');
    }
  }, [motionEngine]);

  useEffect(() => {
    requestCamera();
  }, [requestCamera]);

  // Retry camera automatically on first user gesture if browser blocked initial auto-start
  useEffect(() => {
    if (cameraStatus === 'ready' || cameraStatus === 'unavailable') return;
    const retryOnGesture = () => {
      requestCamera();
    };
    window.addEventListener('pointerdown', retryOnGesture, { once: true });
    return () => window.removeEventListener('pointerdown', retryOnGesture);
  }, [cameraStatus, requestCamera]);

  useEffect(() => {
    if (hiddenVideoRef.current && stream) {
      hiddenVideoRef.current.srcObject = stream;
      hiddenVideoRef.current.play().catch(() => {});
      motionEngine.attachVideo(hiddenVideoRef.current);
    }
  }, [stream, motionEngine]);

  const toggleSfx = () => {
    const next = !sfxEnabled;
    sound.sfxEnabled = next;
    setSfxEnabled(next);
    if (next) sound.playClick();
  };

  const toggleBgm = () => {
    const next = !bgmEnabled;
    sound.setBgm(next);
    setBgmEnabled(next);
    sound.playClick();
  };

  const toggleMirrorX = () => {
    setMirrorX((v) => !v);
    sound.playClick();
  };

  const toggleFlipY = () => {
    setFlipY((v) => !v);
    sound.playClick();
  };

  const commonProps = {
    motionEngine,
    stream,
    cameraStatus,
    difficulty,
    playerCount,
    onChangePlayerCount: setPlayerCount,
    onBack: () => setActiveGame('lobby'),
    sfxEnabled,
    bgmEnabled,
    onToggleSfx: toggleSfx,
    onToggleBgm: toggleBgm,
    mirrorX,
    flipY,
    onToggleMirrorX: toggleMirrorX,
    onToggleFlipY: toggleFlipY,
  };

  return (
    <div className="app-root" onContextMenu={(e) => e.preventDefault()}>
      {/* Shared hidden video element feeding MotionEngine */}
      <video ref={hiddenVideoRef} muted playsInline style={{ display: 'none' }} />

      {activeGame === 'lobby' && (
        <Lobby
          onSelectGame={setActiveGame}
          difficulty={difficulty}
          onChangeDifficulty={setDifficulty}
          playerCount={playerCount}
          onChangePlayerCount={setPlayerCount}
          cameraStatus={cameraStatus}
          poseStatus={poseStatus}
          onRequestCamera={requestCamera}
          stream={stream}
          sfxEnabled={sfxEnabled}
          bgmEnabled={bgmEnabled}
          onToggleSfx={toggleSfx}
          onToggleBgm={toggleBgm}
          sensitivity={sensitivity}
          onChangeSensitivity={setSensitivity}
          mirrorX={mirrorX}
          flipY={flipY}
          onToggleMirrorX={toggleMirrorX}
          onToggleFlipY={toggleFlipY}
        />
      )}

      {activeGame === 'ski' && <SkiGame {...commonProps} />}
      {activeGame === 'snowball' && <SnowballGame {...commonProps} />}
      {activeGame === 'snowclear' && <SnowClearGame {...commonProps} />}
      {activeGame === 'fish' && <FishGame {...commonProps} />}
    </div>
  );
};

export default App;
