const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');
const { withNativeWind } = require('nativewind/metro');
const path = require('path');

const projectRoot = __dirname;

const config = mergeConfig(getDefaultConfig(projectRoot), {
  resolver: {
    extraNodeModules: {
      '@babel/runtime': path.resolve(
        projectRoot,
        '../node_modules/.pnpm/@babel+runtime@7.29.2/node_modules/@babel/runtime'
      ),
    },
  },
});

module.exports = withNativeWind(config, {
  input: path.resolve(projectRoot, 'src/global.css'),
  configPath: path.resolve(projectRoot, 'src/tailwind.config.js'),
});
