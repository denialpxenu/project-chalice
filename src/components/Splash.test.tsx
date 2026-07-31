import React from 'react';
import { act, create, ReactTestInstance } from 'react-test-renderer';
import { Splash } from './Splash';

const findByTestID = (root: ReactTestInstance, id: string) =>
  root.findAll((n) => n.props?.testID === id, { deep: true });

const textContents = (root: ReactTestInstance): string[] =>
  root
    .findAll((n) => typeof n.type === 'string' || typeof n.type === 'function', { deep: true })
    .flatMap((n) => (Array.isArray(n.props?.children) ? n.props.children : [n.props?.children]))
    .filter((c): c is string => typeof c === 'string');

describe('Splash', () => {
  it('renders the Marbles Generations title and the cooperative subtitle', () => {
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(<Splash onStart={() => {}} />);
    });
    const texts = textContents(tree.root);
    expect(texts).toContain('Marbles Generations');
    expect(texts).toContain('Together We Fill The Glass.');
  });

  it('exposes a start button with testID="start-button"', () => {
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(<Splash onStart={() => {}} />);
    });
    expect(findByTestID(tree.root, 'start-button').length).toBeGreaterThan(0);
  });

  it('calls onStart when the start button is pressed', () => {
    const onStart = jest.fn();
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(<Splash onStart={onStart} />);
    });
    const btn = findByTestID(tree.root, 'start-button')[0];
    act(() => {
      btn.props.onPress();
    });
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('uses a desert palette — clear-sky blue backdrop with warm sand/amber accent', () => {
    expect(Splash.PALETTE.sky).toMatch(/^#/);
    expect(Splash.PALETTE.amber).toMatch(/^#/);
    expect(Splash.PALETTE.sand).toMatch(/^#/);
    // Sky must be blue-dominant: blue channel is the largest.
    const [sr, sg, sb] = hexToRgb(Splash.PALETTE.sky);
    expect(sb).toBeGreaterThan(sr);
    expect(sb).toBeGreaterThan(sg);
    // Amber must be warm: red channel dominates blue.
    const [ar, , ab] = hexToRgb(Splash.PALETTE.amber);
    expect(ar).toBeGreaterThan(ab);
  });
});

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}
