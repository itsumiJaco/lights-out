// The series Lights Out follows. Adding one is a single entry here: an id, display names, a colour and an
// ordered list of sources. The importer uses the first source that returns sessions still to come, then the
// first that answered at all; if every source fails, the series keeps its last good schedule.
//
// sportstimes/f1 also covers IndyCar ('indycar') and F1 Academy ('f1-academy'), so those are one line each:
//   { id: 'indycar', name: 'IndyCar', short: 'INDY', colour: '#…', sources: [sportstimes()] },
import { jolpica } from './sources/jolpica.js';
import { sportstimes } from './sources/sportstimes.js';
import { motogp } from './sources/motogp.js';
import { formulaE } from './sources/formulae.js';
import { fiaFeeder } from './sources/fia-feeder.js';

export const SERIES = [
  { id: 'f1', name: 'Formula 1', short: 'F1', colour: '#ff3b30', sources: [jolpica(), sportstimes()] },
  { id: 'f2', name: 'Formula 2', short: 'F2', colour: '#3d8bfd', sources: [fiaFeeder('f2'), sportstimes()] },
  { id: 'f3', name: 'Formula 3', short: 'F3', colour: '#a970ff', sources: [fiaFeeder('f3'), sportstimes()] },
  { id: 'fe', name: 'Formula E', short: 'FE', colour: '#2ad4c4', sources: [formulaE(), sportstimes()] },
  { id: 'motogp', name: 'MotoGP', short: 'MotoGP', colour: '#ff9f1c', sources: [motogp(), sportstimes()] }
];

// What clients need about each series (no source objects).
export const seriesInfo = s => ({ id: s.id, name: s.name, short: s.short, colour: s.colour });
