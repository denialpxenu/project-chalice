module.exports = {
  preset: 'jest-expo',
  testEnvironment: 'node',
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-clone-referenced-element|@react-native-community|expo-modules-core|@unimodules/.*|sentry-expo|native-base|react-native-svg|@react-three/.*|three))',
  ],
  testPathIgnorePatterns: ['/node_modules/', '/.expo/', '/android/', '/ios/'],
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json'],
  /**
   * AsyncStorage's real implementation THROWS on require under Jest
   * ("NativeModule: AsyncStorage is null") because there is no native bridge.
   * Without its official mock, tests exercise the kv module's failure path
   * instead of its success path, so a genuine bug in the working path would go
   * unnoticed. tests/kv.test.ts covers the failure path separately via
   * jest.doMock.
   *
   * NOTE: this is done via moduleNameMapper, NOT setupFiles. The shipped mock
   * file only does `module.exports = asMock` — it does not call jest.mock on
   * itself, so listing it in setupFiles loads it and changes nothing.
   */
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@react-native-async-storage/async-storage$':
      '<rootDir>/node_modules/@react-native-async-storage/async-storage/jest/async-storage-mock.js',
  },
};
