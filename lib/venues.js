// Venues: the facts the schedule sources leave out (circuit, country name, the track's time zone), looked up
// by the session's location. The import adds them to each session, so clients can show
// "Autódromo Hermanos Rodríguez · Mexico City, Mexico" and "Track time 15:05 CST".
//
// `circuit` can be one name, or per series family where a city has more than one track (Madrid: F1 races at
// the Madring, Formula E at Jarama). F2 and F3 race at Formula 1 weekends, so they use the f1 entry. A
// circuit left out is simply not shown. Add a line when a new venue appears; the import log lists sessions
// without a time zone.
const VENUES = [
  { names: ['Sakhir', 'Bahrain'], country: 'Bahrain', tz: 'Asia/Bahrain', circuit: 'Bahrain International Circuit' },
  { names: ['Jeddah'], country: 'Saudi Arabia', tz: 'Asia/Riyadh', circuit: 'Jeddah Corniche Circuit' },
  { names: ['Melbourne'], country: 'Australia', tz: 'Australia/Melbourne', circuit: 'Albert Park Circuit' },
  { names: ['Suzuka'], country: 'Japan', tz: 'Asia/Tokyo', circuit: 'Suzuka Circuit' },
  { names: ['Shanghai'], country: 'China', tz: 'Asia/Shanghai', circuit: 'Shanghai International Circuit' },
  { names: ['Miami'], country: 'United States', tz: 'America/New_York', circuit: { f1: 'Miami International Autodrome' } },
  { names: ['Imola'], country: 'Italy', tz: 'Europe/Rome', circuit: 'Imola Circuit' },
  { names: ['Monte Carlo', 'Monaco'], country: 'Monaco', tz: 'Europe/Monaco', circuit: 'Circuit de Monaco' },
  { names: ['Barcelona', 'Montmelo'], country: 'Spain', tz: 'Europe/Madrid', circuit: 'Circuit de Barcelona-Catalunya' },
  { names: ['Madrid'], country: 'Spain', tz: 'Europe/Madrid', circuit: { f1: 'Madring' } },
  { names: ['Montreal'], country: 'Canada', tz: 'America/Toronto', circuit: 'Circuit Gilles Villeneuve' },
  { names: ['Portimao', 'Portimão'], country: 'Portugal', tz: 'Europe/Lisbon', circuit: 'Algarve International Circuit' },
  { names: ['Spielberg'], country: 'Austria', tz: 'Europe/Vienna', circuit: 'Red Bull Ring' },
  { names: ['Silverstone'], country: 'United Kingdom', tz: 'Europe/London', circuit: 'Silverstone Circuit' },
  { names: ['Spa-Francorchamps', 'Spa'], country: 'Belgium', tz: 'Europe/Brussels', circuit: 'Circuit de Spa-Francorchamps' },
  { names: ['Budapest', 'Hungaroring'], country: 'Hungary', tz: 'Europe/Budapest', circuit: 'Hungaroring' },
  { names: ['Zandvoort'], country: 'Netherlands', tz: 'Europe/Amsterdam', circuit: 'Circuit Zandvoort' },
  { names: ['Monza'], country: 'Italy', tz: 'Europe/Rome', circuit: 'Monza Circuit' },
  { names: ['Baku'], country: 'Azerbaijan', tz: 'Asia/Baku', circuit: 'Baku City Circuit' },
  { names: ['Istanbul'], country: 'Türkiye', tz: 'Europe/Istanbul', circuit: 'Istanbul Park' },
  { names: ['Singapore', 'Marina Bay'], country: 'Singapore', tz: 'Asia/Singapore', circuit: 'Marina Bay Street Circuit' },
  { names: ['Austin'], country: 'United States', tz: 'America/Chicago', circuit: { f1: 'Circuit of the Americas' } },
  { names: ['Mexico City'], country: 'Mexico', tz: 'America/Mexico_City', circuit: 'Autódromo Hermanos Rodríguez' },
  { names: ['Sao Paulo', 'São Paulo', 'Interlagos'], country: 'Brazil', tz: 'America/Sao_Paulo', circuit: { f1: 'Interlagos', fe: 'Anhembi Sambadrome' } },
  { names: ['Las Vegas'], country: 'United States', tz: 'America/Los_Angeles', circuit: 'Las Vegas Strip Circuit' },
  { names: ['Doha', 'Lusail'], country: 'Qatar', tz: 'Asia/Qatar', circuit: 'Lusail International Circuit' },
  { names: ['Yas Marina', 'Abu Dhabi', 'Yas Island'], country: 'United Arab Emirates', tz: 'Asia/Dubai', circuit: 'Yas Marina Circuit' },
  // Formula E venues that F1 does not visit
  { names: ['Sanya'], country: 'China', tz: 'Asia/Shanghai' },
  { names: ['Berlin'], country: 'Germany', tz: 'Europe/Berlin', circuit: 'Tempelhof Airport Street Circuit' },
  { names: ['London'], country: 'United Kingdom', tz: 'Europe/London', circuit: 'ExCeL London' },
  { names: ['Tokyo'], country: 'Japan', tz: 'Asia/Tokyo', circuit: 'Tokyo Street Circuit' },
  { names: ['Jakarta'], country: 'Indonesia', tz: 'Asia/Jakarta' },
  { names: ['Portland'], country: 'United States', tz: 'America/Los_Angeles' }
];

const key = s => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const INDEX = new Map(VENUES.flatMap(v => v.names.map(n => [key(n), v])));
const FAMILY = { f2: 'f1', f3: 'f1' };

export function findVenue(location) {
  return INDEX.get(key(location)) || null;
}

// Fill in what the source did not give. Values from the source win.
export function withVenue(session) {
  const v = findVenue(session.location);
  if (!v) return session;
  const circuit = typeof v.circuit === 'string' ? v.circuit
    : v.circuit ? (v.circuit[session.series] ?? v.circuit[FAMILY[session.series]] ?? null) : null;
  return {
    ...session,
    circuit: session.circuit || circuit || null,
    country: v.country || session.country,
    timeZone: session.timeZone || v.tz
  };
}
