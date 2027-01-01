module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  // Resolve .ts before .js so tests never run against stale compiled output in the same folder
  moduleFileExtensions: ['ts', 'js', 'json', 'node'],
  roots: ['<rootDir>/__tests__'],
  testMatch: ['**/__tests__/**/*.test.ts'],
  collectCoverageFrom: [
    'index.ts',
    'sqlPackageInstaller.ts',
    'sqlCmdInstaller.ts',
    'installUtils.ts',
    'toolStore.ts',
    '!**/*.d.ts',
    '!**/node_modules/**',
  ],
};
