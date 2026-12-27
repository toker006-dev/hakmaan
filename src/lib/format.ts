export const kip = (n: number) => `${n.toLocaleString('en-US')} ກີບ`;
export const signedKip = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${kip(Math.abs(n))}`;
export const queueNo = (n: number) => String(n).padStart(3, '0');
export const EAT = { here: 'ກິນຢູ່ນີ້', away: 'ກັບບ້ານ' } as const;
export type EatType = keyof typeof EAT;

/** Every time on screen is Vientiane time (UTC+7, no summer time), whatever the device is set to. */
const local = (iso: string | number) => new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString();
export const clock = (iso: string | number) => local(iso).slice(11, 16);
/** "2026-12-28" -> "28/12/2026" */
export const dmy = (day: string) => day.slice(0, 10).split('-').reverse().join('/');
export const date = (iso: string | number) => dmy(local(iso));
export const dateTime = (iso: string | number) => `${date(iso)} ${clock(iso)}`;
