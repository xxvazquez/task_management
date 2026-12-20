// Bank holidays for any country and year, from the free service at date.nager.at.
// Only the country and year are sent. Each year is kept on the device, so it also works offline.

const API = 'https://date.nager.at/api/v3';
const REFRESH = 30 * 86400000; // look again after 30 days, in case the law changed

async function getJson(path) {
  const response = await fetch(`${API}/${path}`, { referrerPolicy: 'no-referrer', credentials: 'omit' });
  if (!response.ok) throw new Error(`Holidays: ${response.status}`);
  return response.json();
}

export class Holidays {
  constructor(storage, get = getJson) {
    this.storage = storage;
    this.get = get;
    this.years = new Map(); // "PL/2027" -> Set of dates
    this.checked = new Map(); // "PL/2027" -> when it was last looked up in this session
  }

  /** Is this date a holiday? Years that aren't loaded count as having none: see missing(). */
  has(country, iso) {
    return this.years.get(`${country}/${iso.slice(0, 4)}`)?.has(iso) || false;
  }

  missing(country, years) {
    return country ? years.filter((y) => !this.years.has(`${country}/${y}`)) : [];
  }

  /** Makes sure these years are known. Returns true when something new was learnt. */
  async load(country, years) {
    if (!country) return false;
    const news = await Promise.all(years.map((year) => this.loadYear(country, year)));
    return news.some(Boolean);
  }

  async loadYear(country, year) {
    const key = `${country}/${year}`;
    if (Date.now() - (this.checked.get(key) || 0) < 60000) return false;
    this.checked.set(key, Date.now());
    const before = [...this.years.get(key) || []].join();
    const known = this.years.has(key);
    const saved = await this.storage.get('kv', `holidays/${key}`);
    if (saved) this.years.set(key, new Set(saved.days));
    if (!saved || Date.now() - saved.t > REFRESH) {
      try {
        const list = await this.get(`PublicHolidays/${year}/${country}`);
        // Only days that are off in the whole country
        const days = list.filter((h) => h.global && h.types.includes('Public')).map((h) => h.date);
        this.years.set(key, new Set(days));
        await this.storage.set('kv', `holidays/${key}`, { days, t: Date.now() });
      } catch (error) {
        console.warn(error); // offline: the saved copy, if any, stays in use
      }
    }
    return this.years.has(key) && (!known || before !== [...this.years.get(key)].join());
  }

  /** [[code, name]], or just the current choice when the list can't be loaded. */
  async countries() {
    let list = await this.storage.get('kv', 'countries');
    if (!list) {
      list = (await this.get('AvailableCountries')).map((c) => [c.countryCode, c.name]).sort((a, b) => a[1].localeCompare(b[1]));
      await this.storage.set('kv', 'countries', list);
    }
    return list;
  }
}
