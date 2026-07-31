// Temporary probe: does drei's Sky actually export from the /native entrypoint?
it('exports Sky from @react-three/drei/native', () => {
  const drei = require('@react-three/drei/native');
  // eslint-disable-next-line no-console
  console.log('Sky typeof:', typeof drei.Sky, 'keys:', Object.keys(drei).length);
  expect(drei.Sky).toBeDefined();
  const { Sky } = require('three-stdlib');
  const s = new Sky();
  console.log('stdlib Sky material glslVersion:', s.material.glslVersion, 'side:', s.material.side);
});
