/** A host typed without its scheme, such as go.example.com, is read as https. */
export const withScheme = (address: string) => (!address || address.includes("://") ? address : `https://${address}`);
