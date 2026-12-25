import { useState } from "react";
import type { Item } from "../shared/types.ts";

/** A movie's poster, from my laptop. If the picture can't be shown, nothing is in its place. */
export function Poster({ item }: { item: Item }) {
  // Each time my list changes, the item is a new one, and the picture gets another chance.
  const [failedFor, setFailedFor] = useState<Item | null>(null);
  const { poster } = item.tmdb;
  if (!poster || failedFor === item) return null;
  return (
    <img className="poster" src={`/posters${poster}`} alt="" draggable={false} onError={() => setFailedFor(item)} />
  );
}
