import { invoke } from '@tauri-apps/api/core';
import { parseManifest, serializeManifest, type MovieManifest } from './movieManifest';

export interface MovieListEntry { id: string; title: string; items: number; targetSeconds: number; updated: number }
export interface MovieList { movies: MovieListEntry[]; damaged: number }
export const newMovieId = () => `movie-${crypto.randomUUID().slice(0, 8)}`;
/** Saved movies in the app-data movies folder; damaged files are only counted. */
export const listMovies = () => invoke<MovieList>('native_movie_list');
/** Reopens a movie as stored. Nothing is submitted or resumed: a reopened movie is inert. */
export const openMovie = async (id: string): Promise<MovieManifest> => parseManifest(await invoke<string>('native_movie_open', { id }));
export interface MissingFile { id: string; kind: 'result' | 'reference' | 'music'; path: string }
export interface MovieCheck { missing: MissingFile[]; checked: number; truncated: boolean }
/** Which recorded clips and reference pictures of a saved movie are no longer on disk (metadata only; paths come from the stored file). */
export const checkMovie = (id: string) => invoke<MovieCheck>('native_movie_check', { id });
/** Keeps a working draft this version cannot read as a file; resolves with its path. */
export const keepUnreadableDraft = (text: string) => invoke<string>('native_movie_keep_draft', { text });
export const saveMovie = (m: MovieManifest) => invoke<string>('native_movie_save', { manifest: serializeManifest(m) });
/** Takes a saved movie off the list; its file moves to a `removed` folder beside the others, its clips stay where they are. */
export const removeMovie = (id: string) => invoke<void>('native_movie_remove', { id });
/** Whether there is anything in the movie worth a file. */
export const movieHasContent = (m: MovieManifest): boolean => !!m.title.trim() || !!m.media?.length || m.items.some(i => i.kind === 'segment' || !!i.file || !!i.text.trim());
/** The name a movie is saved under: its title, else the beginning of its story, else the song's file name. */
export function movieName(m: MovieManifest, untitled: string): string {
  if (m.title.trim()) return m.title;
  const story = m.items.find(i => i.id === 'brief')?.text.trim().replace(/\s+/g, ' ') ?? '';
  if (story) return story.length <= 40 ? story : `${story.slice(0, 40).replace(/\s\S*$/, '')} …`;
  return m.items.find(i => i.kind === 'music')?.file?.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '').slice(0, 80) || untitled;
}
