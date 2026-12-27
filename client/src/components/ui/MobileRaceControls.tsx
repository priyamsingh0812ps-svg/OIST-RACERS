import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { ArrowLeft, ArrowRight, CircleStop, Fuel, Pause, RotateCcw, Zap } from 'lucide-react';
import { dispatchTouchVehicleInput } from '../../engine/drivingController';

type Control = 'left' | 'right' | 'throttle' | 'brake' | 'nitro' | 'handbrake';
type TouchValues = { steer: number; throttle: boolean; brake: boolean; nitro: boolean; handbrake: boolean };

const neutral = (): TouchValues => ({ steer: 0, throttle: false, brake: false, nitro: false, handbrake: false });

function isMobileTouchDevice() {
  if (typeof window === 'undefined') return false;
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return mobile || (navigator.maxTouchPoints > 0 && Boolean(window.matchMedia?.('(pointer: coarse) and (hover: none)').matches));
}

interface MobileRaceControlsProps {
  drivingEnabled: boolean;
  onPause: () => void;
}

export function MobileRaceControls({ drivingEnabled, onPause }: MobileRaceControlsProps) {
  const [mobile, setMobile] = useState(isMobileTouchDevice);
  const [held, setHeld] = useState<Control[]>([]);
  const pointers = useRef(new Map<number, Control>());
  const previous = useRef<TouchValues>(neutral());

  const publish = useCallback(() => {
    const controls = new Set(pointers.current.values());
    const next: TouchValues = {
      steer: Number(controls.has('left')) - Number(controls.has('right')),
      throttle: controls.has('throttle'), brake: controls.has('brake'),
      nitro: controls.has('nitro'), handbrake: controls.has('handbrake'),
    };
    const last = previous.current;
    if (next.steer !== last.steer) dispatchTouchVehicleInput('steer', next.steer);
    for (const action of ['throttle', 'brake', 'nitro', 'handbrake'] as const) {
      if (next[action] !== last[action]) dispatchTouchVehicleInput(action, next[action]);
    }
    previous.current = next;
    setHeld([...controls]);
  }, []);

  const releaseAll = useCallback(() => {
    pointers.current.clear();
    publish();
  }, [publish]);

  useEffect(() => {
    const query = window.matchMedia?.('(pointer: coarse) and (hover: none)');
    const update = () => setMobile(isMobileTouchDevice());
    query?.addEventListener('change', update);
    window.addEventListener('resize', update);
    return () => {
      query?.removeEventListener('change', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  useEffect(() => {
    if (!mobile || !drivingEnabled) releaseAll();
    const onVisibility = () => { if (document.hidden) releaseAll(); };
    window.addEventListener('blur', releaseAll);
    window.addEventListener('orientationchange', releaseAll);
    window.addEventListener('resize', releaseAll);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', releaseAll);
      window.removeEventListener('orientationchange', releaseAll);
      window.removeEventListener('resize', releaseAll);
      document.removeEventListener('visibilitychange', onVisibility);
      // Release the input without updating state after unmount.
      pointers.current.clear();
      const last = previous.current;
      if (last.steer) dispatchTouchVehicleInput('steer', 0);
      for (const action of ['throttle', 'brake', 'nitro', 'handbrake'] as const) {
        if (last[action]) dispatchTouchVehicleInput(action, false);
      }
      previous.current = neutral();
    };
  }, [mobile, drivingEnabled, releaseAll]);

  const press = (event: PointerEvent<HTMLButtonElement>, control: Control) => {
    event.preventDefault();
    if (!drivingEnabled) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, control);
    publish();
  };
  const release = (event: PointerEvent<HTMLButtonElement>) => {
    if (pointers.current.delete(event.pointerId)) publish();
  };

  if (!mobile) return null;
  const button = (control: Control, label: string, icon: React.ReactNode) => (
    <button
      type="button"
      className={`race-touch-button ${held.includes(control) ? 'is-held' : ''}`}
      aria-label={label}
      aria-pressed={held.includes(control)}
      disabled={!drivingEnabled}
      onPointerDown={(event) => press(event, control)}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(event) => event.preventDefault()}
    >
      {icon}<span>{label}</span>
    </button>
  );
  return (
    <div className="race-touch-layer" onContextMenu={(event) => event.preventDefault()}>
      <div className="race-touch-viewport">
        <button type="button" className="race-touch-pause" onClick={() => { releaseAll(); onPause(); }}>
          <Pause size={18} /> PAUSE
        </button>
        <div className="race-touch-steering">
          {button('left', 'LEFT', <ArrowLeft />)}
          {button('right', 'RIGHT', <ArrowRight />)}
        </div>
        <div className="race-touch-pedals">
          {button('handbrake', 'HANDBRAKE', <RotateCcw />)}
          {button('nitro', 'NITRO', <Zap />)}
          {button('brake', 'BRAKE', <CircleStop />)}
          {button('throttle', 'ACCELERATE', <Fuel />)}
        </div>
      </div>
    </div>
  );
}
