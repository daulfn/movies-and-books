import logo from "./images/tmdb-logo.svg";

/** TMDB's terms ask for its logo, unchanged, and for exactly this line (REQ-WATCH-6). */
export function About() {
  return (
    <details className="about">
      <summary>About</summary>
      <a href="https://www.themoviedb.org/" target="_blank" rel="noreferrer">
        <img src={logo} alt="The Movie Database (TMDB)" width={154} height={20} />
      </a>
      <p>This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
    </details>
  );
}
