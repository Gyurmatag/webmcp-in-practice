import type { ISODate } from './calendar';

export interface Film {
  id: string;
  title: string;
  runtime: number;
  rating: string;
  genre: string;
  description: string;
}

export interface Review {
  author: string;
  stars: number;
  text: string;
}

/** One show in the programme, with how many seats are still free. */
export interface Showtime {
  show: string;
  film_id: string;
  film: string;
  date: ISODate;
  day: string;
  time: string;
  start: number;
  screen: string;
  free: number;
  total: number;
  price: number;
  past: boolean;
}

export type SeatState = 'free' | 'taken' | 'mine' | 'held';

export interface HoldView {
  hold: string;
  status: 'held' | 'confirmed' | 'released' | 'replaced';
  show: string;
  film: string;
  day: string;
  time: string;
  screen: string;
  seats: string[];
  price_each: number;
  total: number;
  hash: string;
  created_by: 'assistant' | 'customer';
  booking?: string;
}

export interface ShowDetail extends Showtime {
  runtime: number;
  rating: string;
  /** Seat → state, for the seats that aren't free. */
  seats: Record<string, Exclude<SeatState, 'free'>>;
  hold: HoldView | null;
}

export interface SeatOption {
  seats: string[];
  row: string;
}

export interface SeatSuggestions {
  show: string;
  film: string;
  day: string;
  time: string;
  screen: string;
  page: string;
  count: number;
  together: boolean;
  area: string;
  free_in_area: number;
  price: string;
  options: SeatOption[];
  next: string;
}

export interface BookingView {
  booking: string;
  show: string;
  film_id: string;
  film: string;
  date: ISODate;
  day: string;
  time: string;
  screen: string;
  seats: string[];
  total: number;
  status: 'confirmed' | 'cancelled';
  past: boolean;
  refund?: { request: string; reason: string; status: string };
}
