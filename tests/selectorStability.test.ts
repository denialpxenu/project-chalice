import { useGameStore, selectFill, selectIsFull } from '../src/state/store';

/**
 * REGRESSION GUARD: "Maximum update depth exceeded"
 * -------------------------------------------------
 * The shipped app crashed on device with:
 *
 *   Error: Maximum update depth exceeded ... at GameScreen
 *
 * Cause: `selectFill` returned a NEW object literal on every invocation.
 * Zustand v5 compares selector output with `Object.is` and no longer accepts a
 * second equality-function argument (that was a v4 API). A selector returning a
 * fresh object is therefore never equal to the previous result, so every store
 * read scheduled another render -> infinite loop -> React bailed out and the
 * process died.
 *
 * This is invisible to logic tests: the VALUES were always correct. Only the
 * object IDENTITY was unstable. So we assert identity, not equality.
 *
 * Any selector consumed by a component must either return a primitive or return
 * a referentially stable value for unchanged state.
 */
describe('selector referential stability (infinite-render guard)', () => {
  it('selectIsFull returns a primitive (always safe)', () => {
    const s = useGameStore.getState();
    const v = selectIsFull(s);
    expect(['boolean']).toContain(typeof v);
  });

  it('selectFill is referentially stable across calls on unchanged state', () => {
    const s = useGameStore.getState();
    const a = selectFill(s);
    const b = selectFill(s);
    // Object.is is exactly what zustand v5 uses to decide "did this change?"
    expect(Object.is(a, b)).toBe(true);
  });

  it('selectFill still reports correct values', () => {
    const s = useGameStore.getState();
    const fill = selectFill(s);
    expect(fill).toHaveProperty('current');
    expect(fill).toHaveProperty('required');
    expect(fill).toHaveProperty('online');
    expect(typeof fill.current).toBe('number');
    expect(typeof fill.required).toBe('number');
  });

  it('selectFill returns a NEW reference once relevant state changes', () => {
    const before = selectFill(useGameStore.getState());
    useGameStore.setState({ inCount: before.current + 7 });
    const after = selectFill(useGameStore.getState());
    expect(Object.is(before, after)).toBe(false);
    expect(after.current).not.toBe(before.current);
  });
});
