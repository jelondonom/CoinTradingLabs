/** Mensajes reales grabados de los WebSocket públicos de Binance el 2026-11-16. */
export const SPOT_MESSAGES = [
  '{"stream":"btcusdt@bookTicker","data":{"u":103008655256,"s":"BTCUSDT","b":"64651.84000000","B":"6.82568000","a":"64651.85000000","A":"0.60548000"}}',
  '{"stream":"ethusdt@bookTicker","data":{"u":83420982307,"s":"ETHUSDT","b":"1823.12000000","B":"126.88360000","a":"1823.13000000","A":"0.45400000"}}',
  '{"stream":"eurusdt@bookTicker","data":{"u":784028712,"s":"EURUSDT","b":"1.10100000","B":"13669.60000000","a":"1.10110000","A":"47108.20000000"}}',
] as const;

export const FUTURES_MESSAGES = [
  '{"stream":"xauusdt@bookTicker","data":{"e":"bookTicker","u":12134744412427,"s":"XAUUSDT","ps":"XAUUSDT","b":"3863.01","B":"34.458","a":"3863.02","A":"34.158","T":1794847981009,"E":1794847981009,"st":1}}',
  '{"stream":"nvdausdt@bookTicker","data":{"e":"bookTicker","u":12134744420198,"s":"NVDAUSDT","ps":"NVDAUSDT","b":"159.33000","B":"203.06","a":"159.34000","A":"154.76","T":1794847981057,"E":1794847981058,"st":1}}',
  '{"stream":"aaplusdt@bookTicker","data":{"e":"bookTicker","u":12134744444236,"s":"AAPLUSDT","ps":"AAPLUSDT","b":"353.93000","B":"7.59","a":"353.94000","A":"20.96","T":1794847981181,"E":1794847981181,"st":1}}',
] as const;

/** Klines de 1m reales, grabados el 2026-12-24 (spot y la ruta `/market` de futuros). */
export const SPOT_KLINE =
  '{"stream":"btcusdt@kline_1m","data":{"e":"kline","E":1798101570015,"s":"BTCUSDT","k":{"t":1798101540000,"T":1798101599999,"s":"BTCUSDT","i":"1m","f":7072551808,"L":7072555334,"o":"48200.46000000","c":"48136.04000000","h":"48200.46000000","l":"48136.03000000","v":"26.56109000","n":3527,"x":false,"q":"1279324.48380310","V":"4.09238000","Q":"197101.56385000","B":"0"}}}';
export const FUTURES_KLINE =
  '{"stream":"xauusdt@kline_1m","data":{"e":"kline","E":1798101571012,"s":"XAUUSDT","k":{"t":1798101540000, "T":1798101599999, "s":"XAUUSDT", "i":"1m", "f":299469919, "L":299470293, "o":"3660.30", "c":"3660.95", "h":"3660.96", "l":"3660.10", "v":"75.098", "n":375, "x":false, "q":"274889.66153", "V":"39.943", "Q":"146211.88547", "B":"0"}}}';
