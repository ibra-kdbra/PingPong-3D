import { ARENAS, arenaById } from "../game/stages.js";
import { useStore } from "../game/store.js";
import { BackIcon } from "./icons.jsx";

/** The arena's own table and line colours, small. */
const Swatch = ({ theme }) => (
  <span className="arena-swatch" style={{ background: theme.table, borderColor: theme.accent }} aria-hidden="true" />
);

/** Shows where the next online match will be; opens the picker. */
export function ArenaButton({ label, onClick, autoFocus }) {
  const arena = arenaById(useStore((state) => state.online.nextArena));
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <button className="input arena-btn" onClick={onClick} autoFocus={autoFocus} aria-label={`${label}: ${arena.name}. Change`}>
        <Swatch theme={arena.theme} />
        <span className="arena-name">
          {arena.name}
          {arena.modifier && <span className="tag">{arena.modifier}</span>}
        </span>
        <span className="arena-change">Change</span>
      </button>
    </div>
  );
}

/** Takes over the panel while the host chooses. */
export default function ArenaPicker({ onClose }) {
  const chosen = useStore((state) => state.online.nextArena);
  const { chooseArena } = useStore((state) => state.api);
  return (
    <div className="panel panel-map">
      <div className="map-head">
        <button className="icon-btn" onClick={onClose} aria-label="Back" data-pad-back>
          <BackIcon />
        </button>
        <h2 className="subtitle">Choose the arena</h2>
      </div>
      <ul className="stage-list">
        {ARENAS.map((arena) => (
          <li key={arena.id}>
            <button
              className="stage"
              aria-pressed={arena.id === chosen}
              autoFocus={arena.id === chosen}
              onClick={() => {
                chooseArena(arena.id);
                onClose();
              }}
            >
              <Swatch theme={arena.theme} />
              <span className="stage-info">
                <span className="stage-name">
                  {arena.name}
                  {arena.modifier && <span className="tag">{arena.modifier}</span>}
                </span>
                <span className="stage-tag">{arena.feel}</span>
              </span>
              {arena.id === chosen && <span className="stage-status">Chosen</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
