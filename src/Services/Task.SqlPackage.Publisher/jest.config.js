module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/__tests__'],
  testMatch: ['**/__tests__/**/*.test.ts'],
  collectCoverageFrom: [
    'index.ts',
    'sqlPackageInstaller.ts',
    'sqlCmdInstaller.ts',
    '!**/*.d.ts',
    '!**/node_modules/**',
  ],
};
