import { useEffect, useReducer, type CSSProperties } from "react";
import { frontPage, STORIES } from "../../model/printShop";
import type { Doc } from "../../model/types";

const TICK = 0.1;
const SPAWN_EVERY = 6; // ticks
const FALL = 60; // ticks; matches the 6s animation in desktop.css
const LANES = 7;
const SPOIL_PENALTY = 2; // seconds
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

interface Sort {
  id: number;
  letter: string;
  lane: number;
  born: number;
}

interface Game {
  phase: "ready" | "playing" | "done" | "late";
  story: number;
  /** Characters of the headline already in the stick, spaces included. */
  set: number;
  sorts: Sort[];
  tick: number;
  left: number;
  spoiled: number;
}

type Action =
  | { type: "start"; story: number }
  | { type: "tick"; roll: number; laneRoll: number }
  | { type: "pick"; id: number }
  | { type: "key"; letter: string };

const timeFor = (headline: string) => Math.round(headline.replace(/ /g, "").length * 1.6 + 6);

const newGame = (story: number, phase: Game["phase"]): Game => ({
  phase,
  story,
  set: 0,
  sorts: [],
  tick: 0,
  left: timeFor(STORIES[story].headline),
  spoiled: 0,
});

function pick(game: Game, sort: Sort | undefined): Game {
  if (game.phase !== "playing" || !sort) return game;
  const { headline } = STORIES[game.story];
  const sorts = game.sorts.filter((s) => s !== sort);
  if (sort.letter !== headline[game.set]) {
    return { ...game, sorts, spoiled: game.spoiled + 1, left: Math.max(0, game.left - SPOIL_PENALTY) };
  }
  let set = game.set + 1;
  while (headline[set] === " ") set += 1;
  return { ...game, sorts, set, phase: set >= headline.length ? "done" : "playing" };
}

function reduce(game: Game, action: Action): Game {
  if (action.type === "start") return newGame(action.story, "playing");
  if (action.type === "pick") return pick(game, game.sorts.find((s) => s.id === action.id));
  if (action.type === "key") return pick(game, game.sorts.find((s) => s.letter === action.letter));
  if (game.phase !== "playing") return game;

  const tick = game.tick + 1;
  const left = Math.max(0, game.left - TICK);
  if (left === 0) return { ...game, tick, left, phase: "late" };
  const sorts = game.sorts.filter((s) => tick - s.born < FALL);
  if (tick % SPAWN_EVERY === 1) {
    const { headline } = STORIES[game.story];
    const needed = headline[game.set];
    // The next letter is always on its way; decoys fill the gaps.
    const pool = headline.slice(game.set).replace(/ /g, "") + ALPHABET;
    const letter = sorts.some((s) => s.letter === needed) ? pool[Math.floor(action.roll * pool.length)] : needed;
    const busy = sorts.slice(-3).map((s) => s.lane);
    const lanes = Array.from({ length: LANES }, (_, i) => i).filter((lane) => !busy.includes(lane));
    sorts.push({ id: tick, letter, lane: lanes[Math.floor(action.laneRoll * lanes.length)], born: tick });
  }
  return { ...game, tick, left, sorts };
}

export function Typesetter({ active, onPrint }: { active: boolean; onPrint: (doc: Doc) => void }) {
  const [game, dispatch] = useReducer(reduce, null, () => newGame(Math.floor(Math.random() * STORIES.length), "ready"));
  const story = STORIES[game.story];
  const { headline } = story;
  const running = active && game.phase === "playing";

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => dispatch({ type: "tick", roll: Math.random(), laneRoll: Math.random() }), TICK * 1000);
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat || !/^[a-z]$/i.test(event.key)) return;
      dispatch({ type: "key", letter: event.key.toUpperCase() });
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [running]);

  const next = () => dispatch({ type: "start", story: (game.story + 1) % STORIES.length });
  const asSet = headline.replace(/[A-Z]/g, (letter, i: number) => (i < game.set ? letter : "_"));
  const print = () =>
    onPrint(
      frontPage(story, {
        headline: asSet,
        finished: game.phase === "done",
        seconds: Math.round(game.tick * TICK),
        spoiled: game.spoiled,
      }),
    );

  let index = 0;
  const words = headline.split(" ").map((word) => {
    const start = index;
    index += word.length + 1;
    return { word, start };
  });

  return (
    <div className="typesetter">
      <div className="typesetter-copy">
        <p>
          <span>Headline to set</span>
          <strong aria-label={headline}>
            {headline.slice(0, game.set)}
            {game.phase === "playing" && <mark>{headline[game.set]}</mark>}
            {headline.slice(game.phase === "playing" ? game.set + 1 : game.set)}
          </strong>
        </p>
        <p className={`typesetter-clock ${game.phase === "playing" && game.left < 10 ? "is-late" : ""}`}>
          <span>Press rolls in</span>
          <strong>{Math.ceil(game.left)}s</strong>
        </p>
      </div>

      <div className={`typesetter-case ${running ? "" : "is-paused"}`}>
        {game.phase === "playing" &&
          game.sorts.map((sort) => (
            <button
              key={sort.id}
              type="button"
              className="sort"
              tabIndex={-1}
              aria-label={sort.letter}
              style={{ left: `${((sort.lane + 0.5) / LANES) * 100}%`, "--row": Math.floor(sort.id / SPAWN_EVERY) % 5 } as CSSProperties}
              onPointerDown={(e) => {
                e.preventDefault();
                dispatch({ type: "pick", id: sort.id });
              }}
            >
              <span>{sort.letter}</span>
            </button>
          ))}
        {game.phase === "ready" && (
          <div className="typesetter-card">
            <h2>The front page needs a headline</h2>
            <p>Catch the falling letters in order. Click them, tap them or type them. Real type is cut backwards, so these are too.</p>
            <button type="button" className="primary-button" onClick={() => dispatch({ type: "start", story: game.story })}>
              Start setting
            </button>
          </div>
        )}
        {(game.phase === "done" || game.phase === "late") && (
          <div className="typesetter-card" role="status">
            <h2>{game.phase === "done" ? "Stop press!" : "The press rolled without you"}</h2>
            <p className="typesetter-proof">{asSet}</p>
            <div className="typesetter-actions">
              <button type="button" className="primary-button" onClick={print}>
                {game.phase === "done" ? "Open the front page" : "Print it anyway"}
              </button>
              <button type="button" className="secondary-button" onClick={next}>
                Set another
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="stick" aria-hidden="true">
        {words.map(({ word, start }) => (
          <span key={start} className="stick-word">
            {Array.from(word, (letter, i) =>
              start + i < game.set ? (
                <span key={i} className="sort">
                  <span>{letter}</span>
                </span>
              ) : (
                <span key={i} className="stick-gap" />
              ),
            )}
          </span>
        ))}
      </div>
    </div>
  );
}
