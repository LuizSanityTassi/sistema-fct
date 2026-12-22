/** Faz a tarefa para cada item, no máximo `limite` ao mesmo tempo. Devolve na ordem da lista; a primeira que falhar interrompe. */
export async function emParalelo<T, R>(lista: readonly T[], limite: number, fazer: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(lista.length);
  let proximo = 0;
  const trabalhar = async () => {
    while (proximo < lista.length) {
      const i = proximo++;
      out[i] = await fazer(lista[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limite, lista.length) }, trabalhar));
  return out;
}
