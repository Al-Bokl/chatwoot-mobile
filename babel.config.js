module.exports = function (api) {
  // why-did-you-render wraps every JSX element; production builds must ship
  // the stock jsx runtime.
  const isProduction =
    api.env('production') || process.env.BABEL_ENV === 'production' || process.env.NODE_ENV === 'production';
  api.cache.using(() => isProduction);
  return {
    presets: [
      [
        'babel-preset-expo',
        {
          ...(isProduction ? {} : { jsxImportSource: '@welldone-software/why-did-you-render' }),
        },
      ],
    ],
  };
};
