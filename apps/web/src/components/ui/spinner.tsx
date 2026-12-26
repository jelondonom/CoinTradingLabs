/** Anillo de carga, con el color del texto. Va siempre al lado de un verbo: “Enviando”. */
export function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="size-3.5 flex-none animate-spin rounded-full border-2 border-current border-r-transparent motion-reduce:animate-none"
    />
  );
}
