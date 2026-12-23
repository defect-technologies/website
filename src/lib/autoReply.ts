/** Out-of-office and other automatic replies, told by their subject. */
export const AUTO_REPLY_SUBJECT = /^\s*(automatic reply|auto[- ]?reply|autoreply|out of (the )?office)\b/i;

export const isAutoReply = (subject: string) => AUTO_REPLY_SUBJECT.test(subject);
