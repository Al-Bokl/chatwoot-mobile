module.exports = function (api) {
  // why-did-you-render was removed from the dependency set (wdyr.js and its
  // package.json entry are gone): the stock jsx-runtime ships in every
  // environment, dev included.
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
  };
};
