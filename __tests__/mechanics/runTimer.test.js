import { createRunTimer, formatElapsedTime } from '../../src/game/mechanics/runTimer';

describe('formatElapsedTime', () => {
  it('formats zero milliseconds as 00:00', () => {
    expect(formatElapsedTime(0)).toBe('00:00');
  });

  it('clamps negative values to 00:00', () => {
    expect(formatElapsedTime(-1)).toBe('00:00');
    expect(formatElapsedTime(-65000)).toBe('00:00');
  });

  it('handles NaN, Infinity, -Infinity, and non-numeric inputs as 00:00', () => {
    expect(formatElapsedTime(NaN)).toBe('00:00');
    expect(formatElapsedTime(Infinity)).toBe('00:00');
    expect(formatElapsedTime(-Infinity)).toBe('00:00');
    expect(formatElapsedTime(undefined)).toBe('00:00');
    expect(formatElapsedTime(null)).toBe('00:00');
    expect(formatElapsedTime('12000')).toBe('00:00');
  });

  it('floors 59,999ms to 00:59 without rounding up to one minute', () => {
    expect(formatElapsedTime(59999)).toBe('00:59');
  });

  it('formats 60,000ms as 01:00', () => {
    expect(formatElapsedTime(60000)).toBe('01:00');
  });

  it('formats 3,600,000ms as 1:00:00', () => {
    expect(formatElapsedTime(3600000)).toBe('1:00:00');
  });

  it('formats multi-hour durations with zero-padded minutes and seconds', () => {
    const twoHoursThreeMinFourSec = (2 * 3600 + 3 * 60 + 4) * 1000 + 999;
    expect(formatElapsedTime(twoHoursThreeMinFourSec)).toBe('2:03:04');
  });
});

describe('createRunTimer', () => {
  function createManualClock(initial = 0) {
    let current = initial;
    return {
      now: () => current,
      advance: (ms) => {
        current += ms;
      },
      set: (ms) => {
        current = ms;
      },
    };
  }

  it('starts in a stopped state with 0 elapsed milliseconds', () => {
    const clock = createManualClock(1000);
    const timer = createRunTimer(clock.now);

    expect(timer.isRunning()).toBe(false);
    expect(timer.getElapsedMs()).toBe(0);
  });

  it('tracks elapsed time accurately after start using the injected clock', () => {
    const clock = createManualClock(500);
    const timer = createRunTimer(clock.now);

    timer.start();
    expect(timer.isRunning()).toBe(true);
    expect(timer.getElapsedMs()).toBe(0);

    clock.advance(1250.6);
    expect(timer.getElapsedMs()).toBe(1251);
  });

  it('freezes elapsed time on pause and accumulates across resume cycles', () => {
    const clock = createManualClock(100);
    const timer = createRunTimer(clock.now);

    timer.start();
    clock.advance(1500);
    timer.pause();

    expect(timer.isRunning()).toBe(false);
    expect(timer.getElapsedMs()).toBe(1500);

    clock.advance(5000);
    expect(timer.getElapsedMs()).toBe(1500);

    timer.resume();
    expect(timer.isRunning()).toBe(true);
    clock.advance(750);
    expect(timer.getElapsedMs()).toBe(2250);
  });

  it('treats repeated start, pause, and resume calls as idempotent', () => {
    const clock = createManualClock(0);
    const timer = createRunTimer(clock.now);

    timer.pause();
    expect(timer.isRunning()).toBe(false);
    expect(timer.getElapsedMs()).toBe(0);

    timer.start();
    clock.advance(400);
    timer.start();
    clock.advance(600);
    expect(timer.getElapsedMs()).toBe(1000);

    timer.resume();
    clock.advance(200);
    expect(timer.getElapsedMs()).toBe(1200);

    timer.pause();
    clock.advance(900);
    timer.pause();
    expect(timer.getElapsedMs()).toBe(1200);
  });

  it('resets running state and initializes elapsed time safely', () => {
    const clock = createManualClock(200);
    const timer = createRunTimer(clock.now);

    timer.start();
    clock.advance(2500);
    timer.reset();

    expect(timer.isRunning()).toBe(false);
    expect(timer.getElapsedMs()).toBe(0);

    timer.reset(4200.4);
    expect(timer.getElapsedMs()).toBe(4200);

    timer.reset(-500);
    expect(timer.getElapsedMs()).toBe(0);

    timer.reset(NaN);
    expect(timer.getElapsedMs()).toBe(0);
  });

  it('updates elapsed time via setElapsed while paused without starting', () => {
    const clock = createManualClock(100);
    const timer = createRunTimer(clock.now);

    timer.setElapsed(12345);
    expect(timer.isRunning()).toBe(false);
    expect(timer.getElapsedMs()).toBe(12345);

    clock.advance(5000);
    expect(timer.getElapsedMs()).toBe(12345);
  });

  it('updates elapsed time via setElapsed while running and continues from the new anchor', () => {
    const clock = createManualClock(1000);
    const timer = createRunTimer(clock.now);

    timer.start();
    clock.advance(2000);
    expect(timer.getElapsedMs()).toBe(2000);

    timer.setElapsed(9000);
    expect(timer.isRunning()).toBe(true);
    expect(timer.getElapsedMs()).toBe(9000);

    clock.advance(350);
    expect(timer.getElapsedMs()).toBe(9350);
  });

  it('clamps backward clock movement to zero delta while running and on pause', () => {
    const clock = createManualClock(1000);
    const timer = createRunTimer(clock.now);

    timer.start();
    clock.advance(500);
    expect(timer.getElapsedMs()).toBe(500);

    timer.pause();
    expect(timer.getElapsedMs()).toBe(500);

    timer.resume();
    clock.set(200);
    expect(timer.getElapsedMs()).toBe(500);

    timer.pause();
    expect(timer.getElapsedMs()).toBe(500);
  });
});
