import { useEffect, useRef } from 'react';

interface StartupSplashProps {
  visible: boolean;
  onVideoFinished: () => void;
}

export function StartupSplash({ visible, onVideoFinished }: StartupSplashProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    // Muted autoplay is allowed by mobile browsers; treat a rejected play as a
    // completed animation so startup can continue once the game is ready.
    try {
      void Promise.resolve(video.play()).catch(onVideoFinished);
    } catch {
      onVideoFinished();
    }
  }, [onVideoFinished]);

  return (
    <div
      aria-label="OIST RACERS intro"
      aria-hidden={!visible}
      className={`fixed inset-0 z-[100] h-[100dvh] w-full overflow-hidden bg-black transition-opacity duration-700 ease-out ${
        visible ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
      }`}
      style={{ touchAction: visible ? 'none' : 'auto' }}
    >
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        loop={false}
        preload="auto"
        onEnded={onVideoFinished}
        onError={onVideoFinished}
        className="h-full w-full object-cover"
      >
        <source src="/splash/oist-racers-intro.mp4" type="video/mp4" />
      </video>
    </div>
  );
}
