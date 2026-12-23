export type Attachment = { name: string; type: string; size: number; savedUrl?: string };

/** What we keep about each file: enough to list it, and where the copy is when the admin saved one. */
export const attachmentRecords = (files: Attachment[]): Attachment[] => files.map(({ name, type, size, savedUrl }) => ({ name, type, size, ...(savedUrl ? { savedUrl } : {}) }));

/** The email in Gmail, opened in the inbox that holds it. */
export const gmailLink = (mailboxEmail: string, gmailId: string) => `https://mail.google.com/mail/?authuser=${encodeURIComponent(mailboxEmail)}#all/${gmailId}`;
