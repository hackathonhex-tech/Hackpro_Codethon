export default {
  testEnvironment: 'node',
  transform: {},
  setupFiles: ['<rootDir>/tests/jest.env.js'],
  globalTeardown: '<rootDir>/tests/jest.teardown.js',
  testMatch: ['<rootDir>/tests/**/*.test.js'],
};
