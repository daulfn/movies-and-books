import { useCallback, useEffect, useRef, useState } from "react";

export interface MessageOptions {
  /** A button in the message. */
  button?: { label: string; press(): void };
  /** How long it shows. Left out: until I close it, or something replaces it. */
  seconds?: number;
}

export interface Message extends MessageOptions {
  about: string;
  texts: string[];
}

/** The messages on screen, by what they're about, so a new change only replaces its own. */
export function useMessages() {
  const [messages, setMessages] = useState<Message[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const say = useCallback((about: string, texts: string[], options: MessageOptions = {}) => {
    clearTimeout(timers.current.get(about));
    timers.current.delete(about);
    const without = (current: Message[]) => current.filter((message) => message.about !== about);
    setMessages((current) =>
      texts.length > 0 ? [...without(current), { ...options, about, texts }] : without(current),
    );
    if (texts.length > 0 && options.seconds !== undefined) {
      timers.current.set(about, setTimeout(() => setMessages(without), options.seconds * 1_000));
    }
  }, []);

  useEffect(() => {
    const running = timers.current;
    return () => running.forEach((timer) => clearTimeout(timer));
  }, []);

  return { messages, say };
}
