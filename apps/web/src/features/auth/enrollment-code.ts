/** Un código de inscripción, `XXXXX-XXXXX`, solo o entre otras palabras. El guion puede ser otra raya. */
const CODE = /(?:^|[^\p{L}\p{N}])([A-Z\d]{5})\p{Pd}([A-Z\d]{5})(?![\p{L}\p{N}])/giu;

/** Un código tiene 10 letras y números: con 20 ya son dos, o es un mensaje que no lo trae. */
const MESSAGE_LENGTH = 20;

/** El código del mensaje que lo trae (DEF-018). Si no trae uno solo, el texto queda igual. */
export function pickCode(text: string): string {
  const codes = [...text.matchAll(CODE)].map(([, start, end]) => `${start}-${end}`);
  const [code] = codes;
  const isOne = code && codes.every((other) => other.toUpperCase() === code.toUpperCase());
  return isOne ? code : text;
}

/** Si el texto es más que un código. */
export function isMessage(text: string): boolean {
  return text.replace(/[^\p{L}\p{N}]/gu, '').length >= MESSAGE_LENGTH;
}
