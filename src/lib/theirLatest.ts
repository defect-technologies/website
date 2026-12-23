/** The newest message a person sent us. A bounce or an auto-reply is mail we received, not something they wrote. */
export function theirLatest<Message extends { direction: string; kind: string }>(thread: Message[]): Message | undefined {
  return thread.findLast((message) => message.direction === "in" && message.kind !== "automatic");
}
