/** A SQL LIKE pattern for text that contains these words, with `%`, `_` and `\` standing for themselves. */
export const likePattern = (words: string) => `%${words.replace(/[\\%_]/g, "\\$&")}%`;
