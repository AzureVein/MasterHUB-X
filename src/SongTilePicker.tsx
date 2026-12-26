import { useState } from 'react';
import { t } from './i18n';
import { faceOf } from './looks';
import type { NameLookup } from './model';
import { turnOf } from './orientation';
import { ScreenFace } from './ScreenFace';
import { keyCell, keyGrid, songShow, tileOf } from './songTile';
import type { Profile } from './types';
import type { Song } from './useSurroundings';

const DIAL = { index: 0, active: false };
const WIDTH = 344;

/** Used while nothing plays, so that the size can be seen anyway. */
const sample = (): Song => ({ title: t('Tytuł utworu'), artist: t('Wykonawca'), playing: true, time: [84, 210], cover: 0, shuffle: null, repeat: null, spotify: false });

/** Chooses how many keys the song takes, like a table in a text editor, and shows how it will look. */
export function SongTilePicker({ profile, control, names, song, onPick }: { profile: Profile; control: string; names: NameLookup; song?: Song; onPick: (cols: number, rows: number) => void }) {
  const turn = turnOf(profile, 'keys');
  const grid = keyGrid(turn);
  const show = songShow(profile, control);
  const chosen = { cols: Math.min(grid.cols, show?.cols ?? 1), rows: Math.min(grid.rows, show?.rows ?? 1) };
  const [pointed, setPointed] = useState<typeof chosen>();
  const marked = pointed ?? chosen;
  const members = Array.from({ length: 15 }, (_, index) => ({ id: `button-${index + 1}`, ...keyCell(index, turn) })).filter(({ id }) => tileOf(profile, id)?.anchor === control);
  const size = Math.min(56, (WIDTH - (chosen.cols - 1) * 6) / chosen.cols);
  const left = Math.min(...members.map(({ col }) => col));
  const top = Math.min(...members.map(({ row }) => row));
  return (
    <div className="field"><span>{t('Ile przycisków zajmuje')}</span>
      <div className="song-size">
        <div className="size-grid" style={{ gridTemplateColumns: `repeat(${grid.cols}, 24px)` }} role="group" aria-label={t('Ile przycisków zajmuje')} onPointerLeave={() => setPointed(undefined)}>
          {Array.from({ length: grid.rows * grid.cols }, (_, index) => {
            const [cols, rows] = [index % grid.cols + 1, Math.floor(index / grid.cols) + 1];
            return <button key={index} data-size={`${rows}x${cols}`} aria-label={`${rows} × ${cols}`} aria-pressed={cols === chosen.cols && rows === chosen.rows} data-in={(cols <= marked.cols && rows <= marked.rows) || undefined}
              onPointerEnter={() => setPointed({ cols, rows })} onFocus={() => setPointed({ cols, rows })} onBlur={() => setPointed(undefined)} onClick={() => onPick(cols, rows)} />;
          })}
        </div>
        <span><b>{marked.rows} × {marked.cols}</b><small>{t('wiersze × kolumny')}</small></span>
      </div>
      {members.length > 1 && <div className="song-preview" style={{ gridTemplateColumns: `repeat(${chosen.cols}, ${size}px)` }}>
        {members.sort((a, b) => a.row - b.row || a.col - b.col).map(({ id, col, row }) => <span key={id} style={{ gridColumn: col - left + 1, gridRow: row - top + 1 }}><ScreenFace face={{ ...faceOf(profile, id, DIAL, names, { song: song ?? sample() }), turn: 0 }} size={size} withImage /></span>)}
      </div>}
      {members.length > 1 && <small className="hint">{t('Zajęte przyciski dalej robią to samo co wcześniej. Gdy nic nie gra, wraca ich zwykły wygląd.')}</small>}
    </div>
  );
}
