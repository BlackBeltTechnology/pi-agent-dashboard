/**
 * Specimen gallery: every registered specimen × fixture, plus the shot fallbacks. Hidden page at
 * `#/specimens` (not in the chapter nav) for authors choosing a `<Specimen of fixture>` and for visual QA.
 * Dev-facing English, like the mock bridge. See change: add-welcome-tutorial (task 5.3).
 */
import { useState } from "react";
import { Specimen } from "../sdk";
import { fallbackToShot, SPECIMENS } from "./index";

/** Exclusive specimens (shared endpoints / global state) show one fixture at a time. */
function ExclusiveFixtures({ id, fixtures }: { id: string; fixtures: string[] }) {
  const [fixture, setFixture] = useState(fixtures[0] as string);
  return (
    <figure style={{ margin: "1rem 0" }}>
      <figcaption>
        <label>
          <code>{id}</code> fixture:{" "}
          <select value={fixture} onChange={(e) => setFixture(e.target.value)}>
            {fixtures.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
      </figcaption>
      <Specimen key={fixture} of={id} fixture={fixture} />
    </figure>
  );
}

export default function Gallery() {
  return (
    <div data-testid="specimen-gallery">
      <h1>Specimens</h1>
      <p>
        Use <code>&lt;Specimen of="id" fixture="name" /&gt;</code>. Ids and fixtures below are the registry.
      </p>
      {Object.entries(SPECIMENS).map(([id, def]) => (
        <section key={id} aria-labelledby={`sp-${id}`}>
          <h2 id={`sp-${id}`}>{id}</h2>
          {def.exclusive ? (
            <ExclusiveFixtures id={id} fixtures={Object.keys(def.fixtures)} />
          ) : (
            Object.keys(def.fixtures).map((fixture) => (
            <figure key={fixture} style={{ margin: "1rem 0" }}>
              <figcaption>
                <code>
                  {id} / {fixture}
                </code>
              </figcaption>
              <Specimen of={id} fixture={fixture} />
            </figure>
            ))
          )}
        </section>
      ))}
      <h2>Use a screenshot instead</h2>
      <ul>
        {fallbackToShot.map((f) => (
          <li key={f.id}>
            <code>
              &lt;Shot id="{f.shot}" /&gt;
            </code>{" "}
            — {f.reason}
          </li>
        ))}
      </ul>
    </div>
  );
}
