module.exports = function babelConfig(api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    // Turns functions marked 'worklet' (camera frame processors) into code that runs on the camera thread.
    plugins: ['react-native-worklets-core/plugin'],
  };
};
