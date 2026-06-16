const path = require('path');

module.exports = function (api) {
  api.cache(true);
  return {
    presets: [
      ['module:@react-native/babel-preset', { jsxImportSource: 'nativewind' }],
      'nativewind/babel',
    ],
    plugins: [
      [
        'module-resolver',
        {
          root: [path.resolve(__dirname, 'src')],
          extensions: [
            '.macos.js',
            '.macos.ts',
            '.macos.tsx',
            '.native.js',
            '.native.ts',
            '.native.tsx',
            '.js',
            '.ts',
            '.tsx',
            '.json',
          ],
          alias: {
            '@': path.resolve(__dirname, 'src'),
          },
        },
      ],
    ],
  };
};
