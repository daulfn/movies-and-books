import { useState } from "react";
import { COUNTRIES, countryName } from "../shared/countries.ts";
import type { Item } from "../shared/types.ts";
import type { Changes } from "./changes.ts";

const day = (date: string) => new Date(date).toLocaleDateString("en-GB", { dateStyle: "long" });

/** Only for movies. Without a match in TMDB, the app can't know. */
export function WhereToWatch({ item: { tmdb } }: { item: Item }) {
  if (!tmdb.match) return <p className="watch-unknown">Where to watch: unknown</p>;
  return (
    <div role="group" aria-label="Where to watch" className="watch">
      <dl>
        {tmdb.whereToWatch.map(({ country, services, checked }) => (
          <div key={country}>
            <dt>{countryName(country)}</dt>{" "}
            <dd>
              {services.length > 0 ? services.join(", ") : "not found"}
              <span className="checked"> · checked {day(checked)}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="credit">
        Where to watch comes from{" "}
        <a href="https://www.justwatch.com/" target="_blank" rel="noreferrer">
          JustWatch
        </a>
      </p>
    </div>
  );
}

/** Looks it up again, or in another country. */
export function LookUpAgain({ item, changes }: { item: Item; changes: Changes }) {
  const [isLooking, setIsLooking] = useState(false);
  if (!item.tmdb.match) return null;

  const isShown = new Set(item.tmdb.whereToWatch.map(({ country }) => country));
  const others = COUNTRIES.filter((code) => !isShown.has(code))
    .map((code) => ({ code, name: countryName(code) }))
    .sort((a, b) => a.name.localeCompare(b.name));

  async function lookUp(country?: string) {
    setIsLooking(true);
    await changes.lookUp(item, country);
    setIsLooking(false);
  }

  return (
    <div role="group" aria-label="Look up where to watch" className="wide look-up">
      <label>
        Another country
        <select value="" disabled={isLooking} onChange={(event) => void lookUp(event.target.value)}>
          <option value="" disabled>
            Choose a country
          </option>
          {others.map(({ code, name }) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <button type="button" disabled={isLooking} onClick={() => void lookUp()}>
        Refresh
      </button>
    </div>
  );
}
