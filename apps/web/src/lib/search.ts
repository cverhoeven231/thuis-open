/** For searching: lower case, without accents ("Scènes" and "scenes" are the same). */
export const fold = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

/** The words of a search query, folded; each must appear somewhere. */
export const searchWords = (query: string) => fold(query).split(/\s+/).filter(Boolean);
