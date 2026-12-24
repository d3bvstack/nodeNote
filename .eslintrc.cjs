module.exports = {
  env: {
    browser: true,
    es2022: true,
  },
  extends: ['plugin:import/errors', 'plugin:import/warnings'],
  parserOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
  },
  plugins: ['import'],
  rules: {
    'import/no-unresolved': 'error',
  },
};