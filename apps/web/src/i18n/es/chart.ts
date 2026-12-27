/** Textos de la gráfica, los indicadores y los dibujos. Dueño: Gráficas + Indicadores. */
export const chart = {
  'chart.title': 'Gráfica',
  'chart.interval': 'Temporalidad',
  'chart.type': 'Tipo de gráfica',
  'chart.candles': 'Velas',
  'chart.line': 'Línea',
  'chart.area': 'Área',
  'chart.building': 'La gráfica se forma con los precios en vivo. Todavía no hay historial.',
  'chart.label': 'Gráfica de precios de {symbol}',
  'chart.divider': 'Alto del panel de {name}',
  'chart.dividerHint': 'Arrastra para cambiar el alto',

  'indicators.title': 'Indicadores',
  'indicators.insufficient': 'Faltan velas',
  'indicators.name.sma': 'SMA',
  'indicators.name.ema': 'EMA',
  'indicators.name.bollinger': 'Bollinger',
  'indicators.name.rsi': 'RSI',
  'indicators.name.macd': 'MACD',
  'indicators.name.adx': 'ADX',
  'indicators.name.squeeze': 'Squeeze',
  'indicators.name.volume': 'Volumen',

  // El nombre de cada línea, en los indicadores que tienen varias.
  'indicators.line.upper': 'arriba',
  'indicators.line.middle': 'media',
  'indicators.line.lower': 'abajo',
  'indicators.line.signal': 'señal',
  'indicators.line.histogram': 'histograma',
  'indicators.line.plusDi': '+DI',
  'indicators.line.minusDi': '−DI',

  'indicators.squeeze.on': 'con compresión',
  'indicators.squeeze.off': 'sin compresión',
  'indicators.volumeSource': 'Negociado en Binance',
} as const;
