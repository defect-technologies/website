/** Every page title reads from the page outward, with this between the parts. */
export const titleTemplate = (...after: string[]) => ["%s", ...after].join(" / ");
