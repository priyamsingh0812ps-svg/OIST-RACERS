import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MobileRaceControls } from '../components/ui/MobileRaceControls';
import { createNeutralDrivingInput, mergeDrivingInputs } from '../engine/drivingController';

class TestPointerEvent extends MouseEvent {
  pointerId: number;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 0;
  }
}

describe('mobile racing controls', () => {
  const events: { action: string; value: number | boolean }[] = [];
  const record = (event: Event) => events.push((event as CustomEvent).detail);
  beforeEach(() => {
    events.length = 0;
    vi.stubGlobal('PointerEvent', TestPointerEvent);
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    })));
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Android');
    HTMLElement.prototype.setPointerCapture = vi.fn();
    window.addEventListener('oist:vehicle-input', record);
  });
  afterEach(() => {
    cleanup();
    window.removeEventListener('oist:vehicle-input', record);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('holds multiple pointers independently and releases cancelled inputs', () => {
    render(<MobileRaceControls drivingEnabled onPause={vi.fn()} />);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'ACCELERATE' }), { pointerId: 1 });
    fireEvent.pointerDown(screen.getByRole('button', { name: 'LEFT' }), { pointerId: 2 });
    expect(events).toEqual([{ action: 'throttle', value: true }, { action: 'steer', value: 1 }]);
    fireEvent.pointerCancel(screen.getByRole('button', { name: 'LEFT' }), { pointerId: 2 });
    expect(events.at(-1)).toEqual({ action: 'steer', value: 0 });
    fireEvent.pointerUp(screen.getByRole('button', { name: 'ACCELERATE' }), { pointerId: 1 });
    expect(events.at(-1)).toEqual({ action: 'throttle', value: false });
  });

  it('releases held inputs on pause and orientation changes', () => {
    const pause = vi.fn();
    render(<MobileRaceControls drivingEnabled onPause={pause} />);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'NITRO' }), { pointerId: 3 });
    fireEvent(window, new Event('orientationchange'));
    expect(events.at(-1)).toEqual({ action: 'nitro', value: false });
    fireEvent.pointerDown(screen.getByRole('button', { name: 'BRAKE' }), { pointerId: 4 });
    fireEvent.click(screen.getByRole('button', { name: 'PAUSE' }));
    expect(events.at(-1)).toEqual({ action: 'brake', value: false });
    expect(pause).toHaveBeenCalledOnce();
  });

  it('keeps desktop and touch inputs independent', () => {
    const keyboard = { ...createNeutralDrivingInput(), throttle: true, throttleAmount: 1 };
    const touch = { ...createNeutralDrivingInput(), left: true, steerAmount: 1 };
    expect(mergeDrivingInputs(keyboard, touch)).toMatchObject({ throttle: true, left: true });
    expect(mergeDrivingInputs(keyboard, createNeutralDrivingInput()).throttle).toBe(true);
  });

  it('hides controls on desktop', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Desktop');
    render(<MobileRaceControls drivingEnabled onPause={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'ACCELERATE' })).toBeNull();
  });
});
