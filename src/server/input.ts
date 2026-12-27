// Checks what the browser or Claude sent.

import { COUNTRIES } from "../shared/countries.ts";
import {
  type ConfirmableQuestion, EDITABLE_FIELDS, type EditableField, type MatchId, type NewItem, type Place, type Type, TYPES,
} from "../shared/types.ts";
import { isWouldRecommend } from "./my-list.ts";

/** Something is wrong with the request itself. The message says what. */
export class BadRequest extends Error {}

export function text(value: unknown): string {
  if (typeof value !== "string") throw new BadRequest("expected text");
  return value;
}

export function number(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) throw new BadRequest("expected a number");
  return value;
}

export function numbers(value: unknown): number[] {
  if (!Array.isArray(value)) throw new BadRequest("expected numbers");
  return value.map(number);
}

export function partOf({ partOf }: Record<string, unknown>): number | undefined {
  return partOf === undefined ? undefined : number(partOf);
}

export function type(value: unknown): Type {
  const found = TYPES.find((name) => name === value);
  if (!found) throw new BadRequest("unknown type");
  return found;
}

export function place(value: unknown): Place {
  if (value === "top" || value === "bottom") return value;
  if (typeof value === "object" && value !== null && "side" in value && "of" in value) {
    const { side, of } = value;
    if ((side === "above" || side === "below") && typeof of === "number") return { side, of };
  }
  throw new BadRequest("unknown place");
}

/** Null: none of them. */
export function match(value: unknown): MatchId | null {
  if (value === null) return null;
  if (typeof value === "object" && value !== null && "kind" in value && "id" in value) {
    const { kind, id } = value;
    if (kind === "movie" || kind === "tv") return { kind, id: number(id) };
  }
  throw new BadRequest("unknown match");
}

export function country(value: unknown): string {
  const found = COUNTRIES.find((code) => code === value);
  if (!found) throw new BadRequest("unknown country");
  return found;
}

export function confirmed(body: Record<string, unknown>): ConfirmableQuestion[] {
  const answers = Array.isArray(body.confirmed) ? body.confirmed : [];
  return (["duplicate", "future year", "year not in TMDB"] as const).filter((question) => answers.includes(question));
}

export function newItem(value: unknown): NewItem {
  if (typeof value !== "object" || value === null) throw new BadRequest("expected an item");
  const fields = value as Record<string, unknown>;
  const optional = (field: string) => (fields[field] === undefined ? "" : text(fields[field]));
  return {
    title: text(fields.title),
    type: fields.type === undefined ? "Movie" : type(fields.type),
    year: optional("year"),
    genre: optional("genre"),
    recommender: optional("recommender"),
    link: optional("link"),
    notes: optional("notes"),
  };
}

export function editedField(body: Record<string, unknown>): [EditableField, string] {
  const field = EDITABLE_FIELDS.find((name) => name === body.field);
  if (!field) throw new BadRequest("unknown field");
  const value = text(body.value);
  if (field === "type") type(value);
  if (field === "wouldRecommend" && !isWouldRecommend(value)) throw new BadRequest("wouldRecommend");
  return [field, value];
}
